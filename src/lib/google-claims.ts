/** Checks the ID token Google returns (pure, so it can be unit tested). */

export type GoogleProfile = { sub: string; email: string; name: string };

const ISSUERS = ["https://accounts.google.com", "accounts.google.com"];

/**
 * The token comes straight from Google's token endpoint over HTTPS, so its signature doesn't need re-checking
 * (OpenID Connect Core 3.1.3.7), but who it's for, when it expires, the nonce and the email must be.
 * Returns null unless Google says the email address is verified.
 */
export function checkGoogleClaims(c: Record<string, unknown>, o: { clientId: string; nonce: string; nowSec?: number }): GoogleProfile | null {
  const now = o.nowSec ?? Math.floor(Date.now() / 1000);
  const aud = Array.isArray(c.aud) ? c.aud : [c.aud];
  if (!ISSUERS.includes(String(c.iss))) return null;
  if (!aud.includes(o.clientId)) return null;
  if (typeof c.exp !== "number" || c.exp < now - 60) return null;
  if (c.nonce !== o.nonce) return null;
  if (typeof c.sub !== "string" || !c.sub) return null;
  if (typeof c.email !== "string" || !c.email.includes("@")) return null;
  if (c.email_verified !== true && c.email_verified !== "true") return null;
  const email = c.email.trim().toLowerCase();
  const name = (typeof c.name === "string" && c.name.trim()) || email.split("@")[0];
  return { sub: c.sub, email, name: name.slice(0, 100) };
}
