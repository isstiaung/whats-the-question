// D1-backed auth state: the session signing key, the host list, the phone join
// code, one-time TV pairing codes, and failed-attempt rate limiting. Edge-safe
// (middleware imports resolveRole). Schema: migrations/0003_auth.sql, 0004_hosts.sql.
import { GameError } from "./db";
import {
  getAdminEmails,
  getPlayerPassword,
  isAdminEmail,
  normalizeCode,
  normalizeEmail,
  safeEqual,
  verifyPlayerToken,
  verifyToken,
  type HostEntry,
  type Role,
  type Session,
} from "./auth";

export type { HostEntry };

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

/**
 * "Sign out all devices": a new signing key voids every role and player cookie,
 * and the join code rotates and any pairing code is voided in the same write, so
 * a kicked phone can't walk straight back in through an old /join?code= link.
 * (PLAYER_PASSWORD is an env secret — change it with `wrangler secret put`.)
 */
export async function signOutEverything(db: D1Database): Promise<string> {
  const key = randomHex(32);
  await db
    .prepare("UPDATE AuthState SET signingKey = ?, joinCode = ?, pairCode = NULL, pairExpiresAt = NULL WHERE id = 1")
    .bind(key, randomCode())
    .run();
  cachedKey = { value: key, fetchedAt: Date.now() };
  return key;
}

async function verifyCookie(db: D1Database, cookie: string): Promise<Session | null> {
  const cached = await getSigningKey(db);
  const session = await verifyToken(cached, cookie);
  if (session) return session;
  // The key may have just been replaced by another instance (sign-out-all issues
  // the host a cookie under the NEW key): re-read it once before rejecting.
  const current = await getSigningKey(db, Date.now(), true);
  return current === cached ? null : verifyToken(current, cookie);
}

/**
 * Which player the `wtq_player` cookie says this browser is (null if missing or
 * forged; like role cookies, re-checks once against a just-rotated key), and
 * whether it is still that player's device: `replaced` means the name has since
 * joined on another phone, which now holds the player.
 */
export async function resolvePlayer(
  db: D1Database,
  cookie: string | undefined
): Promise<{ runId: number; playerId: number; replaced: boolean } | null> {
  if (!cookie) return null;
  const cached = await getSigningKey(db);
  let token = await verifyPlayerToken(cached, cookie);
  if (!token) {
    const current = await getSigningKey(db, Date.now(), true);
    token = current === cached ? null : await verifyPlayerToken(current, cookie);
  }
  if (!token) return null;
  const row = await db
    .prepare("SELECT deviceNonce FROM Player WHERE id = ? AND runId = ?")
    .bind(token.playerId, token.runId)
    .first<{ deviceNonce: string | null }>();
  // No row: the player is gone — the poll reports playerNotFound, as before.
  const replaced = !!row && !(row.deviceNonce && safeEqual(row.deviceNonce, token.nonce));
  return { runId: token.runId, playerId: token.playerId, replaced };
}

/** The cookie's session, or null if it's forged, expired, or a host who was removed. */
export async function resolveSession(db: D1Database, cookie: string | undefined): Promise<Session | null> {
  if (!cookie) return null;
  const session = await verifyCookie(db, cookie);
  if (!session) return null;
  if (session.role === "host" && !(await isHost(db, session.email))) return null;
  return session;
}

export async function resolveRole(db: D1Database, cookie: string | undefined): Promise<Role | null> {
  return (await resolveSession(db, cookie))?.role ?? null;
}

// ---------------------------------------------------------------- host list

/** Per-isolate cache of the Host table, same TTL as the key: a removed host is
 *  locked out within KEY_TTL_MS everywhere (immediately on this instance). */
let cachedHosts: { emails: Set<string>; fetchedAt: number } | null = null;

async function hostEmails(db: D1Database, fresh: boolean): Promise<Set<string>> {
  const now = Date.now();
  if (!fresh && cachedHosts && now - cachedHosts.fetchedAt < KEY_TTL_MS) return cachedHosts.emails;
  const { results } = await db.prepare("SELECT email FROM Host").all<{ email: string }>();
  cachedHosts = { emails: new Set(results.map((r) => r.email)), fetchedAt: now };
  return cachedHosts.emails;
}

/** True for a super admin (ADMIN_EMAIL) or anyone on the host list. */
export async function isHost(db: D1Database, email: string | null): Promise<boolean> {
  if (!email) return false;
  const normalized = normalizeEmail(email);
  if (isAdminEmail(normalized)) return true;
  if ((await hostEmails(db, false)).has(normalized)) return true;
  // Just added on another instance? Re-read once before saying no.
  return (await hostEmails(db, true)).has(normalized);
}

export async function listHosts(db: D1Database): Promise<HostEntry[]> {
  const { results } = await db.prepare("SELECT email, addedAt, addedBy FROM Host ORDER BY email").all<HostEntry>();
  return results;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export async function addHost(db: D1Database, email: string, addedBy: string, now = Date.now()): Promise<HostEntry> {
  const normalized = normalizeEmail(email);
  if (!EMAIL_RE.test(normalized) || normalized.length > 254) throw new GameError("That doesn't look like an email address");
  if (isAdminEmail(normalized)) throw new GameError("That's a super admin already (set by ADMIN_EMAIL)");
  await db
    .prepare("INSERT INTO Host (email, addedAt, addedBy) VALUES (?, ?, ?) ON CONFLICT (email) DO NOTHING")
    .bind(normalized, now, normalizeEmail(addedBy))
    .run();
  await hostEmails(db, true);
  const row = await db.prepare("SELECT email, addedAt, addedBy FROM Host WHERE email = ?").bind(normalized).first<HostEntry>();
  return row!;
}

/** Removes a host. Their sessions stop working (within KEY_TTL_MS on other instances). */
export async function removeHost(db: D1Database, email: string): Promise<void> {
  const normalized = normalizeEmail(email);
  if (isAdminEmail(normalized)) throw new GameError("Super admins are set by the ADMIN_EMAIL secret, not here");
  await db.prepare("DELETE FROM Host WHERE email = ?").bind(normalized).run();
  await hostEmails(db, true);
}

/** Exposed for the unlock page's setup warning. */
export function hasAdmin(): boolean {
  return getAdminEmails().length > 0;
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
 * What a typed secret unlocks: the player password or the current join code →
 * player, a live pairing code → screen (consumed). Hosts sign in with Google.
 */
export async function authenticate(db: D1Database, secret: string, now = Date.now()): Promise<Exclude<Role, "host"> | null> {
  const typed = secret.trim();
  if (!typed) return null;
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
