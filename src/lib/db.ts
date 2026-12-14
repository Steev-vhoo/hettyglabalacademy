import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "./models";

/**
 * Neon Postgres. On Vercel, adding Neon from the Marketplace sets DATABASE_URL (pooled) automatically.
 * One small pool per server instance, reused across requests and hot reloads.
 */
type Db = ReturnType<typeof drizzle<typeof schema>>;
const g = globalThis as unknown as { _hgaDb?: Db; _hgaPool?: Pool };

export const databaseUrl = () => process.env.DATABASE_URL || process.env.POSTGRES_URL || "";

/** True when a database is configured — lets public pages render without one during setup/builds. */
export const hasDb = () => Boolean(databaseUrl());

export function db(): Db {
  if (g._hgaDb) return g._hgaDb;
  const url = databaseUrl();
  if (!url) throw new Error("DATABASE_URL is not set. Add Neon to the Vercel project, or copy .env.example to .env.local.");
  g._hgaPool = new Pool({ connectionString: url, max: 5, idleTimeoutMillis: 10_000, connectionTimeoutMillis: 8_000 });
  g._hgaDb = drizzle(g._hgaPool, { schema });
  return g._hgaDb;
}

/** Postgres unique-constraint violation (e.g. two bookings for the same start time, or a duplicate email). */
export const isDuplicateKey = (e: unknown) => {
  const err = e as { code?: string; cause?: { code?: string } } | null;
  return err?.code === "23505" || err?.cause?.code === "23505";
};

/** Postgres ids are UUIDs; check before querying so a bad id is "not found", not a database error. */
export const isId = (s: unknown): s is string => typeof s === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s);
