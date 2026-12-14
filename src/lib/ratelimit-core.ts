/** Pure parts of the rate limiter (no Next.js imports), so they can be unit tested. */

type HeaderBag = { get(name: string): string | null };

/**
 * The client's IP as seen by the hosting platform. The first X-Forwarded-For entry is whatever the client sent,
 * so it is never used: on Vercel the platform's own header is used, and elsewhere the last entry, which is the
 * one added by the host's proxy (Render, Railway, nginx…).
 */
export function clientIp(h: HeaderBag) {
  const vercel = h.get("x-vercel-forwarded-for")?.split(",")[0]?.trim();
  if (vercel) return vercel;
  const chain = (h.get("x-forwarded-for") ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  return chain.at(-1) || "local";
}

/**
 * Sliding-window counter per key. Memory is capped: when full, expired keys are pruned first, then the keys
 * with the fewest recent hits, so flooding it with new keys can't wipe the counter of a key being hammered.
 */
export class SlidingWindowLimiter {
  private hits = new Map<string, { times: number[]; windowMs: number }>();
  private maxKeys: number;

  constructor(maxKeys = 5000) {
    this.maxKeys = maxKeys;
  }

  hit(key: string, max: number, windowMs: number, now = Date.now()) {
    const entry = this.hits.get(key);
    const times = (entry?.times ?? []).filter((t) => now - t < windowMs);
    times.push(now);
    this.hits.set(key, { times, windowMs });
    if (this.hits.size > this.maxKeys) this.evict(now);
    return times.length > max;
  }

  get size() {
    return this.hits.size;
  }

  private evict(now: number) {
    for (const [k, v] of this.hits) if (now - (v.times.at(-1) ?? 0) >= v.windowMs) this.hits.delete(k);
    if (this.hits.size <= this.maxKeys) return;
    // Trim to 90% so this sort doesn't run on every request while full.
    const keep = Math.floor(this.maxKeys * 0.9);
    const byHits = [...this.hits].sort((a, b) => a[1].times.length - b[1].times.length);
    for (const [k] of byHits.slice(0, this.hits.size - keep)) this.hits.delete(k);
  }
}
