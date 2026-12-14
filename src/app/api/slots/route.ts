import { and, eq } from "drizzle-orm";
import { db, isId } from "@/lib/db";
import { services } from "@/lib/models";
import { availableSlots } from "@/lib/booking";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const id = new URL(req.url).searchParams.get("service") ?? "";
  if (!isId(id)) return Response.json({ error: "Invalid service" }, { status: 400 });
  try {
    const [service] = await db()
      .select()
      .from(services)
      .where(and(eq(services.id, id), eq(services.active, true), eq(services.kind, "consultation")))
      .limit(1);
    if (!service) return Response.json({ error: "Not found" }, { status: 404 });
    const slots = await availableSlots(service);
    return Response.json({ slots }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    console.error("[slots]", e);
    return Response.json({ error: "Unavailable" }, { status: 503 });
  }
}
