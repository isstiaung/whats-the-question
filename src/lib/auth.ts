// Shared-password gate with two roles. HOST_PASSWORD unlocks everything;
// PLAYER_PASSWORD confines the device to /play. The cookie holds
// SHA-256("jeopardy-gate::" + password), so the raw password never sits on
// devices, the hash itself encodes the role, and rotating a secret invalidates
// that role's cookies at once.
//
// Secret sources: `wrangler secret put HOST_PASSWORD` / `PLAYER_PASSWORD` in
// production (nodejs_compat exposes them on process.env), `.env` for local dev.
// Edge-safe: Web Crypto + process.env only — this file is bundled into middleware.

export const AUTH_COOKIE = "jq_auth";
export const AUTH_MAX_AGE = 60 * 60 * 24 * 90; // 90 days

export type Role = "host" | "player";

function readSecret(name: string): string | null {
  const value = typeof process !== "undefined" ? process.env[name] : undefined;
  return value && value.trim().length > 0 ? value.trim() : null;
}

export function getHostPassword(): string | null {
  return readSecret("HOST_PASSWORD");
}

export function getPlayerPassword(): string | null {
  return readSecret("PLAYER_PASSWORD");
}

const tokenMemo = new Map<string, string>();

export async function computeAuthToken(password: string): Promise<string> {
  const memoized = tokenMemo.get(password);
  if (memoized) return memoized;
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`jeopardy-gate::${password}`));
  const token = [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
  tokenMemo.set(password, token);
  return token;
}

// Constant-time comparison of two 64-char hex digests.
function digestsMatch(a: string, b: string): boolean {
  let diff = 0;
  for (let i = 0; i < 64; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** Maps the auth cookie back to a role. Host wins if the two secrets are (mis)configured equal. */
export async function resolveRole(cookieValue: string | undefined): Promise<Role | null> {
  if (!cookieValue || cookieValue.length !== 64) return null;
  const host = getHostPassword();
  if (host && digestsMatch(cookieValue, await computeAuthToken(host))) return "host";
  const player = getPlayerPassword();
  if (player && digestsMatch(cookieValue, await computeAuthToken(player))) return "player";
  return null;
}
