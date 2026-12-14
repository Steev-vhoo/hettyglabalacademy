import "server-only";
import { and, asc, count, eq, gt, gte, inArray, isNotNull, lt, ne, or, sql, type SQL } from "drizzle-orm";
import { db, isDuplicateKey } from "./db";
import { bookings, services, settings, type BookingDoc, type ServiceDoc, type UserDoc } from "./models";
import { generateSlots, type Interval, type SlotSettings } from "./slots";
import { adminEmail, sendMail } from "./mail";
import { formatDate, money } from "./format";
import { site } from "./site";
import { PLATFORM_LABEL } from "./constants";

export const HOLD_MINUTES = 30;

type Db = ReturnType<typeof db>;
type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];
type Conn = Db | Tx;

const DEFAULT_SETTINGS: SlotSettings = {
  // Usual window: 8:00–9:00 am Ghana time (GMT), Monday–Saturday. Change it any time in Admin › Availability.
  timezone: "Africa/Accra",
  weekly: [1, 2, 3, 4, 5, 6].map((day) => ({ day, start: 8 * 60, end: 9 * 60 })),
  blockedDates: [],
  slotStepMin: 30,
  bufferMin: 15,
  minNoticeHours: 12,
  maxDaysAhead: 45,
};

export async function getSettings(conn: Conn = db()): Promise<SlotSettings> {
  const [s] = await conn.select().from(settings).where(eq(settings.key, "main")).limit(1);
  if (!s) return DEFAULT_SETTINGS;
  return {
    timezone: s.timezone,
    weekly: s.weekly.map((w) => ({ day: Number(w.day), start: Number(w.start), end: Number(w.end) })),
    blockedDates: s.blockedDates,
    slotStepMin: s.slotStepMin,
    bufferMin: s.bufferMin,
    minNoticeHours: s.minNoticeHours,
    maxDaysAhead: s.maxDaysAhead,
  };
}

/** Frees slots held by checkouts that were abandoned. */
export async function releaseExpiredHolds(conn: Conn = db()) {
  await conn
    .update(bookings)
    .set({ status: "cancelled", cancelledBy: "system", slotKey: null, adminNotes: "Payment not completed — slot released automatically." })
    .where(and(eq(bookings.status, "pending_payment"), lt(bookings.holdExpiresAt, new Date())));
}

async function busyIntervals(conn: Conn = db()): Promise<Interval[]> {
  const rows = await conn
    .select({ startsAt: bookings.startsAt, endsAt: bookings.endsAt })
    .from(bookings)
    .where(and(isNotNull(bookings.slotKey), gte(bookings.startsAt, new Date(Date.now() - 86400_000))));
  return rows.filter((r) => r.startsAt && r.endsAt).map((r) => ({ start: r.startsAt!.getTime(), end: r.endsAt!.getTime() }));
}

export async function availableSlots(service: Pick<ServiceDoc, "durationMin">) {
  await releaseExpiredHolds();
  const [s, busy] = await Promise.all([getSettings(), busyIntervals()]);
  return generateSlots(s, service.durationMin ?? 60, busy);
}

/**
 * Every write that takes a time slot or a course seat runs inside this transaction-scoped lock, so two people
 * booking at the same moment are handled one after the other and can't both get an overlapping time or the last seat.
 */
