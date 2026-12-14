// Applies the SQL migrations in /drizzle to the database. Safe to run repeatedly (already-applied ones are skipped).
// Runs automatically before each Vercel build (see "vercel-build" in package.json).
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import pg from "pg";

const url = process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL || process.env.POSTGRES_URL;
if (!url) {
  console.warn("[migrate] No DATABASE_URL set — skipping database migrations.");
  process.exit(0);
}
const pool = new pg.Pool({ connectionString: url, max: 1 });
try {
  await migrate(drizzle(pool), { migrationsFolder: "drizzle" });
  console.log("[migrate] Database is up to date.");
} finally {
  await pool.end();
}
