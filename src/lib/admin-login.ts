import { createHash, timingSafeEqual } from "node:crypto";

/**
 * The admin dashboard is opened with email + a designated password, both set in Vercel:
 * ADMIN_EMAIL and ADMIN_PASSWORD (at least 12 characters). Google sign-in never opens it.
 * (Pure apart from reading the environment, so it can be unit tested.)
 */
type Env = Record<string, string | undefined>;
export const ADMIN_PASSWORD_MIN = 12;

export const adminLoginEmail = (env: Env = process.env) => (env.ADMIN_EMAIL ?? "").trim().toLowerCase();

export const isAdminLoginEmail = (email: string, env: Env = process.env) => {
  const admin = adminLoginEmail(env);
  return admin !== "" && email.trim().toLowerCase() === admin;
};

/** "ok", "missing" (not set) or "short" (set, but too short to be accepted). */
export const adminPasswordState = (env: Env = process.env) => {
  const pw = env.ADMIN_PASSWORD ?? "";
  return pw === "" ? "missing" : pw.length < ADMIN_PASSWORD_MIN ? "short" : "ok";
};

/** Constant-time comparison with ADMIN_PASSWORD. False unless the designated password is set and long enough. */
export function adminPasswordMatches(password: string, env: Env = process.env) {
  if (adminPasswordState(env) !== "ok") return false;
  const digest = (s: string) => createHash("sha256").update(s, "utf8").digest();
  return timingSafeEqual(digest(password), digest(env.ADMIN_PASSWORD!));
}
