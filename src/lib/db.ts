import { getCloudflareContext } from "@opennextjs/cloudflare";

/**
 * Returns the D1 database binding. Works identically in `next dev` (miniflare
 * local D1 under .wrangler/state) and on the deployed Worker (remote D1).
 */
export async function getDb(): Promise<D1Database> {
  const { env } = await getCloudflareContext({ async: true });
  const db = (env as unknown as { DB?: D1Database }).DB;
  if (!db) {
    throw new Error("D1 binding 'DB' not found — check wrangler.jsonc d1_databases config.");
  }
  return db;
}

/** Thrown for expected game-rule violations; surfaced to clients as {ok:false,error}. */
export class GameError extends Error {}

export function isUniqueViolation(err: unknown): boolean {
  return err instanceof Error && err.message.includes("UNIQUE constraint failed");
}

/** Any SQLite constraint failure (UNIQUE, NOT NULL, CHECK, …) — used as batch abort guards. */
export function isConstraintViolation(err: unknown): boolean {
  return err instanceof Error && /constraint failed/i.test(err.message);
}
