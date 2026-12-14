import "server-only";
import { count, eq, sql } from "drizzle-orm";
import { databaseUrl, db } from "./db";
import { services, settings } from "./models";
import { blobEnabled } from "./blob";
import { googleEnabled } from "./google";
import { paymentsEnabled } from "./payments";
import { site } from "./site";
import { adminLoginEmail, adminPasswordState, ADMIN_PASSWORD_MIN } from "./admin-login";

export type Check = { key: string; label: string; ok: boolean; required: boolean; detail: string; fix?: string };

/** What the live site has and hasn't been given yet. Booleans and counts only — never a secret's value. */
export async function setupStatus(): Promise<Check[]> {
  const checks: Check[] = [];
  const add = (c: Check) => checks.push(c);

  let dbOk = false;
  let tables = false;
  let activeServices = 0;
  let hours = false;
  let dbError = "";
  if (databaseUrl()) {
    try {
      await db().execute(sql`select 1`);
      dbOk = true;
      const [{ n }] = await db().select({ n: count() }).from(services).where(eq(services.active, true));
      tables = true;
      activeServices = n;
      hours = (await db().select({ key: settings.key }).from(settings).limit(1)).length > 0;
    } catch (e) {
      dbError = (e as { code?: string }).code === "42P01" ? "tables missing" : "can't connect";
    }
  }
  add({
    key: "database", label: "Database (Neon)", required: true, ok: dbOk && tables,
    detail: !databaseUrl() ? "Not connected" : !dbOk ? "Connected, but the site can't reach it" : !tables ? "Connected, but the tables haven't been created" : "Connected",
    fix: !databaseUrl()
      ? "Vercel → project → Storage → Create Database → Neon → Connect to project (all environments), then Redeploy."
      : dbError === "tables missing" || (dbOk && !tables)
        ? "Redeploy the latest commit in Vercel: each deploy creates the tables (the build runs the migrations)."
        : "Vercel → Storage → Neon: check the database is active and connected to this project, then Redeploy.",
  });
  add({
    key: "services", label: "Bookable services", required: true, ok: activeServices > 0,
    detail: tables ? `${activeServices} bookable` : "Needs the database first",
    fix: "Dashboard → Services & courses → “Add starter services” (example prices — edit them), or add your own.",
  });
  add({
    key: "hours", label: "Availability hours", required: false, ok: hours,
    detail: hours ? "Saved" : "Using the default: 8–9 am Ghana time, Monday–Saturday",
    fix: "Dashboard → Availability → set your hours and press Save.",
  });
  add({
    key: "auth", label: "Sign-in secret (AUTH_SECRET)", required: true, ok: (process.env.AUTH_SECRET ?? "").length >= 32,
    detail: (process.env.AUTH_SECRET ?? "").length >= 32 ? "Set" : "Missing or too short — nobody can sign in",
    fix: "Vercel → Settings → Environment Variables → AUTH_SECRET = a random 48+ character string (e.g. from `openssl rand -base64 48`), then Redeploy.",
  });
  add({
    key: "siteUrl", label: "Site address (NEXT_PUBLIC_SITE_URL)", required: true, ok: /^https:\/\//.test(site.url),
    detail: site.url,
    fix: "Vercel → Environment Variables → NEXT_PUBLIC_SITE_URL = https://hettyglobalacademy.com, then Redeploy.",
  });
  const pw = adminPasswordState();
  add({
    key: "admin", label: "Admin login (ADMIN_EMAIL + ADMIN_PASSWORD)", required: true, ok: Boolean(adminLoginEmail()) && pw === "ok",
    detail: !adminLoginEmail() ? "ADMIN_EMAIL missing" : pw === "missing" ? "ADMIN_PASSWORD missing" : pw === "short" ? `ADMIN_PASSWORD shorter than ${ADMIN_PASSWORD_MIN} characters — admin sign-in refused` : "Set",
    fix: `Vercel → Settings → Environment Variables → ADMIN_EMAIL = the admin's email, ADMIN_PASSWORD = a password of ${ADMIN_PASSWORD_MIN}+ characters (tick “Sensitive”), then Redeploy. To change the password later, edit ADMIN_PASSWORD and Redeploy.`,
  });
  add({
    key: "google", label: "Sign in with Google", required: false, ok: googleEnabled(),
    detail: googleEnabled() ? "On" : "Off — email and password only",
    fix: "Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET (see docs/DEPLOYMENT.md, “Sign in with Google”), then Redeploy.",
  });
  const pay = paymentsEnabled.paystack() || paymentsEnabled.stripe();
  add({
    key: "payments", label: "Online payments", required: false, ok: pay,
    detail: [paymentsEnabled.paystack() && "Paystack (GHS)", paymentsEnabled.stripe() && "Stripe (CAD)"].filter(Boolean).join(" + ") || "Off — only free services can be booked online",
    fix: "Set PAYSTACK_SECRET_KEY and/or STRIPE_SECRET_KEY + STRIPE_WEBHOOK_SECRET, and add the webhook URLs (docs/DEPLOYMENT.md, “Payments”).",
  });
  if (paymentsEnabled.stripe() && !process.env.STRIPE_WEBHOOK_SECRET) {
    add({ key: "stripeWebhook", label: "Stripe webhook secret", required: true, ok: false, detail: "Missing — Stripe payments won't be confirmed", fix: "Stripe → Developers → Webhooks → add the endpoint, copy its signing secret into STRIPE_WEBHOOK_SECRET." });
  }
  add({
    key: "uploads", label: "File uploads (Vercel Blob)", required: false, ok: blobEnabled(),
    detail: blobEnabled() ? "On" : "Off — paste links instead",
    fix: "Vercel → Storage → Create Database → Blob → Connect to project, then Redeploy.",
  });
  add({
    key: "email", label: "Email sending (SMTP)", required: false, ok: Boolean(process.env.SMTP_HOST),
    detail: process.env.SMTP_HOST ? "On" : "Off — confirmation emails aren't sent",
    fix: "Set SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS and MAIL_FROM from your email provider (docs/DEPLOYMENT.md, “Email”).",
  });
  return checks;
}
