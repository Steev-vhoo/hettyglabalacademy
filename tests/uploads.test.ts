import { test } from "node:test";
import assert from "node:assert/strict";
import { isBlobUrl, isUploadKind, uploadPathname, UPLOAD_RULES } from "../src/lib/upload-rules.ts";

test("upload paths are tidy and stay in their folder", () => {
  assert.equal(uploadPathname("image", "My Photo (1).JPG"), "images/my-photo-1.jpg");
  assert.equal(uploadPathname("document", "NCLEX Guide – 2026.pdf"), "resources/nclex-guide-2026.pdf");
  assert.equal(uploadPathname("document", "../../etc/passwd"), "resources/passwd");
  assert.equal(uploadPathname("image", "C:\\Users\\ama\\cover.webp"), "images/cover.webp");
  assert.ok(uploadPathname("image", "../../x.png").startsWith("images/"));
  assert.ok(!uploadPathname("image", "../../x.png").includes(".."));
});

test("only known upload kinds, with sensible limits", () => {
  assert.equal(isUploadKind("image"), true);
  assert.equal(isUploadKind("script"), false);
  assert.ok(!UPLOAD_RULES.image.types.some((t) => t.includes("svg")), "SVG (can carry scripts) is not allowed");
  assert.ok(UPLOAD_RULES.document.types.includes("application/pdf"));
});

test("only our own Blob files are recognised for deletion", () => {
  assert.equal(isBlobUrl("https://abc123.public.blob.vercel-storage.com/images/x-AbC.jpg"), true);
  assert.equal(isBlobUrl("https://drive.google.com/file/d/123"), false);
  assert.equal(isBlobUrl("https://public.blob.vercel-storage.com.evil.com/x"), false);
  assert.equal(isBlobUrl("not a url"), false);
});
