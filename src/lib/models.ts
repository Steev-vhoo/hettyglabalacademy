/**
 * Database tables (Neon Postgres, via Drizzle ORM). Field names match what the pages use; columns are snake_case.
 * After changing this file run `npm run db:generate` to write a migration into /drizzle; migrations are applied
 * automatically on each Vercel deploy (`npm run db:migrate`).
 */
import { sql } from "drizzle-orm";
import { boolean, index, integer, jsonb, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import type { Academy, BookingStatus, Platform, SessionType } from "./constants";
import { RESOURCE_CATEGORIES } from "./constants";
export { ACADEMIES, BOOKING_STATUSES, POST_CATEGORIES, RESOURCE_CATEGORIES, type Academy, type BookingStatus } from "./constants";

const id = () => uuid("id").primaryKey().defaultRandom();
const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();
const updatedAt = () =>
  timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date());

/* ---------- Users (students + admins) ---------- */
export const users = pgTable("users", {
  id: id(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(), // always stored lower-case
  phone: text("phone"),
  country: text("country"),
  stage: text("stage"),
  interests: text("interests").array().notNull().default(sql`'{}'::text[]`),
  // Empty for accounts created with "Continue with Google".
  passwordHash: text("password_hash"),
  // Google account id ("sub"), set when the person signs in with Google.
  googleId: text("google_id").unique(),
  role: text("role").$type<"student" | "admin">().notNull().default("student"),
  // Set once the student confirms their email (link in the welcome email, or by signing in with Google).
  // Until then, guest bookings made with this email are not shown in (or cancellable from) the account.
  emailVerified: boolean("email_verified").notNull().default(false),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});
export type UserDoc = typeof users.$inferSelect;

/* ---------- Services: bookable consultations + courses ---------- */
export const services = pgTable(
  "services",
  {
    id: id(),
    name: text("name").notNull(),
    slug: text("slug").notNull().unique(),
    kind: text("kind").$type<"consultation" | "course">().notNull(),
    academy: text("academy").$type<Academy>().notNull().default("general"),
    summary: text("summary").notNull().default(""),
    durationMin: integer("duration_min").notNull().default(60), // consultations
    // Prices in minor units (pesewas / cents). null = not offered in that currency.
    priceGHS: integer("price_ghs"),
    priceCAD: integer("price_cad"),
    // Courses
    startDate: timestamp("start_date", { withTimezone: true }),
    schedule: text("schedule").notNull().default(""),
    seats: integer("seats").notNull().default(0), // 0 = unlimited
    formats: text("formats").array().$type<SessionType[]>().notNull().default(sql`'{individual,group}'::text[]`),
    active: boolean("active").notNull().default(true),
    order: integer("sort_order").notNull().default(0),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("services_active_idx").on(t.active)],
);
export type ServiceDoc = typeof services.$inferSelect;

/* ---------- Availability / booking settings (one row, key "main") ---------- */
export const settings = pgTable("settings", {
  key: text("key").primaryKey().default("main"),
  timezone: text("timezone").notNull().default("Africa/Accra"),
  // Weekly opening hours in the admin's timezone, minutes from midnight. Several ranges per day allowed.
  weekly: jsonb("weekly").$type<{ day: number; start: number; end: number }[]>().notNull().default([]),
  blockedDates: text("blocked_dates").array().notNull().default(sql`'{}'::text[]`), // YYYY-MM-DD in admin timezone
  slotStepMin: integer("slot_step_min").notNull().default(30),
  bufferMin: integer("buffer_min").notNull().default(15),
  minNoticeHours: integer("min_notice_hours").notNull().default(12),
  maxDaysAhead: integer("max_days_ahead").notNull().default(45),
});
export type SettingsDoc = typeof settings.$inferSelect;

/* ---------- Bookings ---------- */
export const bookings = pgTable(
  "bookings",
  {
    id: id(),
    serviceId: uuid("service_id").notNull().references(() => services.id),
    serviceName: text("service_name").notNull(),
    kind: text("kind").$type<"consultation" | "course">().notNull(),
    userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
    name: text("name").notNull(),
    email: text("email").notNull(), // lower-case
    phone: text("phone"),
    country: text("country"),
    stage: text("stage"),
    notes: text("notes"),
    timezone: text("timezone"), // client's timezone, for display in emails
    sessionType: text("session_type").$type<SessionType>().notNull().default("individual"),
    platform: text("platform").$type<Platform>().notNull().default("zoom"),
    startsAt: timestamp("starts_at", { withTimezone: true }),
    endsAt: timestamp("ends_at", { withTimezone: true }),
    // Set only while the booking holds a time slot; unique so two bookings can never hold the same start time.
    // Overlapping times are prevented in lib/booking.ts (bookings are written under a lock).
    slotKey: text("slot_key").unique(),
    holdExpiresAt: timestamp("hold_expires_at", { withTimezone: true }),
    status: text("status").$type<BookingStatus>().notNull().default("pending"),
    // Who cancelled it: "system" (abandoned checkout / expired hold) may be revived by a late payment; "student" and "admin" may not.
    cancelledBy: text("cancelled_by").$type<"system" | "student" | "admin">(),
    paymentProvider: text("payment_provider").$type<"none" | "paystack" | "stripe">().notNull().default("none"),
    paymentAmount: integer("payment_amount").notNull().default(0), // minor units
    paymentCurrency: text("payment_currency").notNull().default(""),
    paymentReference: text("payment_reference").notNull().unique(),
    paymentStatus: text("payment_status").$type<"free" | "unpaid" | "paid" | "refunded">().notNull().default("free"),
    paidAt: timestamp("paid_at", { withTimezone: true }),
    meetingLink: text("meeting_link"),
    adminNotes: text("admin_notes"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("bookings_user_idx").on(t.userId),
    index("bookings_email_idx").on(t.email),
    index("bookings_status_idx").on(t.status),
    index("bookings_starts_at_idx").on(t.startsAt),
    index("bookings_service_idx").on(t.serviceId),
  ],
);
export type BookingDoc = typeof bookings.$inferSelect;

/* ---------- Blog ---------- */
export const posts = pgTable(
  "posts",
  {
    id: id(),
    title: text("title").notNull(),
    slug: text("slug").notNull().unique(),
    excerpt: text("excerpt").notNull().default(""),
    content: text("content").notNull().default(""), // Markdown
    coverImage: text("cover_image").notNull().default(""),
    coverAlt: text("cover_alt").notNull().default(""),
    category: text("category").notNull().default("Academy News"),
    tags: text("tags").array().notNull().default(sql`'{}'::text[]`),
    status: text("status").$type<"draft" | "published">().notNull().default("draft"),
    featured: boolean("featured").notNull().default(false),
    publishedAt: timestamp("published_at", { withTimezone: true }),
    metaTitle: text("meta_title").notNull().default(""),
    metaDescription: text("meta_description").notNull().default(""),
    author: text("author").notNull().default("Harriet K, RN"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("posts_status_published_idx").on(t.status, t.publishedAt)],
);
export type PostDoc = typeof posts.$inferSelect;

/* ---------- TikTok videos ---------- */
export const videos = pgTable("videos", {
  id: id(),
  url: text("url").notNull(),
  videoId: text("video_id").notNull().unique(),
  title: text("title").notNull().default(""),
  coverImage: text("cover_image").notNull().default(""),
  featured: boolean("featured").notNull().default(true),
  order: integer("sort_order").notNull().default(0),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});
export type VideoDoc = typeof videos.$inferSelect;

/* ---------- Academy resources (study materials, guides, links) ---------- */
export const resources = pgTable("resources", {
  id: id(),
  title: text("title").notNull(),
  category: text("category").$type<(typeof RESOURCE_CATEGORIES)[number]>().notNull(),
  description: text("description").notNull().default(""),
  url: text("url").notNull(), // an uploaded file (Vercel Blob), a Google Drive / Dropbox link, or any web page
  kind: text("kind").$type<"download" | "link" | "video">().notNull().default("download"),
  free: boolean("free").notNull().default(true),
  order: integer("sort_order").notNull().default(0),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});
export type ResourceDoc = typeof resources.$inferSelect;

/* ---------- Contact messages + newsletter ---------- */
export const messages = pgTable(
  "messages",
  {
    id: id(),
    name: text("name").notNull(),
    email: text("email").notNull(),
    phone: text("phone"),
    topic: text("topic"),
    message: text("message").notNull(),
    read: boolean("read").notNull().default(false),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("messages_read_idx").on(t.read)],
);
export type MessageDoc = typeof messages.$inferSelect;

export const subscribers = pgTable("subscribers", {
  id: id(),
  email: text("email").notNull().unique(),
  createdAt: createdAt(),
});

