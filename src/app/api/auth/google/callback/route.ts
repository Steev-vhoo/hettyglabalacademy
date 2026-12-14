import { NextResponse, type NextRequest } from "next/server";
import { and, eq, isNull } from "drizzle-orm";
import { db, isDuplicateKey } from "@/lib/db";
import { bookings, users, type UserDoc } from "@/lib/models";
import { googleEnabled, googleProfile } from "@/lib/google";
import { GOOGLE_STATE_COOKIE, SESSION_COOKIE, signSession, verifyGoogleFlow } from "@/lib/session";
import { sessionCookieOptions } from "@/lib/auth";
import { sendMail } from "@/lib/mail";
import { site } from "@/lib/site";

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

  let user = await findOrCreateUser(profile);
  // The academy's admin: whoever signs in with Google as ADMIN_EMAIL (set in Vercel) gets the dashboard.
  const adminEmail = process.env.ADMIN_EMAIL?.trim().toLowerCase();
  if (adminEmail && user.email === adminEmail && user.role !== "admin") {
    [user] = await db().update(users).set({ role: "admin" }).where(eq(users.id, user.id)).returning();
  }
  // Google has verified this email, so bookings made earlier as a guest with it belong to this person.
  await db().update(bookings).set({ userId: user.id }).where(and(eq(bookings.email, user.email), isNull(bookings.userId)));
  const session = { sub: user.id, role: user.role === "admin" ? ("admin" as const) : ("student" as const), name: user.name, email: user.email };

  const res = NextResponse.redirect(`${site.url}${flow.next || (user.role === "admin" ? "/admin" : "/account")}`);
  res.cookies.set(SESSION_COOKIE, await signSession(session), sessionCookieOptions());
  res.cookies.delete({ name: GOOGLE_STATE_COOKIE, path: "/api/auth/google" });
  return res;
}

async function findOrCreateUser(p: { sub: string; email: string; name: string }): Promise<UserDoc> {
  const [byGoogle] = await db().select().from(users).where(eq(users.googleId, p.sub)).limit(1);
  if (byGoogle) return byGoogle;
  // Same email as an existing account (including Harriet's admin account): link Google to it.
  const [linked] = await db().update(users).set({ googleId: p.sub, emailVerified: true }).where(eq(users.email, p.email)).returning();
  if (linked) return linked;
  try {
    const [created] = await db().insert(users).values({ name: p.name, email: p.email, googleId: p.sub, role: "student", emailVerified: true }).returning();
    await sendMail(p.email, `Welcome to ${site.name}`, [
      `Hello ${p.name},`,
      "Your student account is ready. You can book sessions, enrol in courses and see your bookings at any time — just choose \"Continue with Google\" to sign in.",
      `${site.url}/account`,
      site.motto,
    ]);
    return created;
  } catch (e) {
    // Two sign-ins at once: the other one created the account first.
    if (!isDuplicateKey(e)) throw e;
    const [again] = await db().select().from(users).where(eq(users.email, p.email)).limit(1);
    if (!again) throw e;
    return again;
  }
}
