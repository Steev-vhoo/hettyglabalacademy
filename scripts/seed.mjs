// Adds starter services and default availability. Safe to run more than once (existing items are left alone).
// PRICES ARE EXAMPLES — set the real ones in Admin › Services before launch.
// Run `npm run db:migrate` first (Vercel does this on each deploy) so the tables exist.
import pg from "pg";
import starter_data from "../src/lib/starter-data.json" with { type: "json" };

const DATABASE_URL = process.env.DATABASE_URL || process.env.POSTGRES_URL;
if (!DATABASE_URL) {
  console.error("Set DATABASE_URL in .env.local first (`vercel env pull .env.local` copies it from Vercel).");
  process.exit(1);
}
const client = new pg.Client({ connectionString: DATABASE_URL });
await client.connect();

const { services: starter, settings: defaults } = starter_data;

let added = 0;
for (const s of starter) {
  const r = await client.query(
    `insert into services (name, slug, kind, academy, summary, duration_min, price_ghs, price_cad, schedule, seats, formats, active, sort_order)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
     on conflict (slug) do nothing`,
    [s.name, s.slug, s.kind, s.academy, s.summary, s.durationMin, s.priceGHS, s.priceCAD, s.schedule ?? "", s.seats ?? 0, s.formats ?? ["individual", "group"], s.active ?? true, s.order],
  );
  added += r.rowCount;
}

// 8:00–9:00 am Ghana time (GMT), Monday–Saturday = 12:00–1:00 am in Vancouver (1:00–2:00 am in summer)
await client.query(
  `insert into settings (key, timezone, weekly, blocked_dates, slot_step_min, buffer_min, min_notice_hours, max_days_ahead)
   values ('main', $1, $2, '{}', $3, $4, $5, $6)
   on conflict (key) do nothing`,
  [defaults.timezone, JSON.stringify(defaults.weekly), defaults.slotStepMin, defaults.bufferMin, defaults.minNoticeHours, defaults.maxDaysAhead],
);

// Popular TikTok videos from @stylenurse1 (share links are resolved to full video URLs).
const starterVideos = ["https://vt.tiktok.com/ZSs2ASuhm/", "https://vt.tiktok.com/ZSs2SoUsE/", "https://vt.tiktok.com/ZSs2SouUg/"];
let order = Number((await client.query("select count(*) from videos")).rows[0].count) + 1;
for (const share of starterVideos) {
  let url = share;
  try {
    for (let i = 0; i < 5 && !/\/video\/\d+/.test(url); i++) {
      const res = await fetch(url, { redirect: "manual", headers: { "User-Agent": "Mozilla/5.0 (compatible; HGA-seed)" } });
      const loc = res.headers.get("location");
      if (!loc) break;
      url = new URL(loc, url).toString();
    }
  } catch (e) {
    console.warn(`Could not reach TikTok for ${share}: ${e.message}`);
  }
  const id = url.match(/\/video\/(\d{8,25})/)?.[1];
  if (!id) {
    console.warn(`Skipped ${share} — add it in Admin › TikTok videos instead.`);
    continue;
  }
  let title = "";
  try {
    const o = await fetch(`https://www.tiktok.com/oembed?url=${encodeURIComponent(url)}`);
    if (o.ok) title = ((await o.json()).title ?? "").slice(0, 200);
  } catch {}
  const r = await client.query(
    `insert into videos (url, video_id, title, featured, sort_order) values ($1, $2, $3, true, $4) on conflict (video_id) do nothing`,
    [url.split("?")[0], id, title, order++],
  );
  if (r.rowCount) console.log(`Added TikTok video ${id}`);
}

console.log(`Seed complete: ${added} new service(s). Review prices in Admin › Services — the seeded prices are only examples.`);
await client.end();
