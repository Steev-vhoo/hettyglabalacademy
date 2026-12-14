"use server";

import { randomBytes } from "node:crypto";
import { redirect } from "next/navigation";
import { z } from "zod";
import { and, eq, inArray } from "drizzle-orm";
import { db, isId } from "@/lib/db";
import { bookings, services, users } from "@/lib/models";
import { getSession } from "@/lib/auth";
import { availableSlots, HOLD_MINUTES, myBookingsFilter, notifyBooking, reserveBooking, seatsLeft } from "@/lib/booking";
import { createPaystackCheckout, createStripeCheckout, paymentsEnabled, providerCurrency, type Provider } from "@/lib/payments";
import { isFree, priceFor } from "@/lib/pricing";
import { rateLimited } from "@/lib/ratelimit";
import { site } from "@/lib/site";
import { fieldErrors, type FormState } from "./types";
import { PLATFORMS, SESSION_TYPES } from "@/lib/constants";

const schema = z.object({
  serviceId: z.string().refine(isId, "Choose a service"),
  slot: z.string().optional(),
  name: z.string().trim().min(2, "Please enter your full name").max(100),
  email: z.string().trim().toLowerCase().email("Enter a valid email address"),
  phone: z.string().trim().min(6, "Enter a WhatsApp or phone number").max(30),
  country: z.string().trim().max(60).optional(),
  stage: z.string().trim().max(60).optional(),
  notes: z.string().trim().max(2000).optional(),
  timezone: z.string().max(60).optional(),
  provider: z.enum(["paystack", "stripe"]).optional(),
  sessionType: z.enum(SESSION_TYPES).default("individual"),
  platform: z.enum(PLATFORMS, { message: "Choose Zoom or WhatsApp" }),
  consent: z.literal("on", { message: "Please accept the booking terms" }),
});

export async function createBooking(_: FormState, form: FormData): Promise<FormState> {
  if (await rateLimited("booking", 10, 60 * 60_000)) return { error: "Too many booking attempts. Please message us on WhatsApp." };
  const parsed = schema.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { error: "Please check the highlighted fields.", fields: fieldErrors(parsed.error.issues) };
  const d = parsed.data;

  const [service] = await db().select().from(services).where(and(eq(services.id, d.serviceId), eq(services.active, true))).limit(1);
  if (!service) return { error: "That service is no longer available." };

  const formats = service.formats?.length ? service.formats : ["individual", "group"];
  if (!formats.includes(d.sessionType)) return { error: "Please choose a session type.", fields: { sessionType: "Choose individual or group" } };

  // Time slot (consultations) or seat (courses)
  let startsAt: Date | undefined;
  let endsAt: Date | undefined;
  if (service.kind === "consultation") {
    if (!d.slot) return { error: "Please choose a date and time.", fields: { slot: "Choose a time" } };
    const slots = await availableSlots(service);
    if (!slots.includes(d.slot)) return { error: "Sorry — that time was just taken. Please choose another.", fields: { slot: "Choose another time" } };
    startsAt = new Date(d.slot);
    endsAt = new Date(startsAt.getTime() + (service.durationMin ?? 60) * 60_000);
  } else if ((await seatsLeft(service)) <= 0) {
    return { error: "This course is full. Message us on WhatsApp to join the waiting list." };
  }

  // Price: free only when the service has no positive price in either currency.
  let provider: Provider | null = null;
  let amount = 0;
  if (!isFree(service)) {
    provider = d.provider ?? null;
    const price = provider ? priceFor(service, provider) : null;
    if (!provider || price === null || !paymentsEnabled[provider]()) {
      return { error: "Please choose a payment option.", fields: { provider: "Choose how to pay" } };
    }
    amount = price;
  }
  const currency = provider ? providerCurrency[provider] : "";
  const reference = `HGA-${randomBytes(8).toString("hex").toUpperCase()}`;
  const session = await getSession();

  // Saved under the booking lock, which re-checks the time (or seat) is still free.
  const reserved = await reserveBooking(service, {
    serviceId: service.id,
    serviceName: service.name,
    kind: service.kind,
    userId: session?.role === "student" && isId(session.sub) ? session.sub : null,
    name: d.name,
    email: d.email,
    phone: d.phone,
    country: d.country,
    stage: d.stage,
    notes: d.notes,
    timezone: d.timezone,
    sessionType: d.sessionType,
    platform: d.platform,
    startsAt,
    endsAt,
    slotKey: startsAt?.toISOString() ?? null,
    holdExpiresAt: provider ? new Date(Date.now() + HOLD_MINUTES * 60_000) : null,
    status: provider ? "pending_payment" : "pending",
    paymentProvider: provider ?? "none",
    paymentAmount: amount,
    paymentCurrency: currency,
    paymentReference: reference,
    paymentStatus: provider ? "unpaid" : "free",
  });
  if ("error" in reserved) {
    return reserved.error === "full"
      ? { error: "This course is full. Message us on WhatsApp to join the waiting list." }
      : { error: "Sorry — someone booked that time a moment ago. Please choose another.", fields: { slot: "Choose another time" } };
  }
  const booking = reserved.booking;

  const confirmation = `${site.url}/book/confirmation?ref=${reference}`;
  if (!provider) {
    await notifyBooking(booking, "new");
    redirect(confirmation);
  }

  let checkoutUrl: string;
  try {
    const input = {
      bookingId: booking.id,
      reference,
      email: d.email,
      amount,
      description: `${service.name} — ${site.name}`,
      successUrl: provider === "paystack" ? `${site.url}/api/payments/paystack/callback` : confirmation,
      cancelUrl: `${site.url}/book?service=${service.slug}&cancelled=1`,
    };
    if (provider === "paystack") checkoutUrl = await createPaystackCheckout(input);
    else checkoutUrl = (await createStripeCheckout(input)).url;
  } catch (e) {
    console.error("[booking] checkout failed", e);
    await db().update(bookings).set({ status: "cancelled", cancelledBy: "system", slotKey: null, adminNotes: "Checkout could not start." }).where(eq(bookings.id, booking.id));
    return { error: "We couldn't start the payment. Please try again, choose the other payment option, or message us on WhatsApp." };
  }
  redirect(checkoutUrl);
}

export async function cancelMyBooking(id: string) {
  const session = await getSession();
  if (!session) redirect("/login");
  if (!isId(id) || !isId(session.sub)) return;
  const [user] = await db().select().from(users).where(eq(users.id, session.sub)).limit(1);
  if (!user) redirect("/login");
  const [b] = await db()
    .update(bookings)
    .set({ status: "cancelled", cancelledBy: "student", slotKey: null })
    .where(and(eq(bookings.id, id), myBookingsFilter(user), inArray(bookings.status, ["pending", "pending_payment"])))
    .returning();
  if (!b) return;
  await notifyBooking(b, "cancelled");
  redirect("/account?cancelled=1");
}
