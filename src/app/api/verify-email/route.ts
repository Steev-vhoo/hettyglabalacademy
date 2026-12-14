import { NextResponse } from "next/server";
import { and, eq, isNull } from "drizzle-orm";
import { db, isId } from "@/lib/db";
import { bookings, users } from "@/lib/models";
import { verifyEmailToken } from "@/lib/session";
import { site } from "@/lib/site";

export const dynamic = "force-dynamic";

/** The link in the welcome / confirm-email message. Marks the email as confirmed and links earlier guest bookings. */
export async function GET(req: Request) {
  const token = new URL(req.url).searchParams.get("token") ?? "";
  const claim = token ? await verifyEmailToken(token) : null;
  if (!claim || !isId(claim.sub)) return NextResponse.redirect(`${site.url}/account?verify=invalid`);
  // Matching on the email too means a link stops working if the account's email has since changed.
  const [user] = await db()
    .update(users)
    .set({ emailVerified: true })
    .where(and(eq(users.id, claim.sub), eq(users.email, claim.email)))
    .returning();
  if (!user) return NextResponse.redirect(`${site.url}/account?verify=invalid`);
  await db().update(bookings).set({ userId: user.id }).where(and(eq(bookings.email, user.email), isNull(bookings.userId)));
  return NextResponse.redirect(`${site.url}/account?verify=ok`);
}
