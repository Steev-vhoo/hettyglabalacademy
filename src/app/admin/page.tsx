import Link from "next/link";
import { and, count, desc, eq, gte, lte, ne, sum } from "drizzle-orm";
import { db } from "@/lib/db";
import { bookings, messages, posts, users } from "@/lib/models";
import { formatDate, money, STATUS_LABEL } from "@/lib/format";
import { StatusPill } from "@/components/ui";
import { AdminHeader, Panel, Stat, td, th } from "./ui";
import { SetupChecklist } from "./SetupChecklist";
import { setupStatus } from "@/lib/setup";

export default async function AdminOverview() {
  const now = new Date();
  const week = new Date(Date.now() + 7 * 86400_000);
  const monthAgo = new Date(Date.now() - 30 * 86400_000);
  const q = db();
  const n = async (p: Promise<{ n: number }[]>) => (await p)[0]?.n ?? 0;
  const [checks, upcoming, pending, unread, published, drafts, students, recent, unreadMessages, revenue] = await Promise.all([
    setupStatus(),
    n(q.select({ n: count() }).from(bookings).where(and(eq(bookings.status, "confirmed"), gte(bookings.startsAt, now), lte(bookings.startsAt, week)))),
    n(q.select({ n: count() }).from(bookings).where(eq(bookings.status, "pending"))),
    n(q.select({ n: count() }).from(messages).where(eq(messages.read, false))),
    n(q.select({ n: count() }).from(posts).where(eq(posts.status, "published"))),
    n(q.select({ n: count() }).from(posts).where(eq(posts.status, "draft"))),
    n(q.select({ n: count() }).from(users).where(eq(users.role, "student"))),
    q.select().from(bookings).where(ne(bookings.status, "cancelled")).orderBy(desc(bookings.createdAt)).limit(8),
    q.select().from(messages).where(eq(messages.read, false)).orderBy(desc(messages.createdAt)).limit(4),
    q
      .select({ currency: bookings.paymentCurrency, total: sum(bookings.paymentAmount).mapWith(Number) })
      .from(bookings)
      .where(and(eq(bookings.paymentStatus, "paid"), gte(bookings.paidAt, monthAgo)))
      .groupBy(bookings.paymentCurrency),
  ]);

  return (
    <>
      <AdminHeader title="Overview" intro="What's happening at the academy.">
        <Link href="/admin/blog/new" className="btn-primary">+ New blog post</Link>
        <Link href="/admin/availability" className="btn-outline">Set availability</Link>
      </AdminHeader>
      <SetupChecklist checks={checks} />
      <div className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
        <Stat label="Confirmed, next 7 days" value={upcoming} />
        <Stat label="Pending confirmation" value={pending} note="Free bookings awaiting you" />
        <Stat label="Unread messages" value={unread} />
        <Stat label="Students registered" value={students} />
        <Stat label="Paid, last 30 days" value={revenue.length ? revenue.map((r) => money(r.total, r.currency)).join(" + ") : "—"} note={`${published} posts live · ${drafts} drafts`} />
      </div>
      <div className="grid gap-6 xl:grid-cols-[1.6fr_1fr]">
        <Panel title="Recent bookings">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[560px]">
              <thead><tr><th className={th}>Client</th><th className={th}>Service</th><th className={th}>When</th><th className={th}>Status</th></tr></thead>
              <tbody>
                {recent.map((b) => (
                  <tr key={b.id}>
                    <td className={td}><Link href={`/admin/bookings?id=${b.id}`} className="font-semibold">{b.name}</Link><br /><span className="text-muted">{b.country}</span></td>
                    <td className={td}>{b.serviceName}</td>
                    <td className={td}>{b.startsAt ? formatDate(b.startsAt, { dateStyle: "medium", timeStyle: "short" }) : "Course"}</td>
                    <td className={td}><StatusPill status={b.status} label={STATUS_LABEL[b.status]} /></td>
                  </tr>
                ))}
                {recent.length === 0 && <tr><td className={td} colSpan={4}>No bookings yet.</td></tr>}
              </tbody>
            </table>
          </div>
        </Panel>
        <Panel title="Unread messages">
          <ul className="flex flex-col gap-4">
            {unreadMessages.map((m) => (
              <li key={m.id} className="text-sm">
                <strong>{m.name}</strong> · <span className="text-muted">{m.topic}</span>
                <p className="line-clamp-2 text-muted">{m.message}</p>
              </li>
            ))}
            {unreadMessages.length === 0 && <li className="text-sm text-muted">All caught up.</li>}
          </ul>
          <Link href="/admin/messages" className="mt-4 inline-block text-sm font-semibold">All messages →</Link>
        </Panel>
      </div>
    </>
  );
}