const BOOKING_LOCK = 4_815_162_342;
export function withBookingLock<T>(fn: (tx: Tx) => Promise<T>) {
  return db().transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(${BOOKING_LOCK})`);
    return fn(tx);
  });
}

/** True when another booking holds a time overlapping [startsAt, endsAt], including the buffer between sessions. */
export async function overlapsAnotherBooking(conn: Conn, b: { id?: string; startsAt: Date; endsAt: Date }) {
  const { bufferMin } = await getSettings(conn);
  const pad = bufferMin * 60_000;
  const [row] = await conn
    .select({ id: bookings.id })
    .from(bookings)
    .where(
      and(
        isNotNull(bookings.slotKey),
        b.id ? ne(bookings.id, b.id) : undefined,
        lt(bookings.startsAt, new Date(b.endsAt.getTime() + pad)),
        gt(bookings.endsAt, new Date(b.startsAt.getTime() - pad)),
      ),
    )
    .limit(1);
  return Boolean(row);
}

const holdsSeat = () =>
  or(inArray(bookings.status, ["pending", "confirmed", "completed"]), and(eq(bookings.status, "pending_payment"), gt(bookings.holdExpiresAt, new Date())));

export async function seatsLeft(service: Pick<ServiceDoc, "id" | "seats">, conn: Conn = db()) {
  if (!service.seats) return Infinity;
  const [{ n }] = await conn.select({ n: count() }).from(bookings).where(and(eq(bookings.serviceId, service.id), holdsSeat()));
  return Math.max(0, service.seats - n);
}

/**
 * Saves a new booking, re-checking under the booking lock that its time is still free (consultations)
 * or that a seat is left (courses).
 */
export async function reserveBooking(service: ServiceDoc, values: typeof bookings.$inferInsert) {
  return withBookingLock(async (tx): Promise<{ booking: BookingDoc } | { error: "taken" | "full" }> => {
    await releaseExpiredHolds(tx);
    if (values.startsAt && values.endsAt && (await overlapsAnotherBooking(tx, { startsAt: values.startsAt, endsAt: values.endsAt }))) {
      return { error: "taken" };
    }
    if (service.kind === "course" && (await seatsLeft(service, tx)) <= 0) return { error: "full" };
    try {
      const [booking] = await tx.insert(bookings).values(values).returning();
      return { booking };
    } catch (e) {
      if (isDuplicateKey(e)) return { error: "taken" };
      throw e;
    }
  });
}

/**
 * Bookings a student may see and cancel: ones made while signed in, plus guest bookings under their email,
 * but only once they've proved they own that email (anyone can register with any address).
 */
export function myBookingsFilter(user: Pick<UserDoc, "id" | "email" | "emailVerified">): SQL {
  return user.emailVerified ? or(eq(bookings.userId, user.id), eq(bookings.email, user.email))! : eq(bookings.userId, user.id);
}

export async function activeServices() {
  return db().select().from(services).where(eq(services.active, true)).orderBy(asc(services.order), asc(services.name));
}

const addNote = (existing: string | null | undefined, note: string) => (existing ? `${existing}\n${note}` : note);

/**
 * Marks a booking paid after the provider confirms it. Idempotent and safe to call concurrently (the payment
 * return page and the webhook usually arrive together): only the call that flips the payment to "paid" goes on
 * to confirm the booking and send emails. Checks amount and currency.
 */
export async function markPaid(reference: string, amount: number, currency: string) {
  const conn = db();
  const [found] = await conn.select().from(bookings).where(eq(bookings.paymentReference, reference)).limit(1);
  if (!found) return { ok: false as const, reason: "not_found" };
  if (found.paymentStatus === "paid") return { ok: true as const, booking: found };
  if (found.paymentAmount !== amount || found.paymentCurrency.toUpperCase() !== currency.toUpperCase()) {
    console.error(`[payments] amount mismatch for ${reference}: got ${amount} ${currency}`);
    return { ok: false as const, reason: "amount_mismatch" };
  }

  const [claimed] = await conn
    .update(bookings)
    .set({ paymentStatus: "paid", paidAt: new Date(), holdExpiresAt: null })
    .where(and(eq(bookings.id, found.id), ne(bookings.paymentStatus, "paid")))
    .returning();
  if (!claimed) return { ok: true as const, booking: found }; // another request recorded this payment first

  // Cancelled by the student or by Harriet while the payment page was still open: keep the payment, don't revive it.
  if (claimed.status === "cancelled" && claimed.cancelledBy !== "system") {
    const [b] = await conn
      .update(bookings)
      .set({ adminNotes: addNote(claimed.adminNotes, "Paid after this booking was cancelled — please refund or rebook.") })
      .where(eq(bookings.id, claimed.id))
      .returning();
    await sendMail(adminEmail(), `[HGA] Payment received for a cancelled booking — ${b.name}`, [
      `${b.name} (${b.email}, ${b.phone || "no phone"}) paid ${money(amount, currency.toUpperCase())} for ${b.serviceName}, but the booking had already been cancelled.`,
      `Reference: ${reference}`,
      "Please refund the payment or agree a new time with them.",
      `Open: ${site.url}/admin/bookings`,
    ]);
    return { ok: true as const, booking: b };
  }

  // A hold that expired while the client was paying gave up its slot: take it back if the time is still free.
  const booking = await withBookingLock(async (tx) => {
    const retaking = Boolean(claimed.startsAt && claimed.endsAt && !claimed.slotKey);
    const free = !retaking || !(await overlapsAnotherBooking(tx, { id: claimed.id, startsAt: claimed.startsAt!, endsAt: claimed.endsAt! }));
    const [b] = await tx
      .update(bookings)
      .set(
        free
          ? { status: "confirmed", cancelledBy: null, ...(retaking ? { slotKey: claimed.startsAt!.toISOString() } : {}) }
          : // Someone else took the time while the client was paying: keep the payment, flag for Harriet.
            { status: "pending", cancelledBy: null, slotKey: null, adminNotes: addNote(claimed.adminNotes, "Paid after the slot hold expired and the time was taken — please reschedule.") },
      )
      .where(eq(bookings.id, claimed.id))
      .returning();
    return b;
  });
  await notifyBooking(booking, "paid");
  return { ok: true as const, booking };
}

export async function notifyBooking(b: BookingDoc, event: "new" | "paid" | "confirmed" | "cancelled") {
  const when = b.startsAt
    ? `${formatDate(b.startsAt, { dateStyle: "full", timeStyle: "short" }, b.timezone || undefined)} (${b.timezone || "UTC"})`
    : "Course enrolment";
  const price = b.paymentAmount ? money(b.paymentAmount, b.paymentCurrency || "CAD") : "Free";
  const subject = {
    new: `Booking received: ${b.serviceName}`,
    paid: `Payment received — you're booked: ${b.serviceName}`,
    confirmed: `Confirmed: ${b.serviceName}`,
    cancelled: `Cancelled: ${b.serviceName}`,
  }[event];
  const body = [
    `Hello ${b.name},`,
    event === "cancelled"
      ? `Your booking for ${b.serviceName} has been cancelled. Reply to this email or message us on WhatsApp if you'd like a new time.`
      : event === "new"
        ? `Thank you — we've received your booking for ${b.serviceName}. Harriet will confirm it shortly.`
        : `Your booking for ${b.serviceName} is confirmed.`,
    `When: ${when}`,
    `Session: ${b.sessionType === "group" ? "Group" : "Individual"} · ${PLATFORM_LABEL[b.platform ?? "zoom"]}`,
    ...(b.platform === "whatsapp" ? [`We'll call you on WhatsApp at ${b.phone || "the number you gave"}.`] : []),
    `Price: ${price}`,
    ...(b.meetingLink ? [`Meeting link: ${b.meetingLink}`] : []),
    `Manage your bookings: ${site.url}/account`,
    `— ${site.name}`,
  ];
  await sendMail(b.email, subject, body);
  if (event === "new" || event === "paid") {
    await sendMail(adminEmail(), `[HGA] ${subject} — ${b.name}`, [
      `${b.name} (${b.email}, ${b.phone || "no phone"}) — ${b.country || ""}`,
      `Service: ${b.serviceName}`,
      `When: ${when}`,
      `Session: ${b.sessionType ?? "individual"} · ${PLATFORM_LABEL[b.platform ?? "zoom"]}`,
      `Payment: ${price} (${b.paymentStatus})`,
      `Notes: ${b.notes || "—"}`,
      `Open: ${site.url}/admin/bookings`,
    ]);
  }
}
