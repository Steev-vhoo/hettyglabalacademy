import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { decodeJwt } from "jose";
import { checkGoogleClaims, type GoogleProfile } from "./google-claims";
import { site } from "./site";

/**
 * "Continue with Google": OpenID Connect authorization-code flow with PKCE, over Google's REST endpoints.
 * Switched on by setting GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET (see docs/DEPLOYMENT.md).
 */
export const googleEnabled = () => Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET);
export const googleRedirectUri = () => `${site.url}/api/auth/google/callback`;

const b64url = (b: Buffer) => b.toString("base64url");

export function newGoogleFlow(next: string) {
  const verifier = b64url(randomBytes(32));
  return { state: b64url(randomBytes(16)), nonce: b64url(randomBytes(16)), verifier, next };
}

export function googleAuthUrl(f: { state: string; nonce: string; verifier: string }) {
  const params = new URLSearchParams({
    client_id: process.env.GOOGLE_CLIENT_ID!,
    redirect_uri: googleRedirectUri(),
    response_type: "code",
    scope: "openid email profile",
    state: f.state,
    nonce: f.nonce,
    code_challenge: b64url(createHash("sha256").update(f.verifier).digest()),
    code_challenge_method: "S256",
    prompt: "select_account",
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${params}`;
}

/** Swaps the code Google sent back for the person's verified Google profile, or null. */
export async function googleProfile(code: string, f: { nonce: string; verifier: string }): Promise<GoogleProfile | null> {
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: process.env.GOOGLE_CLIENT_ID!,
      client_secret: process.env.GOOGLE_CLIENT_SECRET!,
      redirect_uri: googleRedirectUri(),
      grant_type: "authorization_code",
      code_verifier: f.verifier,
    }),
    cache: "no-store",
    signal: AbortSignal.timeout(10_000),
  });
  const json = (await res.json().catch(() => ({}))) as { id_token?: string; error?: string };
  if (!res.ok || !json.id_token) {
    console.error("[google] token exchange failed", res.status, json.error);
    return null;
  }
  return checkGoogleClaims(decodeJwt(json.id_token), { clientId: process.env.GOOGLE_CLIENT_ID!, nonce: f.nonce });
}
