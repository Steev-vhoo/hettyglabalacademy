"use server";

import bcrypt from "bcryptjs";
import { redirect } from "next/navigation";
import { z } from "zod";
import { eq } from "drizzle-orm";
import { db, isDuplicateKey, isId } from "@/lib/db";
import { users } from "@/lib/models";
import { endSession, getSession, startSession } from "@/lib/auth";
import { signEmailToken } from "@/lib/session";
import { safeNext } from "@/lib/safe-next";
import { adminPasswordMatches, adminPasswordState, isAdminLoginEmail } from "@/lib/admin-login";
import { rateLimited } from "@/lib/ratelimit";
import { sendMail } from "@/lib/mail";
import { site } from "@/lib/site";
import { fieldErrors, type FormState } from "./types";

async function sendVerificationEmail(user: { id: string; name: string; email: string }, welcome: boolean) {
  const link = `${site.url}/api/verify-email?token=${encodeURIComponent(await signEmailToken(user.id, user.email))}`;
  await sendMail(user.email, welcome ? `Welcome to ${site.name}` : `Confirm your email — ${site.name}`, [
    `Hello ${user.name},`,
    welcome
      ? "Your student account is ready. You can book sessions, enrol in courses and see your bookings at any time."
      : "Please confirm your email address.",
    "Confirm your email so we can show bookings you made before you had an account (link valid for 2 days):",
    link,
    site.motto,
  ]);
}

const registerSchema = z.object({
  name: z.string().trim().min(2, "Please enter your full name").max(100),
  email: z.string().trim().toLowerCase().email("Enter a valid email address"),
  phone: z.string().trim().max(30).optional(),
  country: z.string().trim().max(60).optional(),
  stage: z.string().trim().max(60).optional(),
  interests: z.array(z.string().max(30)).max(5),
  password: z.string().min(8, "Use at least 8 characters").max(200),
  consent: z.literal("on", { message: "Please accept the privacy policy" }),
});

export async function register(_: FormState, form: FormData): Promise<FormState> {
  if (await rateLimited("register", 8, 60 * 60_000)) return { error: "Too many attempts. Please try again later." };
  const parsed = registerSchema.safeParse({ ...Object.fromEntries(form), interests: form.getAll("interests") });
  if (!parsed.success) return { error: "Please check the highlighted fields.", fields: fieldErrors(parsed.error.issues) };
  const { password, consent: _consent, ...data } = parsed.data;

  const exists = { error: "An account with this email already exists.", fields: { email: "Already registered — sign in instead" } };
  // The admin's address is reserved for the dashboard login.
  if (isAdminLoginEmail(data.email)) return exists;
  let user;
  try {
    [user] = await db()
      .insert(users)
      .values({ ...data, passwordHash: await bcrypt.hash(password, 12), role: "student", emailVerified: false })
      .returning();
  } catch (e) {
    if (isDuplicateKey(e)) return exists;
    throw e;
  }
  // Guest bookings made earlier with this email are linked only once the email is confirmed (see /api/verify-email).
  await startSession({ sub: user.id, role: "student", name: user.name, email: user.email });
  await sendVerificationEmail(user, true);
  redirect(safeNext(form.get("next")) || "/account?welcome=1");
}

export async function login(_: FormState, form: FormData): Promise<FormState> {
  if (await rateLimited("login", 10, 15 * 60_000)) return { error: "Too many sign-in attempts. Please wait 15 minutes." };
  const email = String(form.get("email") ?? "").trim().toLowerCase();
  const password = String(form.get("password") ?? "");
  if (!email || !password) return { error: "Enter your email and password." };
  // Also limit per account, so guessing one password from many addresses is slowed down too.
  if (await rateLimited("login-account", 20, 15 * 60_000, email)) return { error: "Too many sign-in attempts. Please wait 15 minutes." };

  const wrong = { error: "Email or password is incorrect." };

  // The admin: ADMIN_EMAIL + the designated ADMIN_PASSWORD from Vercel. Only that password opens it.
  if (isAdminLoginEmail(email) && adminPasswordState() !== "missing") {
    if (!adminPasswordMatches(password)) {
      // The page only says "incorrect"; the reason goes to the server log (Vercel → Logs).
      console.warn(
        adminPasswordState() === "short"
          ? "[login] Admin sign-in refused: ADMIN_PASSWORD is shorter than 12 characters. Set a longer one in Vercel and redeploy."
          : "[login] Admin sign-in refused: the password typed doesn't match ADMIN_PASSWORD.",
      );
      return wrong;
    }
    const name = process.env.ADMIN_NAME?.trim() || "Harriet K";
    const [admin] = await db()
      .insert(users)
      .values({ name, email, role: "admin", emailVerified: true })
      // Whatever the account was before (e.g. someone registered this address as a student), it is now the admin's,
      // opened only by ADMIN_PASSWORD: no stored password, no Google link.
      .onConflictDoUpdate({ target: users.email, set: { name, role: "admin", emailVerified: true, passwordHash: null, googleId: null } })
      .returning();
    await startSession({ sub: admin.id, role: "admin", name: admin.name, email: admin.email });
    redirect(safeNext(form.get("next")) || "/admin");
  }

  if (isAdminLoginEmail(email)) console.warn("[login] Admin sign-in refused: ADMIN_PASSWORD isn't set in this deployment (Vercel → Environment Variables, Production, then Redeploy).");
  const [user] = await db().select().from(users).where(eq(users.email, email)).limit(1);
  // Compare against a dummy hash when the user doesn't exist, so timing doesn't reveal which emails are registered.
  const ok = await bcrypt.compare(password, user?.passwordHash ?? "$2b$12$Zz8204AtOzoCRpxxgBKmfu5CSDLcKSBkqrwtPmOKem6t4iitDo3lW");
  if (!user || !ok) return wrong;

  await startSession({ sub: user.id, role: user.role === "admin" ? "admin" : "student", name: user.name, email: user.email });
  redirect(safeNext(form.get("next")) || (user.role === "admin" ? "/admin" : "/account"));
}

export async function logout() {
  await endSession();
  redirect("/");
}

export async function resendVerification(_: FormState): Promise<FormState> {
  const session = await getSession();
  if (!session) redirect("/login?next=/account");
  if (await rateLimited("verify-email", 3, 60 * 60_000, session.sub)) return { error: "We've sent a few already. Please check your inbox and spam folder." };
  const [user] = isId(session.sub) ? await db().select().from(users).where(eq(users.id, session.sub)).limit(1) : [];
  if (!user) redirect("/login?next=/account");
  if (user.emailVerified) return { ok: true, message: "Your email is already confirmed." };
  await sendVerificationEmail(user, false);
  return { ok: true, message: `We've sent a confirmation link to ${user.email}.` };
}
