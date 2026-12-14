import { test } from "node:test";
import assert from "node:assert/strict";
import { checkGoogleClaims } from "../src/lib/google-claims.ts";

const now = 1_800_000_000;
const good = { iss: "https://accounts.google.com", aud: "client-1", exp: now + 300, nonce: "n1", sub: "1234", email: "Ama@Gmail.com", email_verified: true, name: "Ama Mensah" };
const opts = { clientId: "client-1", nonce: "n1", nowSec: now };

test("Google ID token: accepted and normalised", () => {
  assert.deepEqual(checkGoogleClaims(good, opts), { sub: "1234", email: "ama@gmail.com", name: "Ama Mensah" });
  assert.equal(checkGoogleClaims({ ...good, name: undefined }, opts)?.name, "ama");
});

test("Google ID token: rejected when anything is off", () => {
  for (const bad of [
    { iss: "https://evil.example" },
    { aud: "someone-else" },
    { exp: now - 3600 },
    { nonce: "other" },
    { email_verified: false },
    { email: undefined },
    { sub: "" },
  ]) {
    assert.equal(checkGoogleClaims({ ...good, ...bad }, opts), null, JSON.stringify(bad));
  }
});
