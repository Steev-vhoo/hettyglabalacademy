import "server-only";
import { db, isDuplicateKey } from "./db";
import type { Types } from "mongoose";
import { Booking, Service, Settings, type BookingDoc, type ServiceDoc, type SettingsDoc, type UserDoc } from "./models";
import { generateSlots, type Interval, type SlotSettings } from "./slots";
import { adminEmail, sendMail } from "./mail";
import { formatDate, money } from "./format";
import { site } from "./site";
import { PLATFORM_LABEL } from "./constants";

export const HOLD_MINUTES = 30;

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

export async function getSettings(): Promise<SlotSettings> {
  await db();
  const s = await Settings.findOne({ key: "main" }).lean<SettingsDoc>();
  if (!s) return DEFAULT_SETTINGS;
  return {
    timezone: s.timezone ?? DEFAULT_SETTINGS.timezone,
    weekly: (s.weekly ?? []).map((w) => ({ day: Number(w.day), start: Number(w.start), end: Number(w.end) })),
    blockedDates: s.blockedDates ?? [],
    slotStepMin: s.slotStepMin ?? 30,
    bufferMin: s.bufferMin ?? 15,
    minNoticeHours: s.minNoticeHours ?? 12,
    maxDaysAhead: s.maxDaysAhead ?? 45,
  };
}

/** Frees slots held by checkouts that were abandoned. */
export async function releaseExpiredHolds() {
  await Booking.updateMany(
    { status: "pending_payment", holdExpiresAt: { $lt: new Date() } },
    { $set: { status: "cancelled", cancelledBy: "system", adminNotes: "Payment not completed — slot released automatically." }, $unset: { slotKey: 1 } },
  );
}

async function busyIntervals(): Promise<Interval[]> {
  const rows = await Booking.find(
    { slotKey: { $type: "string" }, startsAt: { $gte: new Date(Date.now() - 86400_000) } },
    { startsAt: 1, endsAt: 1 },
  ).lean();
  return rows.filter((r) => r.startsAt && r.endsAt).map((r) => ({ start: r.startsAt!.getTime(), end: r.endsAt!.getTime() }));
}

export async function availableSlots(service: Pick<ServiceDoc, "durationMin">) {
  await db();
  await releaseExpiredHolds();
  const [settings, busy] = await Promise.all([getSettings(), busyIntervals()]);
  return generateSlots(settings, service.durationMin ?? 60, busy);
}

/**
 * Other bookings holding a time slot that overlaps `b` (including the buffer between sessions).
 * The unique slotKey index only stops two bookings with the *same* start; this catches 8:00 vs 8:30.
 * With `olderOnly`, only bookings created before `b` count, so of two simultaneous bookings exactly one gives way.
 */
export async function overlappingBookings(
  b: { _id: Types.ObjectId; startsAt?: Date | null; endsAt?: Date | null },
  { olderOnly = false } = {},
) {
  if (!b.startsAt || !b.endsAt) return [];
  const { bufferMin } = await getSettings();
  const pad = bufferMin * 60_000;
  return Booking.find(
    {
      _id: olderOnly ? { $lt: b._id } : { $ne: b._id },
      slotKey: { $type: "string" },
      startsAt: { $lt: new Date(b.endsAt.getTime() + pad) },
      endsAt: { $gt: new Date(b.startsAt.getTime() - pad) },
    },
    { _id: 1 },
  ).lean();
}

const holdsSeat = () => ({
  $or: [{ status: { $in: ["pending", "confirmed", "completed"] } }, { status: "pending_payment", holdExpiresAt: { $gt: new Date() } }],
});

export async function seatsLeft(service: ServiceDoc) {
  if (!service.seats) return Infinity;
  const taken = await Booking.countDocuments({ service: service._id, ...holdsSeat() });
  return Math.max(0, service.seats - taken);
}

/**
 * Checked after a course booking is inserted: true when it is beyond the seat limit, counting only bookings
 * created up to and including it. Two simultaneous enrolments for the last seat: the later one loses.
 */
export async function overSeatLimit(service: ServiceDoc, bookingId: Types.ObjectId) {
  if (!service.seats) return false;
  const upToMine = await Booking.countDocuments({ service: service._id, _id: { $lte: bookingId }, ...holdsSeat() });
  return upToMine > service.seats;
}

