import "server-only";
import { headers } from "next/headers";
import { clientIp, SlidingWindowLimiter } from "./ratelimit-core";

/**
 * Small in-memory limiter for sign-in, registration and form spam.
 * Per server instance only — enough for a small site; move to Redis/Upstash if traffic grows.
 */
const limiter = new SlidingWindowLimiter();

/**
 * True when this request is over the limit for `bucket`. Keyed by the client's IP, or by `id`
 * (e.g. the email being signed in to) when given.
 */
export async function rateLimited(bucket: string, max: number, windowMs: number, id?: string) {
  const who = id ?? clientIp(await headers());
  return limiter.hit(`${bucket}:${who}`, max, windowMs);
}
