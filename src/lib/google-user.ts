import "server-only";
import { and, eq } from "drizzle-orm";
import { db, isDuplicateKey } from "./db";
import { users, type UserDoc } from "./models";
import { sendMail } from "./mail";
import { site } from "./site";

/** The student account for a Google profile (Google has verified its email). Callers refuse admin accounts. */
export async function findOrCreateGoogleStudent(p: { sub: string; email: string; name: string }): Promise<UserDoc> {
  const [byGoogle] = await db().select().from(users).where(eq(users.googleId, p.sub)).limit(1);
  if (byGoogle) return byGoogle;

  // Same email, already confirmed: the same person, so link Google and keep their password too.
  const [linked] = await db()
    .update(users)
    .set({ googleId: p.sub })
    .where(and(eq(users.email, p.email), eq(users.role, "student"), eq(users.emailVerified, true)))
    .returning();
  if (linked) return linked;

  try {
    const { user, isNew } = await db().transaction(async (tx) => {
      // Same email, never confirmed: anyone could have registered it with their own password. Google proves who owns
      // the address, so replace that account. A new id also ends any session opened with the old password.
      const [old] = await tx
        .delete(users)
        .where(and(eq(users.email, p.email), eq(users.role, "student"), eq(users.emailVerified, false)))
        .returning();
      const [created] = await tx
        .insert(users)
        .values({ name: p.name, email: p.email, googleId: p.sub, role: "student", emailVerified: true })
        .returning();
      return { user: created, isNew: !old };
    });
    if (isNew) {
      await sendMail(p.email, `Welcome to ${site.name}`, [
        `Hello ${p.name},`,
        "Your student account is ready. You can book sessions, enrol in courses and see your bookings at any time — just choose \"Continue with Google\" to sign in.",
        `${site.url}/account`,
        site.motto,
      ]);
    }
    return user;
  } catch (e) {
    // Two sign-ins at once: the other one created the account first.
    if (!isDuplicateKey(e)) throw e;
    const [again] = await db().select().from(users).where(eq(users.googleId, p.sub)).limit(1);
    if (!again) throw e;
    return again;
  }
}
