"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireAdmin } from "@/lib/auth";
import { and, asc, desc, eq, max, ne } from "drizzle-orm";
import { db, isDuplicateKey, isId } from "@/lib/db";
import { ACADEMIES, BOOKING_STATUSES, bookings, messages, POST_CATEGORIES, posts, RESOURCE_CATEGORIES, resources, services, settings, videos } from "@/lib/models";
import { notifyBooking, overlapsAnotherBooking, withBookingLock } from "@/lib/booking";
import { deleteUploaded } from "@/lib/blob";
import { slugify } from "@/lib/format";
import { hhmmToMinutes } from "@/lib/slots";
import { resolveTikTokUrl, tiktokId, tiktokTitle } from "@/lib/tiktok";
import { fieldErrors, type FormState } from "./types";
import starterData from "@/lib/starter-data.json";
import { SESSION_TYPES } from "@/lib/constants";

const objectId = z.string().refine(isId, "Invalid id");
const optionalUrl = z.union([z.literal(""), z.string().trim().url().startsWith("https://", "Use an https:// link")]);
const toMinor = (v: string) => (v.trim() === "" ? null : Math.round(Number(v) * 100));

async function admin() {
  await requireAdmin();
}

/* ---------------- Bookings ---------------- */

const bookingUpdate = z.object({
  id: objectId,
  status: z.enum(BOOKING_STATUSES),
  meetingLink: optionalUrl,
  adminNotes: z.string().max(4000),
  notify: z.string().optional(),
});

export async function updateBooking(_: FormState, form: FormData): Promise<FormState> {
  await admin();
  const parsed = bookingUpdate.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { error: "Please check the fields.", fields: fieldErrors(parsed.error.issues) };
  const d = parsed.data;
  const slotTaken = { error: "That time is now held by another booking. Cancel or move the other booking first." };
  const result = await withBookingLock(async (tx) => {
    const [b] = await tx.select().from(bookings).where(eq(bookings.id, d.id)).limit(1);
    if (!b) return { error: "Booking not found." } as const;
    const changes: Partial<typeof bookings.$inferInsert> = { status: d.status, meetingLink: d.meetingLink || null, adminNotes: d.adminNotes };
    if (d.status === "cancelled") {
      changes.slotKey = null;
      if (b.status !== "cancelled") changes.cancelledBy = "admin";
    } else {
      changes.cancelledBy = null;
      if (b.startsAt && b.endsAt && !b.slotKey) {
        // Re-opening a booking whose slot was released: the time must still be free (not just the exact start).
        if (await overlapsAnotherBooking(tx, { id: b.id, startsAt: b.startsAt, endsAt: b.endsAt })) return slotTaken;
        changes.slotKey = b.startsAt.toISOString();
      }
    }
    try {
      const [updated] = await tx.update(bookings).set(changes).where(eq(bookings.id, b.id)).returning();
      return { before: b.status, updated };
    } catch (e) {
      if (isDuplicateKey(e)) return slotTaken;
      throw e;
    }
  });
  if ("error" in result) return { error: result.error };
  const { before, updated } = result;
  if (d.notify && before !== d.status && (d.status === "confirmed" || d.status === "cancelled")) {
    await notifyBooking(updated, d.status);
  }
  revalidatePath("/admin/bookings");
  return { ok: true, message: "Booking updated." };
}

/* ---------------- Availability ---------------- */

