import mongoose from "mongoose";

type Cache = { conn: typeof mongoose | null; promise: Promise<typeof mongoose> | null };
const g = globalThis as unknown as { _mongoose?: Cache };
const cache: Cache = g._mongoose ?? (g._mongoose = { conn: null, promise: null });

/** Shared connection, reused across hot reloads and serverless invocations. */
export async function db() {
  if (cache.conn) return cache.conn;
  const uri = process.env.MONGODB_URI;
  if (!uri) throw new Error("MONGODB_URI is not set. Copy .env.example to .env.local and add your connection string.");
  cache.promise ??= mongoose.connect(uri, { bufferCommands: false, serverSelectionTimeoutMS: 8000 });
  try {
    cache.conn = await cache.promise;
  } catch (e) {
    cache.promise = null;
    throw e;
  }
  return cache.conn;
}

/** True when a database is configured — lets public pages render without one during setup/builds. */
export const hasDb = () => Boolean(process.env.MONGODB_URI);

/** MongoDB duplicate-key error (a unique index such as Booking.slotKey rejected the write). */
export const isDuplicateKey = (e: unknown) => (e as { code?: number } | null)?.code === 11000;
