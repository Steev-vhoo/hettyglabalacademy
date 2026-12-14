/**
 * Booking and payment rules against a real Postgres database.
 * Run with: TEST_DATABASE_URL=postgres://… npm run test:db   (the database is wiped first — never point it at production)
 */
import { after, before, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { eq, sql } from "drizzle-orm";

const url = process.env.TEST_DATABASE_URL;
if (!url) throw new Error("Set TEST_DATABASE_URL to an empty test database.");
process.env.DATABASE_URL = url;
delete process.env.SMTP_HOST; // emails are logged, not sent

const { db } = await import("../../src/lib/db");
const { bookings, services, settings, users } = await import("../../src/lib/models");
const { reserveBooking, markPaid, myBookingsFilter, releaseExpiredHolds, seatsLeft } = await import("../../src/lib/booking");

before(() => {
  execFileSync("node", ["scripts/migrate.mjs"], { env: { ...process.env, DATABASE_URL: url }, stdio: "inherit" });
});
after(async () => {
  await (globalThis as { _hgaPool?: { end(): Promise<void> } })._hgaPool?.end();
});
beforeEach(async () => {
  await db().execute(sql`truncate bookings, users, services, settings restart identity cascade`);
  await db().insert(settings).values({ key: "main", timezone: "Africa/Accra", weekly: [], bufferMin: 15 });
});

let n = 0;
const ref = () => `HGA-${String(++n).padStart(16, "0")}`;
const service = async (extra: Partial<typeof services.$inferInsert> = {}) =>
  (await db().insert(services).values({ name: "NCLEX", slug: `s-${++n}`, kind: "consultation", durationMin: 60, priceGHS: 60000, priceCAD: 6000, ...extra }).returning())[0];
const at = (iso: string, min = 60) => ({ startsAt: new Date(iso), endsAt: new Date(new Date(iso).getTime() + min * 60_000), slotKey: new Date(iso).toISOString() });
const values = (s: { id: string; name: string; kind: "consultation" | "course" }, extra: Partial<typeof bookings.$inferInsert> = {}) => ({
  serviceId: s.id, serviceName: s.name, kind: s.kind, name: "Ama", email: "ama@example.com", paymentReference: ref(), ...extra,
});

test("two people booking overlapping times at the same moment: exactly one succeeds", async () => {
  const s = await service();
  const results = await Promise.all([
    reserveBooking(s, values(s, at("2030-01-07T08:00:00Z"))),
    reserveBooking(s, values(s, { ...at("2030-01-07T08:30:00Z"), email: "kofi@example.com" })),
  ]);
  assert.equal(results.filter((r) => "booking" in r).length, 1);
  assert.deepEqual(results.filter((r) => "error" in r).map((r) => ("error" in r ? r.error : "")), ["taken"]);
});

test("the buffer between sessions is respected; a time after it is free", async () => {
  const s = await service();
  assert.ok("booking" in (await reserveBooking(s, values(s, at("2030-01-07T08:00:00Z")))));
  assert.deepEqual(await reserveBooking(s, values(s, at("2030-01-07T09:10:00Z"))), { error: "taken" }); // inside the 15-min buffer
  assert.ok("booking" in (await reserveBooking(s, values(s, at("2030-01-07T09:15:00Z")))));
});

test("last course seat: two enrolments at once, exactly one gets it", async () => {
  const c = await service({ kind: "course", seats: 1 });
  const results = await Promise.all([reserveBooking(c, values(c)), reserveBooking(c, values(c, { email: "b@example.com" }))]);
  assert.equal(results.filter((r) => "booking" in r).length, 1);
  assert.equal(await seatsLeft(c), 0);
});

test("markPaid: concurrent callback + webhook confirm once; wrong amount is refused", async () => {
  const s = await service();
  const r = await reserveBooking(s, values(s, { ...at("2030-01-08T08:00:00Z"), status: "pending_payment", paymentProvider: "paystack", paymentAmount: 60000, paymentCurrency: "GHS", paymentStatus: "unpaid", holdExpiresAt: new Date(Date.now() + 30 * 60_000) }));
  assert.ok("booking" in r);
  const refId = r.booking.paymentReference;
  assert.equal((await markPaid(refId, 100, "GHS")).ok, false);
  const logs: string[] = [];
  const orig = console.info;
  console.info = (m: string) => logs.push(String(m));
  try {
    const [a, b] = await Promise.all([markPaid(refId, 60000, "ghs"), markPaid(refId, 60000, "GHS")]);
    assert.ok(a.ok && b.ok);
  } finally {
    console.info = orig;
  }
  const [row] = await db().select().from(bookings).where(eq(bookings.paymentReference, refId));
  assert.equal(row.status, "confirmed");
  assert.equal(row.paymentStatus, "paid");
  assert.equal(logs.filter((l) => l.includes("Payment received — you're booked") && l.includes("to=ama@example.com")).length, 1, "student emailed once");
});

test("markPaid: a booking the student cancelled stays cancelled and is flagged", async () => {
  const s = await service();
  const r = await reserveBooking(s, values(s, { ...at("2030-01-09T08:00:00Z"), status: "pending_payment", paymentProvider: "stripe", paymentAmount: 6000, paymentCurrency: "CAD", paymentStatus: "unpaid" }));
  assert.ok("booking" in r);
  await db().update(bookings).set({ status: "cancelled", cancelledBy: "student", slotKey: null }).where(eq(bookings.id, r.booking.id));
  await markPaid(r.booking.paymentReference, 6000, "cad");
  const [row] = await db().select().from(bookings).where(eq(bookings.id, r.booking.id));
  assert.equal(row.status, "cancelled");
  assert.equal(row.paymentStatus, "paid");
  assert.match(row.adminNotes ?? "", /refund or rebook/);
});

test("markPaid: an expired hold is revived if the time is free, flagged if someone took it", async () => {
  const s = await service();
  const hold = { status: "pending_payment" as const, paymentProvider: "paystack" as const, paymentAmount: 60000, paymentCurrency: "GHS", paymentStatus: "unpaid" as const, holdExpiresAt: new Date(Date.now() - 60_000) };
  const free = await reserveBooking(s, values(s, { ...at("2030-01-10T08:00:00Z"), ...hold }));
  const lost = await reserveBooking(s, values(s, { ...at("2030-01-11T08:00:00Z"), ...hold }));
  assert.ok("booking" in free && "booking" in lost);
  await releaseExpiredHolds();
  // Someone else books 08:30 on the 11th, overlapping the released hold.
  assert.ok("booking" in (await reserveBooking(s, values(s, { ...at("2030-01-11T08:30:00Z"), email: "kofi@example.com" }))));
  await markPaid(free.booking.paymentReference, 60000, "GHS");
  await markPaid(lost.booking.paymentReference, 60000, "GHS");
  const [f] = await db().select().from(bookings).where(eq(bookings.id, free.booking.id));
  const [l] = await db().select().from(bookings).where(eq(bookings.id, lost.booking.id));
  assert.equal(f.status, "confirmed");
  assert.ok(f.slotKey);
  assert.equal(l.status, "pending");
  assert.equal(l.slotKey, null);
  assert.match(l.adminNotes ?? "", /reschedule/);
});

test("a student sees guest bookings under their email only after confirming it", async () => {
  const s = await service({ kind: "course" });
  await reserveBooking(s, values(s, { email: "ama@example.com" }));
  const [u] = await db().insert(users).values({ name: "Ama", email: "ama@example.com", passwordHash: "x" }).returning();
  const visible = async () => (await db().select().from(bookings).where(myBookingsFilter((await db().select().from(users).where(eq(users.id, u.id)))[0]))).length;
  assert.equal(await visible(), 0);
  await db().update(users).set({ emailVerified: true }).where(eq(users.id, u.id));
  assert.equal(await visible(), 1);
});
