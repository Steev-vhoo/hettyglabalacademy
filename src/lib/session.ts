import { SignJWT, jwtVerify } from "jose";

export const SESSION_COOKIE = "hga_session";
export const SESSION_MAX_AGE = 60 * 60 * 24 * 7; // 7 days

export type Session = { sub: string; role: "student" | "admin"; name: string; email: string };

function key() {
  const secret = process.env.AUTH_SECRET;
  if (!secret || secret.length < 32) throw new Error("AUTH_SECRET must be set to a random string of at least 32 characters.");
  return new TextEncoder().encode(secret);
}

export async function signSession(s: Session) {
  return new SignJWT({ role: s.role, name: s.name, email: s.email })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(s.sub)
    .setIssuedAt()
    .setExpirationTime(`${SESSION_MAX_AGE}s`)
    .sign(key());
}

/** Edge-safe: used by middleware and server code. */
export async function verifySession(token: string | undefined): Promise<Session | null> {
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, key(), { algorithms: ["HS256"] });
    if (!payload.sub) return null;
    return {
      sub: payload.sub,
      role: payload.role === "admin" ? "admin" : "student",
      name: String(payload.name ?? ""),
      email: String(payload.email ?? ""),
    };
  } catch {
    return null;
  }
}

/* ---------- Email verification links ---------- */

const VERIFY_PURPOSE = "verify-email";

/** A signed, expiring link token proving the holder received mail at `email`. */
export async function signEmailToken(sub: string, email: string) {
  return new SignJWT({ purpose: VERIFY_PURPOSE, email })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(sub)
    .setIssuedAt()
    .setExpirationTime("2d")
    .sign(key());
}

export async function verifyEmailToken(token: string): Promise<{ sub: string; email: string } | null> {
  try {
    const { payload } = await jwtVerify(token, key(), { algorithms: ["HS256"] });
    if (payload.purpose !== VERIFY_PURPOSE || !payload.sub || typeof payload.email !== "string") return null;
    return { sub: payload.sub, email: payload.email };
  } catch {
    return null;
  }
}

/* ---------- Google sign-in: short-lived state kept in a cookie between leaving for Google and coming back ---------- */

export const GOOGLE_STATE_COOKIE = "hga_google";
export type GoogleFlow = { state: string; verifier: string; nonce: string; next: string };

export async function signGoogleFlow(f: GoogleFlow) {
  return new SignJWT({ purpose: "google-flow", ...f }).setProtectedHeader({ alg: "HS256" }).setIssuedAt().setExpirationTime("10m").sign(key());
}

export async function verifyGoogleFlow(token: string | undefined): Promise<GoogleFlow | null> {
  if (!token) return null;
  try {
    const { payload: p } = await jwtVerify(token, key(), { algorithms: ["HS256"] });
    if (p.purpose !== "google-flow" || typeof p.state !== "string" || typeof p.verifier !== "string" || typeof p.nonce !== "string") return null;
    return { state: p.state, verifier: p.verifier, nonce: p.nonce, next: typeof p.next === "string" ? p.next : "" };
  } catch {
    return null;
  }
}
