import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { Booking, User } from "@/lib/models";
import { verifyEmailToken } from "@/lib/session";
import { site } from "@/lib/site";

export const dynamic = "force-dynamic";

/** The link in the welcome / confirm-email message. Marks the email as confirmed and links earlier guest bookings. */
export async function GET(req: Request) {
  const token = new URL(req.url).searchParams.get("token") ?? "";
  const claim = token ? await verifyEmailToken(token) : null;
  if (!claim || !/^[a-f0-9]{24}$/.test(claim.sub)) return NextResponse.redirect(`${site.url}/account?verify=invalid`);
  await db();
  // Matching on the email too means a link stops working if the account's email has since changed.
  const user = await User.findOneAndUpdate({ _id: claim.sub, email: claim.email }, { $set: { emailVerified: true } }, { new: true });
  if (!user) return NextResponse.redirect(`${site.url}/account?verify=invalid`);
  await Booking.updateMany({ email: user.email, user: { $exists: false } }, { $set: { user: user._id } });
  return NextResponse.redirect(`${site.url}/account?verify=ok`);
}
