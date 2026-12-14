import { and, eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { bookings } from "@/lib/models";
import { markPaid } from "@/lib/booking";
import { stripeSignatureValid } from "@/lib/payments";

export const dynamic = "force-dynamic";

type CheckoutSession = { payment_status: string; amount_total: number; currency: string; metadata?: { reference?: string } };

/**
 * Stripe Dashboard → Developers → Webhooks → endpoint https://YOURDOMAIN/api/payments/stripe/webhook
 * Events: checkout.session.completed, checkout.session.async_payment_succeeded, checkout.session.expired
 */
export async function POST(req: Request) {
  const raw = await req.text();
  if (!stripeSignatureValid(raw, req.headers.get("stripe-signature"), process.env.STRIPE_WEBHOOK_SECRET ?? "")) {
    return new Response("Invalid signature", { status: 400 });
  }
  const event = JSON.parse(raw) as { type: string; data: { object: CheckoutSession } };
  const s = event.data.object;
  const reference = s.metadata?.reference;
  if (!reference) return new Response("ok");

  if ((event.type === "checkout.session.completed" || event.type === "checkout.session.async_payment_succeeded") && s.payment_status === "paid") {
    await markPaid(reference, s.amount_total, s.currency);
  } else if (event.type === "checkout.session.expired") {
    await db()
      .update(bookings)
      .set({ status: "cancelled", cancelledBy: "system", slotKey: null, adminNotes: "Checkout expired — slot released." })
      .where(and(eq(bookings.paymentReference, reference), eq(bookings.status, "pending_payment")));
  }
  return new Response("ok");
}
