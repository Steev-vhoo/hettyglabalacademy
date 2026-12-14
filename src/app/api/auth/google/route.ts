import { NextResponse } from "next/server";
import { googleAuthUrl, googleEnabled, newGoogleFlow } from "@/lib/google";
import { GOOGLE_STATE_COOKIE, signGoogleFlow } from "@/lib/session";
import { safeNext } from "@/lib/safe-next";
import { site } from "@/lib/site";

export const dynamic = "force-dynamic";

/** "Continue with Google": remembers where to return to, then sends the person to Google. */
export async function GET(req: Request) {
  if (!googleEnabled()) return NextResponse.redirect(`${site.url}/login?error=google-off`);
  const flow = newGoogleFlow(safeNext(new URL(req.url).searchParams.get("next")));
  const res = NextResponse.redirect(googleAuthUrl(flow));
  res.cookies.set(GOOGLE_STATE_COOKIE, await signGoogleFlow(flow), {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax", // sent on Google's top-level redirect back to us
    path: "/api/auth/google",
    maxAge: 10 * 60,
  });
  return res;
}
