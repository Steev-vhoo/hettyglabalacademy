/**
 * Where to send someone after signing in: only a path on this site, else "".
 * "//evil.com" and "/\evil.com" (browsers treat a backslash like a slash) are refused, as are control characters.
 */
export function safeNext(n: unknown) {
  const s = String(n ?? "");
  if (!s.startsWith("/") || s.startsWith("//") || /[\\\u0000-\u001f\u007f]/.test(s)) return "";
  try {
    const base = "https://site.invalid";
    const u = new URL(s, base);
    return u.origin === base ? `${u.pathname}${u.search}${u.hash}` : "";
  } catch {
    return "";
  }
}
