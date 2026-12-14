// Adds starter services and default availability. Safe to run more than once (existing items are left alone).
// PRICES ARE EXAMPLES — set the real ones in Admin › Services before launch.
// Run `npm run db:migrate` first (Vercel does this on each deploy) so the tables exist.
import pg from "pg";

const DATABASE_URL = process.env.DATABASE_URL || process.env.POSTGRES_URL;
if (!DATABASE_URL) {
  console.error("Set DATABASE_URL in .env.local first (`vercel env pull .env.local` copies it from Vercel).");
  process.exit(1);
}
const client = new pg.Client({ connectionString: DATABASE_URL });
await client.connect();

const starter = [
  { name: "Free discovery call", slug: "discovery-call", kind: "consultation", academy: "general", summary: "15 minutes to find the right department and plan for you.", durationMin: 15, priceGHS: 0, priceCAD: 0, order: 0 },
  // Nursing Education
  { name: "NCLEX-RN tutoring", slug: "nclex-tutoring", kind: "consultation", academy: "nursing", summary: "NCLEX-RN preparation and nursing exam coaching.", durationMin: 60, priceGHS: 60000, priceCAD: 6000, order: 10 },
  { name: "Nursing mentorship & IEN guidance", slug: "nursing-mentorship", kind: "consultation", academy: "nursing", summary: "Clinical knowledge, registration steps and guidance for internationally educated nurses.", durationMin: 45, priceGHS: 50000, priceCAD: 5000, order: 15 },
  // English Language Academy
  { name: "English for beginners lesson", slug: "english-lesson", kind: "consultation", academy: "english", summary: "Speaking, writing, reading and listening at your level.", durationMin: 60, priceGHS: 40000, priceCAD: 4000, order: 20 },
  { name: "CELPIP coaching", slug: "celpip-coaching", kind: "consultation", academy: "celpip", summary: "CELPIP strategies and timed practice with feedback.", durationMin: 60, priceGHS: 50000, priceCAD: 5000, order: 25 },
  // Global Mentorship & Career Development
  { name: "International career mentorship", slug: "mentorship-session", kind: "consultation", academy: "mentorship", summary: "Pathway guidance, professional development and career readiness.", durationMin: 45, priceGHS: 50000, priceCAD: 5000, order: 30 },
  { name: "Interview preparation", slug: "interview-prep", kind: "consultation", academy: "mentorship", summary: "Mock interview with feedback and a follow-up plan.", durationMin: 45, priceGHS: 50000, priceCAD: 5000, order: 35 },
  // Example course (hidden until you set dates)
  { name: "NCLEX-RN group course", slug: "nclex-group-course", kind: "course", academy: "nursing", summary: "Structured group course with weekly live classes.", durationMin: 60, priceGHS: 300000, priceCAD: 30000, schedule: "8 weeks · weekly live class, 8:00 am GMT", seats: 20, order: 50, active: false, formats: ["group"] },
];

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
   values ('main', 'Africa/Accra', $1, '{}', 30, 15, 12, 45)
   on conflict (key) do nothing`,
  [JSON.stringify([1, 2, 3, 4, 5, 6].map((day) => ({ day, start: 480, end: 540 })))],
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
