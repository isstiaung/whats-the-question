// Session tokens. Edge-safe (Web Crypto + process.env only) — bundled into middleware.
//
// Roles: "host" (everything), "player" (/play), "screen" (the TV: /board only).
// Cookie value: `<role>.<issuedAtSeconds>.<base64url HMAC-SHA256>`.
// The HMAC key is a random secret kept in D1 (AuthState.signingKey), so a leaked
// cookie reveals nothing about any password and can't be brute-forced offline.
// Host tokens also sign over HOST_PASSWORD, so changing it signs out host devices;
// replacing the signing key signs out everyone.

export const AUTH_COOKIE = "wtq_auth";
export const AUTH_MAX_AGE = 60 * 60 * 24 * 90; // 90 days

export type Role = "host" | "player" | "screen";
const ROLES: readonly Role[] = ["host", "player", "screen"];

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

const encoder = new TextEncoder();

function base64url(bytes: ArrayBuffer): string {
  let bin = "";
  for (const b of new Uint8Array(bytes)) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

const keyCache = new Map<string, Promise<CryptoKey>>();
function hmacKey(signingKey: string): Promise<CryptoKey> {
  let key = keyCache.get(signingKey);
  if (!key) {
    key = crypto.subtle.importKey("raw", encoder.encode(signingKey), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
    keyCache.set(signingKey, key);
  }
  return key;
}

async function signature(signingKey: string, role: Role, issuedAt: number): Promise<string> {
  // Host tokens bind to the current HOST_PASSWORD (it never leaves the server:
  // without the signing key this reveals nothing).
  const binding = role === "host" ? (getHostPassword() ?? "") : "";
  const mac = await crypto.subtle.sign("HMAC", await hmacKey(signingKey), encoder.encode(`${role}.${issuedAt}|${binding}`));
  return base64url(mac);
}

export async function issueToken(signingKey: string, role: Role, now = Date.now()): Promise<string> {
  const issuedAt = Math.floor(now / 1000);
  return `${role}.${issuedAt}.${await signature(signingKey, role, issuedAt)}`;
}

/** Constant-time string comparison (lengths are not secret here). */
export function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** Verifies a cookie value; returns its role, or null if missing/forged/expired. */
export async function verifyToken(signingKey: string, token: string | undefined, now = Date.now()): Promise<Role | null> {
  if (!token) return null;
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const [role, issuedRaw, sig] = parts;
  if (!ROLES.includes(role as Role)) return null;
  const issuedAt = Number(issuedRaw);
  if (!Number.isInteger(issuedAt)) return null;
  const ageSeconds = now / 1000 - issuedAt;
  if (ageSeconds < -300 || ageSeconds > AUTH_MAX_AGE) return null;
  if (role === "host" && !getHostPassword()) return null;
  return safeEqual(sig, await signature(signingKey, role as Role, issuedAt)) ? (role as Role) : null;
}

/** Normalizes a typed code: uppercase, no spaces/dashes. */
export function normalizeCode(input: string): string {
  return input.toUpperCase().replace(/[\s-]/g, "");
}
