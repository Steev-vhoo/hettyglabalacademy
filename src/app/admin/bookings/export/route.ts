import { getSession } from "@/lib/auth";
import { desc } from "drizzle-orm";
import { db } from "@/lib/db";
import { bookings } from "@/lib/models";

export const dynamic = "force-dynamic";

const cell = (v: unknown) => {
  let s = v == null ? "" : v instanceof Date ? v.toISOString() : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`; // stop spreadsheet formula injection
  return `"${s.replace(/"/g, '""')}"`;
};

export async function GET() {
  const s = await getSession();
  if (s?.role !== "admin") return new Response("Forbidden", { status: 403 });
  const rows = await db().select().from(bookings).orderBy(desc(bookings.createdAt)).limit(5000);
  const head = ["Created", "Name", "Email", "Phone", "Country", "Service", "Starts (UTC)", "Session type", "Platform", "Status", "Amount", "Currency", "Payment", "Provider", "Reference", "Notes"];
  const lines = rows.map((b) =>
    [b.createdAt, b.name, b.email, b.phone, b.country, b.serviceName, b.startsAt, b.sessionType, b.platform, b.status, b.paymentAmount / 100, b.paymentCurrency, b.paymentStatus, b.paymentProvider, b.paymentReference, b.notes].map(cell).join(","),
  );
  return new Response([head.map(cell).join(","), ...lines].join("\n"), {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="hga-bookings-${new Date().toISOString().slice(0, 10)}.csv"` },
  });
}