/**
 * Bookings a student may see and cancel: ones made while signed in, plus guest bookings under their email,
 * but only once they've proved they own that email (anyone can register with any address).
 */
export function myBookingsFilter(user: Pick<UserDoc, "_id" | "email" | "emailVerified">) {
  return [{ user: user._id }, ...(user.emailVerified ? [{ email: user.email }] : [])];
}

export async function activeServices() {
  await db();
  return Service.find({ active: true }).sort({ order: 1, name: 1 }).lean<ServiceDoc[]>();
}

const addNote = (existing: string | undefined, note: string) => (existing ? `${existing}\n${note}` : note);

/**
 * Marks a booking paid after the provider confirms it. Idempotent and safe to call concurrently (the payment
 * return page and the webhook usually arrive together): only the call that flips the payment to "paid" goes on
 * to confirm the booking and send emails. Checks amount and currency.
 */
export async function markPaid(reference: string, amount: number, currency: string) {
  await db();
  const found = await Booking.findOne({ "payment.reference": reference });
  if (!found) return { ok: false as const, reason: "not_found" };
  if (found.payment?.status === "paid") return { ok: true as const, booking: found };
  if (found.payment?.amount !== amount || found.payment?.currency?.toUpperCase() !== currency.toUpperCase()) {
    console.error(`[payments] amount mismatch for ${reference}: got ${amount} ${currency}`);
    return { ok: false as const, reason: "amount_mismatch" };
  }

  const booking = await Booking.findOneAndUpdate(
    { _id: found._id, "payment.status": { $ne: "paid" } },
    { $set: { "payment.status": "paid", "payment.paidAt": new Date() }, $unset: { holdExpiresAt: 1 } },
    { new: true },
  );
  if (!booking) return { ok: true as const, booking: found }; // another request recorded this payment first

  // Cancelled by the student or by Harriet while the payment page was still open: keep the payment, don't revive it.
  if (booking.status === "cancelled" && booking.cancelledBy !== "system") {
    booking.adminNotes = addNote(booking.adminNotes, "Paid after this booking was cancelled — please refund or rebook.");
    await booking.save();
    await sendMail(adminEmail(), `[HGA] Payment received for a cancelled booking — ${booking.name}`, [
      `${booking.name} (${booking.email}, ${booking.phone || "no phone"}) paid ${money(amount, currency.toUpperCase())} for ${booking.serviceName}, but the booking had already been cancelled.`,
      `Reference: ${reference}`,
      "Please refund the payment or agree a new time with them.",
      `Open: ${site.url}/admin/bookings`,
    ]);
    return { ok: true as const, booking };
  }

  booking.status = "confirmed";
  booking.cancelledBy = undefined;
  // A hold that expired while the client was paying gave up its slot: take it back if it's still free.
  const retaking = Boolean(booking.startsAt && !booking.slotKey);
  if (retaking) booking.slotKey = booking.startsAt!.toISOString();
  let slotLost = false;
  try {
    await booking.save();
  } catch (e) {
    if (!isDuplicateKey(e)) throw e;
    slotLost = true;
  }
  if (!slotLost && retaking && (await overlappingBookings(booking)).length > 0) slotLost = true;
  if (slotLost) {
    // Someone else took the time while the client was paying: keep the payment, flag for Harriet.
    booking.slotKey = undefined;
    booking.status = "pending";
    booking.adminNotes = addNote(booking.adminNotes, "Paid after the slot hold expired and the time was taken — please reschedule.");
    await booking.save();
  }
  await notifyBooking(booking.toObject() as BookingDoc, "paid");
  return { ok: true as const, booking };
}

export async function notifyBooking(b: BookingDoc, event: "new" | "paid" | "confirmed" | "cancelled") {
  const when = b.startsAt
    ? `${formatDate(b.startsAt, { dateStyle: "full", timeStyle: "short" }, b.timezone || undefined)} (${b.timezone || "UTC"})`
    : "Course enrolment";
  const price = b.payment?.amount ? money(b.payment.amount, b.payment.currency || "CAD") : "Free";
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
      `Payment: ${price} (${b.payment?.status})`,
      `Notes: ${b.notes || "—"}`,
      `Open: ${site.url}/admin/bookings`,
    ]);
  }
}