export async function saveAvailability(_: FormState, form: FormData): Promise<FormState> {
  await admin();
  const weekly: { day: number; start: number; end: number }[] = [];
  for (let day = 0; day < 7; day++) {
    if (form.get(`on-${day}`) !== "on") continue;
    const ranges = String(form.get(`hours-${day}`) ?? "").split(",").map((r) => r.trim()).filter(Boolean);
    for (const r of ranges) {
      const m = r.match(/^(\d{1,2}:\d{2})\s*-\s*(\d{1,2}:\d{2})$/);
      if (!m) return { error: `Day ${day}: use hours like 09:00-12:00, 14:00-17:00` };
      const start = hhmmToMinutes(m[1]);
      const end = hhmmToMinutes(m[2]);
      if (end <= start || end > 24 * 60) return { error: `Check the hours "${r}"` };
      weekly.push({ day, start, end });
    }
  }
  const timezone = String(form.get("timezone") ?? "");
  try {
    new Intl.DateTimeFormat("en", { timeZone: timezone });
  } catch {
    return { error: "Unknown timezone." };
  }
  const blockedDates = String(form.get("blockedDates") ?? "").split(/[\s,]+/).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d));
  // An empty field means the default; 0 is a real value (e.g. no buffer between sessions).
  const num = (k: string, lo: number, hi: number, def: number) => {
    const raw = String(form.get(k) ?? "").trim();
    const n = raw === "" ? NaN : Number(raw);
    return Number.isFinite(n) ? Math.min(hi, Math.max(lo, Math.round(n))) : def;
  };
  const values = {
    timezone,
    weekly,
    blockedDates,
    slotStepMin: num("slotStepMin", 5, 240, 30),
    bufferMin: num("bufferMin", 0, 240, 15),
    minNoticeHours: num("minNoticeHours", 0, 336, 12),
    maxDaysAhead: num("maxDaysAhead", 1, 365, 45),
  };
  await db().insert(settings).values({ key: "main", ...values }).onConflictDoUpdate({ target: settings.key, set: values });
  revalidatePath("/admin/availability");
  return { ok: true, message: "Availability saved. New times show on the booking page immediately." };
}

/* ---------------- Services ---------------- */

const serviceSchema = z.object({
  id: z.union([objectId, z.literal("")]),
  name: z.string().trim().min(2).max(120),
  kind: z.enum(["consultation", "course"]),
  academy: z.enum(ACADEMIES),
  summary: z.string().trim().max(300),
  durationMin: z.coerce.number().int().min(10).max(480),
  priceGHS: z.string().regex(/^(\d+(\.\d{1,2})?)?$/, "Use a number like 150 or 150.00"),
  priceCAD: z.string().regex(/^(\d+(\.\d{1,2})?)?$/, "Use a number like 60 or 60.00"),
  startDate: z.string().optional(),
  schedule: z.string().trim().max(200),
  seats: z.coerce.number().int().min(0).max(10000),
  formats: z.array(z.enum(SESSION_TYPES)).min(1, "Offer at least one session type"),
  order: z.coerce.number().int(),
  active: z.string().optional(),
});

export async function saveService(_: FormState, form: FormData): Promise<FormState> {
  await admin();
  const parsed = serviceSchema.safeParse({ ...Object.fromEntries(form), formats: form.getAll("formats") });
  if (!parsed.success) return { error: "Please check the highlighted fields.", fields: fieldErrors(parsed.error.issues) };
  const d = parsed.data;
  const data = {
    name: d.name,
    kind: d.kind,
    academy: d.academy,
    summary: d.summary,
    durationMin: d.durationMin,
    priceGHS: toMinor(d.priceGHS),
    priceCAD: toMinor(d.priceCAD),
    startDate: d.startDate ? new Date(d.startDate) : null,
    schedule: d.schedule,
    seats: d.seats,
    formats: d.formats,
    order: d.order,
    active: d.active === "on",
  };
  if (d.id) await db().update(services).set(data).where(eq(services.id, d.id));
  else {
    let slug = slugify(d.name) || "service";
    const [taken] = await db().select({ id: services.id }).from(services).where(eq(services.slug, slug)).limit(1);
    if (taken) slug = `${slug}-${Date.now().toString(36)}`;
    await db().insert(services).values({ ...data, slug });
  }
  revalidatePath("/admin/services");
  revalidatePath("/programs", "layout");
  redirect("/admin/services?saved=1");
}

/* ---------------- Blog ---------------- */

const postSchema = z.object({
  id: z.union([objectId, z.literal("")]),
  title: z.string().trim().min(3, "Add a title").max(160),
  slug: z.string().trim().max(90),
  excerpt: z.string().trim().max(300),
  content: z.string().max(100_000),
  coverImage: optionalUrl,
  coverAlt: z.string().trim().max(200),
  category: z.enum(POST_CATEGORIES),
  tags: z.string().max(300),
  status: z.enum(["draft", "published"]),
  publishedAt: z.string().optional(),
  featured: z.string().optional(),
  metaTitle: z.string().trim().max(70, "Keep under 70 characters"),
  metaDescription: z.string().trim().max(170, "Keep under 170 characters"),
  author: z.string().trim().max(80),
});

