import { setupStatus } from "@/lib/setup";

export const dynamic = "force-dynamic";

/**
 * Quick public check of what the live site is set up with: open https://yourdomain.com/api/health.
 * Shows only yes/no and counts — never a key or secret.
 */
export async function GET() {
  const checks = await setupStatus();
  const required = checks.filter((c) => c.required);
  return Response.json(
    {
      ready: required.every((c) => c.ok),
      bookingWorks: checks.find((c) => c.key === "database")!.ok && checks.find((c) => c.key === "services")!.ok,
      checks: Object.fromEntries(checks.map((c) => [c.key, { ok: c.ok, detail: c.key === "siteUrl" ? (c.ok ? "https" : "not https") : c.detail }])),
      version: process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 7) ?? null,
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
