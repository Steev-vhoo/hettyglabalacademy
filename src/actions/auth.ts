"use server";

import bcrypt from "bcryptjs";
import { redirect } from "next/navigation";
import { z } from "zod";
import { db } from "@/lib/db";
import { User, type UserDoc } from "@/lib/models";
import { endSession, getSession, startSession } from "@/lib/auth";
import { signEmailToken } from "@/lib/session";
import { safeNext } from "@/lib/safe-next";
import { rateLimited } from "@/lib/ratelimit";
import { sendMail } from "@/lib/mail";
import { site } from "@/lib/site";
import { fieldErrors, type FormState } from "./types";

async function sendVerificationEmail(user: { _id: unknown; name: string; email: string }, welcome: boolean) {
  const link = `${site.url}/api/verify-email?token=${encodeURIComponent(await signEmailToken(String(user._id), user.email))}`;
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

  await db();
  if (await User.exists({ email: data.email })) {
    return { error: "An account with this email already exists.", fields: { email: "Already registered — sign in instead" } };
  }
  const user = await User.create({ ...data, passwordHash: await bcrypt.hash(password, 12), role: "student", emailVerified: false });
  // Guest bookings made earlier with this email are linked only once the email is confirmed (see /api/verify-email).
  await startSession({ sub: String(user._id), role: "student", name: user.name, email: user.email });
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

  await db();
  const user = await User.findOne({ email }).select("+passwordHash").lean<UserDoc>();
  // Compare against a dummy hash when the user doesn't exist, so timing doesn't reveal which emails are registered.
  const ok = await bcrypt.compare(password, user?.passwordHash ?? "$2b$12$Zz8204AtOzoCRpxxgBKmfu5CSDLcKSBkqrwtPmOKem6t4iitDo3lW");
  if (!user || !ok) return { error: "Email or password is incorrect." };

  await startSession({ sub: String(user._id), role: user.role === "admin" ? "admin" : "student", name: user.name, email: user.email });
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
  await db();
  const user = await User.findById(session.sub).lean<UserDoc>();
  if (!user) redirect("/login?next=/account");
  if (user.emailVerified) return { ok: true, message: "Your email is already confirmed." };
  await sendVerificationEmail(user, false);
  return { ok: true, message: `We've sent a confirmation link to ${user.email}.` };
}
