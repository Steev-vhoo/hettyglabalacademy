import { test } from "node:test";
import assert from "node:assert/strict";
import { adminPasswordMatches, adminPasswordState, isAdminLoginEmail } from "../src/lib/admin-login.ts";

const env = { ADMIN_EMAIL: " Info@HettyGlobalAcademy.com ", ADMIN_PASSWORD: "a-long-designated-pass" };

test("admin email matches regardless of case and spaces; empty ADMIN_EMAIL matches nobody", () => {
  assert.equal(isAdminLoginEmail("info@hettyglobalacademy.com", env), true);
  assert.equal(isAdminLoginEmail("student@example.com", env), false);
  assert.equal(isAdminLoginEmail("", {}), false);
});

test("only the exact designated password opens the dashboard, and only if it is long enough", () => {
  assert.equal(adminPasswordMatches("a-long-designated-pass", env), true);
  assert.equal(adminPasswordMatches("a-long-designated-pas", env), false);
  assert.equal(adminPasswordMatches("", env), false);
  // A stray space or line break pasted into Vercel, or typed, doesn't matter.
  assert.equal(adminPasswordMatches(" a-long-designated-pass ", { ADMIN_PASSWORD: "a-long-designated-pass\n" }), true);
  assert.equal(adminPasswordState({ ADMIN_PASSWORD: "short" }), "short");
  assert.equal(adminPasswordMatches("short", { ADMIN_PASSWORD: "short" }), false);
  assert.equal(adminPasswordState({}), "missing");
});
