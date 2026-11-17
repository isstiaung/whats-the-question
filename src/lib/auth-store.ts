// D1-backed auth state: the session signing key, the phone join code, one-time
// TV pairing codes, and failed-attempt rate limiting. Edge-safe (middleware
// imports resolveRole). Schema: migrations/0003_auth.sql.
import { getHostPassword, getPlayerPassword, normalizeCode, safeEqual, verifyToken, type Role } from "./auth";

// ---------------------------------------------------------------- signing key

/** Per-isolate cache so middleware doesn't hit D1 on every request. After a
 *  "sign out all devices", other isolates accept old cookies for at most this long. */
const KEY_TTL_MS = 5_000;
let cachedKey: { value: string; fetchedAt: number } | null = null;

function randomHex(bytes: number): string {
  const buf = crypto.getRandomValues(new Uint8Array(bytes));
  return [...buf].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export async function getSigningKey(db: D1Database, now = Date.now(), fresh = false): Promise<string> {
  if (!fresh && cachedKey && now - cachedKey.fetchedAt < KEY_TTL_MS) return cachedKey.value;
  let row = await db.prepare("SELECT signingKey FROM AuthState WHERE id = 1").first<{ signingKey: string | null }>();
  if (!row) throw new Error("AuthState row missing — run the D1 migrations (0003_auth.sql)");
  if (!row.signingKey) {
    // First use: create the key. Conditional so concurrent first requests agree on one.
    await db.prepare("UPDATE AuthState SET signingKey = ? WHERE id = 1 AND signingKey IS NULL").bind(randomHex(32)).run();
    row = await db.prepare("SELECT signingKey FROM AuthState WHERE id = 1").first<{ signingKey: string | null }>();
  }
  cachedKey = { value: row!.signingKey!, fetchedAt: now };
  return cachedKey.value;
}

/** Replaces the signing key: every existing session cookie stops working. */
export async function rotateSigningKey(db: D1Database): Promise<string> {
  const key = randomHex(32);
  await db.prepare("UPDATE AuthState SET signingKey = ? WHERE id = 1").bind(key).run();
  cachedKey = { value: key, fetchedAt: Date.now() };
  return key;
}

export async function resolveRole(db: D1Database, cookie: string | undefined): Promise<Role | null> {
  if (!cookie) return null;
  const cached = await getSigningKey(db);
  const role = await verifyToken(cached, cookie);
  if (role) return role;
  // The key may have just been replaced by another instance (sign-out-all issues
  // the host a cookie under the NEW key): re-read it once before rejecting.
  const current = await getSigningKey(db, Date.now(), true);
  return current === cached ? null : verifyToken(current, cookie);
}

// ---------------------------------------------------------------- codes

// No 0/O, 1/I/L: codes get read off a TV across the room.
const CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
export const CODE_LENGTH = 6;
export const PAIR_CODE_TTL_MS = 10 * 60 * 1000;

export function randomCode(): string {
  const buf = crypto.getRandomValues(new Uint8Array(CODE_LENGTH));
  return [...buf].map((b) => CODE_ALPHABET[b % CODE_ALPHABET.length]).join("");
}

export async function getJoinCode(db: D1Database): Promise<string | null> {
  const row = await db.prepare("SELECT joinCode FROM AuthState WHERE id = 1").first<{ joinCode: string | null }>();
  return row?.joinCode ?? null;
}

/** New phone join code (on every new game, or when the host asks). Joined phones stay signed in. */
export async function rotateJoinCode(db: D1Database): Promise<string> {
  const code = randomCode();
  await db.prepare("UPDATE AuthState SET joinCode = ? WHERE id = 1").bind(code).run();
  return code;
}

/** One-time TV pairing code, valid for PAIR_CODE_TTL_MS. Replaces any earlier one. */
export async function createPairCode(db: D1Database, now = Date.now()): Promise<{ code: string; expiresAt: number }> {
  const code = randomCode();
  const expiresAt = now + PAIR_CODE_TTL_MS;
  await db.prepare("UPDATE AuthState SET pairCode = ?, pairExpiresAt = ? WHERE id = 1").bind(code, expiresAt).run();
  return { code, expiresAt };
}

/** True when `typed` is the current phone join code (case/spacing-insensitive). */
export async function matchJoinCode(db: D1Database, typed: string): Promise<boolean> {
  const code = normalizeCode(typed);
  if (code.length !== CODE_LENGTH) return false;
  const joinCode = await getJoinCode(db);
  return !!joinCode && safeEqual(code, joinCode);
}

/** Atomically uses up a pairing code. True only for the first, unexpired use. */
async function consumePairCode(db: D1Database, code: string, now: number): Promise<boolean> {
  const res = await db
    .prepare("UPDATE AuthState SET pairCode = NULL, pairExpiresAt = NULL WHERE id = 1 AND pairCode = ? AND pairExpiresAt > ?")
    .bind(code, now)
    .run();
  return res.meta.changes === 1;
}

// ---------------------------------------------------------------- unlock

/**
 * What a typed secret unlocks: host password → host, player password or the
 * current join code → player, a live pairing code → screen (consumed).
 */
export async function authenticate(db: D1Database, secret: string, now = Date.now()): Promise<Role | null> {
  const typed = secret.trim();
  if (!typed) return null;
  const host = getHostPassword();
  if (host && safeEqual(typed, host)) return "host";
  const player = getPlayerPassword();
  if (player && safeEqual(typed, player)) return "player";
  if (await matchJoinCode(db, typed)) return "player";
  const code = normalizeCode(typed);
  if (code.length === CODE_LENGTH && (await consumePairCode(db, code, now))) return "screen";
  return null;
}

// ---------------------------------------------------------------- rate limiting

export const RATE_WINDOW_MS = 10 * 60 * 1000;
export const RATE_MAX_FAILURES = 10;

/** Client IP as Cloudflare reports it; falls back for local dev. */
export function clientIp(headers: Headers): string {
  return headers.get("cf-connecting-ip") ?? headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "local";
}

/** Milliseconds until this IP may try again, or 0 if it isn't blocked. */
export async function retryAfterMs(db: D1Database, ip: string, now = Date.now()): Promise<number> {
  const row = await db
    .prepare("SELECT windowStart, failures FROM LoginAttempt WHERE ip = ?")
    .bind(ip)
    .first<{ windowStart: number; failures: number }>();
  if (!row || now - row.windowStart >= RATE_WINDOW_MS || row.failures < RATE_MAX_FAILURES) return 0;
  return row.windowStart + RATE_WINDOW_MS - now;
}

export async function recordFailure(db: D1Database, ip: string, now = Date.now()): Promise<void> {
  await db.batch([
    // Opportunistic cleanup keeps the table to IPs seen in the last window.
    db.prepare("DELETE FROM LoginAttempt WHERE windowStart < ?").bind(now - RATE_WINDOW_MS),
    db
      .prepare(
        `INSERT INTO LoginAttempt (ip, windowStart, failures) VALUES (?1, ?2, 1)
         ON CONFLICT (ip) DO UPDATE SET failures = failures + 1`
      )
      .bind(ip, now),
  ]);
}

export async function clearFailures(db: D1Database, ip: string): Promise<void> {
  await db.prepare("DELETE FROM LoginAttempt WHERE ip = ?").bind(ip).run();
}
