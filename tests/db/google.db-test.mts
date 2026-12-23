/** Linking Google to student accounts, against a real Postgres (see booking.db-test.mts for how to run; wipes the database). */
import { after, before, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { eq, sql } from "drizzle-orm";

const url = process.env.TEST_DATABASE_URL;
if (!url) throw new Error("Set TEST_DATABASE_URL to an empty test database.");
process.env.DATABASE_URL = url;
delete process.env.SMTP_HOST;

const { db } = await import("../../src/lib/db");
const { users } = await import("../../src/lib/models");
const { findOrCreateGoogleStudent } = await import("../../src/lib/google-user");

const ama = { sub: "google-1", email: "ama@example.com", name: "Ama" };
before(() => void execFileSync("node", ["scripts/migrate.mjs"], { env: { ...process.env, DATABASE_URL: url } }));
beforeEach(async () => void (await db().execute(sql`truncate users, bookings cascade`)));
after(async () => void (await (globalThis as { _hgaPool?: { end(): Promise<void> } })._hgaPool?.end()));

test("an unconfirmed account registered with someone's email doesn't survive their Google sign-in", async () => {
  const [squatter] = await db().insert(users).values({ name: "Someone", email: ama.email, passwordHash: "theirs" }).returning();
  const u = await findOrCreateGoogleStudent(ama);
  assert.notEqual(u.id, squatter.id);
  assert.equal(u.passwordHash, null);
  assert.equal((await db().select().from(users).where(eq(users.email, ama.email))).length, 1);
});

test("a confirmed account is linked and keeps its password", async () => {
  const [own] = await db().insert(users).values({ name: "Ama", email: ama.email, passwordHash: "hers", emailVerified: true }).returning();
  const u = await findOrCreateGoogleStudent(ama);
  assert.deepEqual([u.id, u.passwordHash, u.googleId], [own.id, "hers", ama.sub]);
});

test("two first sign-ins at once give one account", async () => {
  const [a, b] = await Promise.all([findOrCreateGoogleStudent(ama), findOrCreateGoogleStudent(ama)]);
  assert.equal(a.id, b.id);
});

test("an admin account is never linked or replaced", async () => {
  await db().insert(users).values({ name: "Admin", email: ama.email, role: "admin", passwordHash: "x" });
  await assert.rejects(findOrCreateGoogleStudent(ama));
  const [row] = await db().select().from(users);
  assert.deepEqual([row.role, row.googleId, row.passwordHash], ["admin", null, "x"]);
});
