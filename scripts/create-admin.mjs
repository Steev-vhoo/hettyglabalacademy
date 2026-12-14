// Creates (or resets the password of) the admin account.
// Usage: set ADMIN_EMAIL, ADMIN_PASSWORD (and optionally ADMIN_NAME) in .env.local, then `npm run create-admin`.
import pg from "pg";
import bcrypt from "bcryptjs";

const { ADMIN_EMAIL, ADMIN_PASSWORD, ADMIN_NAME = "Harriet K" } = process.env;
const DATABASE_URL = process.env.DATABASE_URL || process.env.POSTGRES_URL;
if (!DATABASE_URL || !ADMIN_EMAIL || !ADMIN_PASSWORD) {
  console.error("Set DATABASE_URL, ADMIN_EMAIL and ADMIN_PASSWORD in .env.local first (`vercel env pull .env.local` copies DATABASE_URL).");
  process.exit(1);
}
if (ADMIN_PASSWORD.length < 12) {
  console.error("Use an admin password of at least 12 characters.");
  process.exit(1);
}

const client = new pg.Client({ connectionString: DATABASE_URL });
await client.connect();
const email = ADMIN_EMAIL.trim().toLowerCase();
const passwordHash = await bcrypt.hash(ADMIN_PASSWORD, 12);
await client.query(
  `insert into users (name, email, password_hash, role, email_verified)
   values ($1, $2, $3, 'admin', true)
   on conflict (email) do update set name = excluded.name, password_hash = excluded.password_hash, role = 'admin', email_verified = true, updated_at = now()`,
  [ADMIN_NAME, email, passwordHash],
);
console.log(`Admin ready: ${email}. Sign in at /login (or with Google, if that is this email's Google account). Remove ADMIN_PASSWORD from .env.local now.`);
await client.end();
