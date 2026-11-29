// Session tokens. Edge-safe (Web Crypto + process.env only) — bundled into middleware.
//
// Roles: "host" (everything), "player" (/play), "screen" (the TV: /board only).
// Hosts sign in with Google; their token carries their email so removing them
// from the host list (Settings → Hosts) revokes it. Phones and the TV use codes.
//
// Cookie value:
//   player/screen: `<role>.<issuedAtSeconds>.<sig>`
//   host:          `host.<issuedAtSeconds>.<base64url email>.<sig>`
// sig = base64url HMAC-SHA256 over `<role>.<issuedAt>.<email or "">`, keyed by a
// random secret kept in D1 (AuthState.signingKey). Replacing it signs out everyone.

export const AUTH_COOKIE = "wtq_auth";
export const AUTH_MAX_AGE = 60 * 60 * 24 * 90; // 90 days

export type Role = "host" | "player" | "screen";
const ROLES: readonly Role[] = ["host", "player", "screen"];

/** A row of the host list (Settings → Hosts). */
export type HostEntry = { email: string; addedAt: number; addedBy: string };

/** A verified cookie. `email` is set for hosts only. */
export type Session = { role: Role; email: string | null };

function readSecret(name: string): string | null {
  const value = typeof process !== "undefined" ? process.env[name] : undefined;
  return value && value.trim().length > 0 ? value.trim() : null;
}

export function getPlayerPassword(): string | null {
  return readSecret("PLAYER_PASSWORD");
}

/** Super admins: the ADMIN_EMAIL secret (comma-separated for more than one). */
export function getAdminEmails(): string[] {
  const raw = readSecret("ADMIN_EMAIL");
  if (!raw) return [];
  return raw
    .split(",")
    .map((e) => normalizeEmail(e))
    .filter((e) => e.length > 0);
}

export function isAdminEmail(email: string | null): boolean {
  return !!email && getAdminEmails().includes(normalizeEmail(email));
}

export function getGoogleConfig(): { clientId: string; clientSecret: string } | null {
  const clientId = readSecret("GOOGLE_CLIENT_ID");
  const clientSecret = readSecret("GOOGLE_CLIENT_SECRET");
  return clientId && clientSecret ? { clientId, clientSecret } : null;
}

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

const encoder = new TextEncoder();

export function base64url(bytes: ArrayBuffer | Uint8Array): string {
  let bin = "";
  for (const b of bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function base64urlEncodeText(text: string): string {
  return base64url(encoder.encode(text));
}

/** Decodes base64url text; null if it isn't valid base64url/UTF-8. */
export function base64urlDecodeText(value: string): string | null {
  if (!/^[A-Za-z0-9_-]*$/.test(value)) return null;
  try {
    const bin = atob(value.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (value.length % 4)) % 4));
    return new TextDecoder("utf-8", { fatal: true }).decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
  } catch {
    return null;
  }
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

/** base64url HMAC-SHA256 of `message` under the D1 signing key. */
export async function hmac(signingKey: string, message: string): Promise<string> {
  return base64url(await crypto.subtle.sign("HMAC", await hmacKey(signingKey), encoder.encode(message)));
}

export async function issueToken(signingKey: string, role: Role, email: string | null = null, now = Date.now()): Promise<string> {
  const issuedAt = Math.floor(now / 1000);
  if (role === "host") {
    if (!email) throw new Error("Host sessions need an email");
    const subject = normalizeEmail(email);
    return `host.${issuedAt}.${base64urlEncodeText(subject)}.${await hmac(signingKey, `host.${issuedAt}.${subject}`)}`;
  }
  return `${role}.${issuedAt}.${await hmac(signingKey, `${role}.${issuedAt}.`)}`;
}

/**
 * Which player this browser is: `pl.<runId>.<playerId>.<deviceNonce>.<sig>`, set
 * by joinRun. The role cookie only says "a player"; this says WHICH one, so a
 * phone can't read or write as someone else by changing a playerId. The nonce is
 * the player's current device (Player.deviceNonce): rejoining by name on another
 * phone replaces it, which signs the previous phone out. Separate from the role
 * cookie because a host can play too. Signed with the same key, so "Sign out all
 * devices" voids it; the `pl.` prefix keeps it from ever verifying as a role.
 */
export const PLAYER_COOKIE = "wtq_player";

/** A fresh device nonce (32 hex chars). */
export function newDeviceNonce(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, "0")).join("");
}

export async function issuePlayerToken(signingKey: string, runId: number, playerId: number, nonce: string): Promise<string> {
  return `pl.${runId}.${playerId}.${nonce}.${await hmac(signingKey, `pl.${runId}.${playerId}.${nonce}`)}`;
}

export async function verifyPlayerToken(
  signingKey: string,
  token: string | undefined
): Promise<{ runId: number; playerId: number; nonce: string } | null> {
  if (!token) return null;
  const parts = token.split(".");
  if (parts.length !== 5 || parts[0] !== "pl") return null;
  const [, rawRun, rawPlayer, nonce, sig] = parts;
  if (!/^\d{1,15}$/.test(rawRun) || !/^\d{1,15}$/.test(rawPlayer) || !/^[0-9a-f]{32}$/.test(nonce)) return null;
  const runId = Number(rawRun);
  const playerId = Number(rawPlayer);
  if (runId <= 0 || playerId <= 0) return null;
  const expected = await hmac(signingKey, `pl.${runId}.${playerId}.${nonce}`);
  return safeEqual(sig, expected) ? { runId, playerId, nonce } : null;
}

/** Constant-time string comparison (lengths are not secret here). */
export function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/**
 * Verifies a cookie's signature and age. Does NOT check that a host is still on
 * the host list — `resolveSession` in auth-store.ts does that.
 */
export async function verifyToken(signingKey: string, token: string | undefined, now = Date.now()): Promise<Session | null> {
  if (!token) return null;
  const parts = token.split(".");
  const role = parts[0] as Role;
  if (!ROLES.includes(role)) return null;
  if (parts.length !== (role === "host" ? 4 : 3)) return null;
  const issuedAt = Number(parts[1]);
  if (!Number.isInteger(issuedAt)) return null;
  const ageSeconds = now / 1000 - issuedAt;
  if (ageSeconds < -300 || ageSeconds > AUTH_MAX_AGE) return null;
  let email: string | null = null;
  if (role === "host") {
    email = base64urlDecodeText(parts[2]);
    if (!email) return null;
  }
  const sig = parts[parts.length - 1];
  const expected = await hmac(signingKey, `${role}.${issuedAt}.${email ?? ""}`);
  return safeEqual(sig, expected) ? { role, email } : null;
}

/** Normalizes a typed code: uppercase, no spaces/dashes. */
export function normalizeCode(input: string): string {
  return input.toUpperCase().replace(/[\s-]/g, "");
}
