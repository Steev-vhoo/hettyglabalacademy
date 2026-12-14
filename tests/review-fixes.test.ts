import { test } from "node:test";
import assert from "node:assert/strict";
import { isFree, priceFor } from "../src/lib/pricing.ts";
import { safeNext } from "../src/lib/safe-next.ts";
import { clientIp, SlidingWindowLimiter } from "../src/lib/ratelimit-core.ts";

test("pricing: a 0 in one currency doesn't make the service free in the other", () => {
  assert.equal(isFree({ priceGHS: 0, priceCAD: 6000 }), false);
  assert.equal(priceFor({ priceGHS: 0, priceCAD: 6000 }, "paystack"), null);
  assert.equal(priceFor({ priceGHS: 0, priceCAD: 6000 }, "stripe"), 6000);
  assert.equal(isFree({ priceGHS: null, priceCAD: null }), true);
  assert.equal(isFree({ priceGHS: 0, priceCAD: 0 }), true);
  assert.equal(isFree({ priceGHS: 30000, priceCAD: null }), false);
  assert.equal(priceFor({ priceGHS: 30000, priceCAD: null }, "stripe"), null);
});

test("safeNext: same-site paths only", () => {
  assert.equal(safeNext("/account"), "/account");
  assert.equal(safeNext("/book?service=x#top"), "/book?service=x#top");
  for (const bad of ["//evil.com", "/\\evil.com", "/\\/evil.com", "https://evil.com", "/\t/evil.com", "", null, "account"]) {
    assert.equal(safeNext(bad), "", String(bad));
  }
});

test("clientIp: ignores the client-supplied first X-Forwarded-For entry", () => {
  const h = (o: Record<string, string>) => ({ get: (k: string) => o[k] ?? null });
  assert.equal(clientIp(h({ "x-forwarded-for": "1.2.3.4, 203.0.113.9" })), "203.0.113.9");
  assert.equal(clientIp(h({ "x-vercel-forwarded-for": "198.51.100.7", "x-forwarded-for": "1.2.3.4" })), "198.51.100.7");
  assert.equal(clientIp(h({})), "local");
});

test("rate limiter: flooding new keys doesn't reset an active key", () => {
  const l = new SlidingWindowLimiter(100);
  const t = 1_000_000;
  for (let i = 0; i < 10; i++) l.hit("login:attacker", 10, 60_000, t + i);
  for (let i = 0; i < 500; i++) l.hit(`login:spoof-${i}`, 10, 60_000, t + 20);
  assert.ok(l.size <= 100);
  assert.equal(l.hit("login:attacker", 10, 60_000, t + 30), true);
  // Expired entries stop counting.
  assert.equal(l.hit("login:attacker", 10, 60_000, t + 120_000), false);
});