export async function savePost(_: FormState, form: FormData): Promise<FormState> {
  await admin();
  const parsed = postSchema.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { error: "Please check the highlighted fields.", fields: fieldErrors(parsed.error.issues) };
  const d = parsed.data;
  const slug = slugify(d.slug || d.title);
  if (!slug) return { error: "Add a title.", fields: { title: "Add a title" } };
  const [clash] = await db()
    .select({ id: posts.id })
    .from(posts)
    .where(and(eq(posts.slug, slug), d.id ? ne(posts.id, d.id) : undefined))
    .limit(1);
  if (clash) return { error: "Another post uses this URL.", fields: { slug: "Choose a different URL slug" } };

  const data = {
    title: d.title,
    slug,
    excerpt: d.excerpt || d.content.replace(/[#>*_`[\]()!-]/g, "").trim().slice(0, 200),
    content: d.content,
    coverImage: d.coverImage,
    coverAlt: d.coverAlt,
    category: d.category,
    tags: d.tags.split(",").map((t) => t.trim()).filter(Boolean).slice(0, 10),
    status: d.status,
    featured: d.featured === "on",
    publishedAt: d.status === "published" ? (d.publishedAt ? new Date(d.publishedAt) : new Date()) : d.publishedAt ? new Date(d.publishedAt) : null,
    metaTitle: d.metaTitle,
    metaDescription: d.metaDescription,
    author: d.author || "Harriet K, RN",
  };
  if (data.featured) await db().update(posts).set({ featured: false }).where(eq(posts.featured, true));
  const [post] = d.id
    ? await db().update(posts).set(data).where(eq(posts.id, d.id)).returning({ id: posts.id })
    : await db().insert(posts).values(data).returning({ id: posts.id });
  revalidatePath("/blog");
  revalidatePath(`/blog/${slug}`);
  revalidatePath("/");
  revalidatePath("/sitemap.xml");
  if (!d.id) redirect(`/admin/blog/${post.id}?saved=1`);
  return { ok: true, message: d.status === "published" ? "Saved and published." : "Draft saved." };
}

export async function deletePost(id: string) {
  await admin();
  if (!objectId.safeParse(id).success) return;
  const [p] = await db().delete(posts).where(eq(posts.id, id)).returning({ slug: posts.slug, coverImage: posts.coverImage });
  await deleteUploaded(p?.coverImage);
  revalidatePath("/blog");
  if (p) revalidatePath(`/blog/${p.slug}`);
  redirect("/admin/blog?deleted=1");
}

/* ---------------- TikTok videos ---------------- */

export async function addVideo(_: FormState, form: FormData): Promise<FormState> {
  await admin();
  const pasted = String(form.get("url") ?? "").trim();
  const url = await resolveTikTokUrl(pasted);
  const id = url ? tiktokId(url) : null;
  if (!url || !id) return { error: "That doesn't look like a TikTok video link. In TikTok open the video › Share › Copy link, then paste it here (short vt.tiktok.com links work too)." };
  const [dupe] = await db().select({ id: videos.id }).from(videos).where(eq(videos.videoId, id)).limit(1);
  if (dupe) return { error: "That video is already on the site." };
  const title = String(form.get("title") ?? "").trim().slice(0, 200) || (await tiktokTitle(url));
  const coverImage = String(form.get("coverImage") ?? "").trim();
  if (coverImage && !/^https:\/\//.test(coverImage)) return { error: "Cover image must be an https:// link." };
  const [{ last }] = await db().select({ last: max(videos.order) }).from(videos);
  try {
    await db().insert(videos).values({ url, videoId: id, title, coverImage, featured: form.get("featured") === "on", order: (last ?? 0) + 1 });
  } catch (e) {
    if (isDuplicateKey(e)) return { error: "That video is already on the site." };
    throw e;
  }
  revalidatePath("/videos");
  revalidatePath("/");
  return { ok: true, message: "Video added." };
}

export async function updateVideo(id: string, patch: { featured?: boolean; move?: "up" | "down"; title?: string }) {
  await admin();
  if (!objectId.safeParse(id).success) return;
  if (patch.move) {
    const all = await db().select({ id: videos.id }).from(videos).orderBy(asc(videos.order), desc(videos.createdAt));
    const i = all.findIndex((v) => v.id === id);
    const j = patch.move === "up" ? i - 1 : i + 1;
    if (i >= 0 && j >= 0 && j < all.length) {
      [all[i], all[j]] = [all[j], all[i]];
      await db().transaction(async (tx) => {
        for (const [k, v] of all.entries()) await tx.update(videos).set({ order: k }).where(eq(videos.id, v.id));
      });
    }
  } else {
    const set: Partial<typeof videos.$inferInsert> = {};
    if (patch.featured !== undefined) set.featured = patch.featured;
    if (patch.title !== undefined) set.title = patch.title.slice(0, 200);
    if (Object.keys(set).length) await db().update(videos).set(set).where(eq(videos.id, id));
  }
  revalidatePath("/videos");
  revalidatePath("/");
  revalidatePath("/admin/videos");
}

export async function deleteVideo(id: string) {
  await admin();
  if (!objectId.safeParse(id).success) return;
  const [v] = await db().delete(videos).where(eq(videos.id, id)).returning({ coverImage: videos.coverImage });
  await deleteUploaded(v?.coverImage);
  revalidatePath("/videos");
  revalidatePath("/");
  revalidatePath("/admin/videos");
}

/* ---------------- Resources ---------------- */

const resourceSchema = z.object({
  title: z.string().trim().min(2, "Add a title").max(160),
  category: z.enum(RESOURCE_CATEGORIES),
  description: z.string().trim().max(400),
  url: z.string().trim().url("Paste a full link starting with https://").startsWith("https://", "Use an https:// link"),
  kind: z.enum(["download", "link", "video"]),
  free: z.string().optional(),
});

export async function addResource(_: FormState, form: FormData): Promise<FormState> {
  await admin();
  const parsed = resourceSchema.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { error: "Please check the highlighted fields.", fields: fieldErrors(parsed.error.issues) };
  const [{ last }] = await db().select({ last: max(resources.order) }).from(resources).where(eq(resources.category, parsed.data.category));
  await db().insert(resources).values({ ...parsed.data, free: parsed.data.free === "on", order: (last ?? 0) + 1 });
  revalidatePath("/resources");
  revalidatePath("/admin/resources");
  return { ok: true, message: "Resource added." };
}

export async function deleteResource(id: string) {
  await admin();
  if (!objectId.safeParse(id).success) return;
  const [r] = await db().delete(resources).where(eq(resources.id, id)).returning({ url: resources.url });
  await deleteUploaded(r?.url);
  revalidatePath("/resources");
  revalidatePath("/admin/resources");
}

/* ---------------- Messages ---------------- */

export async function setMessageRead(id: string, read: boolean) {
  await admin();
  if (!objectId.safeParse(id).success) return;
  await db().update(messages).set({ read }).where(eq(messages.id, id));
  revalidatePath("/admin/messages");
  revalidatePath("/admin");
}

export async function deleteMessage(id: string) {
  await admin();
  if (!objectId.safeParse(id).success) return;
  await db().delete(messages).where(eq(messages.id, id));
  revalidatePath("/admin/messages");
}

/* ---------------- Starter content ---------------- */

/** Adds the starter services (example prices) and default hours. Existing services and saved hours are left alone. */
export async function addStarterServices() {
  await admin();
  await db()
    .insert(services)
    .values(
      starterData.services.map((s) => ({
        name: s.name,
        slug: s.slug,
        kind: s.kind as "consultation" | "course",
        academy: s.academy as (typeof ACADEMIES)[number],
        summary: s.summary,
        durationMin: s.durationMin,
        priceGHS: s.priceGHS,
        priceCAD: s.priceCAD,
        schedule: "schedule" in s ? s.schedule : "",
        seats: "seats" in s ? s.seats : 0,
        formats: ("formats" in s ? s.formats : ["individual", "group"]) as (typeof SESSION_TYPES)[number][],
        active: "active" in s ? s.active : true,
        order: s.order,
      })),
    )
    .onConflictDoNothing({ target: services.slug });
  const { timezone, weekly, slotStepMin, bufferMin, minNoticeHours, maxDaysAhead } = starterData.settings;
  await db().insert(settings).values({ key: "main", timezone, weekly, slotStepMin, bufferMin, minNoticeHours, maxDaysAhead }).onConflictDoNothing();
  revalidatePath("/admin/services");
  revalidatePath("/admin");
  revalidatePath("/programs", "layout");
  redirect("/admin/services?starter=1");
}
