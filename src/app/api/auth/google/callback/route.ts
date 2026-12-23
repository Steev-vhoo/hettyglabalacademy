import { NextResponse, type NextRequest } from "next/server";
import { and, eq, isNull } from "drizzle-orm";
import { db } from "@/lib/db";
import { bookings, users } from "@/lib/models";
import { findOrCreateGoogleStudent } from "@/lib/google-user";
import { googleEnabled, googleProfile } from "@/lib/google";
import { GOOGLE_STATE_COOKIE, SESSION_COOKIE, signSession, verifyGoogleFlow } from "@/lib/session";
import { sessionCookieOptions } from "@/lib/auth";
import { site } from "@/lib/site";
import { isAdminLoginEmail } from "@/lib/admin-login";

export const dynamic = "force-dynamic";

/** Google sends the person back here. Signs them in, creating a student account on first visit. */
export async function GET(req: NextRequest) {
  const fail = (reason: string) => {
    const res = NextResponse.redirect(`${site.url}/login?error=${reason}`);
    res.cookies.delete({ name: GOOGLE_STATE_COOKIE, path: "/api/auth/google" });
    return res;
  };
  if (!googleEnabled()) return fail("google-off");

  const params = req.nextUrl.searchParams;
  if (params.get("error")) return fail("google-cancelled"); // e.g. they closed Google's consent screen
  const flow = await verifyGoogleFlow(req.cookies.get(GOOGLE_STATE_COOKIE)?.value);
  const code = params.get("code");
  if (!flow || !code || params.get("state") !== flow.state) return fail("google");

  const profile = await googleProfile(code, flow).catch((e) => {
    console.error("[google] sign-in failed", e);
    return null;
  });
  if (!profile) return fail("google");

  // Google is for students. The admin dashboard is opened only with email + the designated password.
  if (isAdminLoginEmail(profile.email)) return fail("google-admin");
  const [existing] = await db().select({ role: users.role }).from(users).where(eq(users.email, profile.email)).limit(1);
  if (existing?.role === "admin") return fail("google-admin");
  const user = await findOrCreateGoogleStudent(profile);
  if (user.role === "admin") return fail("google-admin");
  // Google has verified this email, so bookings made earlier as a guest with it belong to this person.
  await db().update(bookings).set({ userId: user.id }).where(and(eq(bookings.email, user.email), isNull(bookings.userId)));
  const session = { sub: user.id, role: "student" as const, name: user.name, email: user.email };

  // Never land a student on the admin area.
  const next = flow.next && !flow.next.startsWith("/admin") ? flow.next : "/account";
  const res = NextResponse.redirect(`${site.url}${next}`);
  res.cookies.set(SESSION_COOKIE, await signSession(session), sessionCookieOptions());
  res.cookies.delete({ name: GOOGLE_STATE_COOKIE, path: "/api/auth/google" });
  return res;
}
