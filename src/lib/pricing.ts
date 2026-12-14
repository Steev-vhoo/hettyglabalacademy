/**
 * Pricing rules shared by the booking form and the booking action (pure, so it can be unit tested).
 * Prices are in minor units (pesewas / cents). A price that is empty or 0 means "not offered in that currency";
 * a service is free only when it has no positive price in either currency. That way a 0 typed into one currency
 * can never make the service free for people paying in the other.
 */
export type Priced = { priceGHS?: number | null; priceCAD?: number | null };
export type PayProvider = "paystack" | "stripe";

export const positive = (n: number | null | undefined): n is number => typeof n === "number" && Number.isFinite(n) && n > 0;

export const isFree = (s: Priced) => !positive(s.priceGHS) && !positive(s.priceCAD);

/** The amount to charge through `provider`, or null when the service isn't sold in that currency. */
export const priceFor = (s: Priced, provider: PayProvider) => {
  const p = provider === "paystack" ? s.priceGHS : s.priceCAD;
  return positive(p) ? p : null;
};
