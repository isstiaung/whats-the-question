// Pictures on clues: stored by the Studio, served to a screen only once that screen
// may see the clue. Client components import the limit from clue-image-limits.ts, never
// this file (it pulls in the D1 layer).
import { GameError } from "./db";
import { CLUE_IMAGE_MAX_BYTES } from "./clue-image-limits";

type StoredImage = { mime: string; bytes: Uint8Array<ArrayBuffer> };

/** The type the bytes really are: a browser-supplied MIME type proves nothing. No SVG (it can carry scripts). */
function sniffImage(b: Uint8Array): string | null {
  const ascii = (from: number, to: number) => String.fromCharCode(...b.subarray(from, to));
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b[0] === 0x89 && ascii(1, 4) === "PNG") return "image/png";
  if (ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP") return "image/webp";
  return null;
}

export async function putClueImage(db: D1Database, clueId: string, bytes: Uint8Array): Promise<void> {
  const mime = sniffImage(bytes);
  if (!mime) throw new GameError("Use a JPEG, PNG or WebP picture");
  if (bytes.byteLength > CLUE_IMAGE_MAX_BYTES) throw new GameError(`Pictures can be at most ${CLUE_IMAGE_MAX_BYTES / 1000}KB`);
  const clue = await db.prepare("SELECT 1 AS x FROM Clue WHERE id = ?").bind(clueId).first();
  if (!clue) throw new GameError("Clue not found");
  await db
    .prepare(
      `INSERT INTO ClueImage (clueId, mime, size, data, updatedAt) VALUES (?1, ?2, ?3, ?4, ?5)
       ON CONFLICT (clueId) DO UPDATE SET mime = ?2, size = ?3, data = ?4, updatedAt = ?5`
    )
    .bind(clueId, mime, bytes.byteLength, Buffer.from(bytes).toString("base64"), Date.now())
    .run();
}

export async function getClueImage(db: D1Database, clueId: string): Promise<StoredImage | null> {
  const row = await db.prepare("SELECT mime, data FROM ClueImage WHERE clueId = ?").bind(clueId).first<{ mime: string; data: string }>();
  return row && { mime: row.mime, bytes: new Uint8Array(Buffer.from(row.data, "base64")) };
}

export async function deleteClueImage(db: D1Database, clueId: string): Promise<void> {
  await db.prepare("DELETE FROM ClueImage WHERE clueId = ?").bind(clueId).run();
}

/**
 * A picture is part of the question, so it follows the question's rules: visible while
 * its clue is on screen past wagering, and afterwards in the recap of a finished game
 * that played it (any game for a host, a player's own for a phone).
 */
export async function canSeeClueImage(db: D1Database, clueId: string, viewer: { isHost: boolean; runId: number | null }): Promise<boolean> {
  const row = await db
    .prepare(
      `SELECT EXISTS (SELECT 1 FROM GameRun r JOIN AppState a ON a.activeRunId = r.id
                      WHERE r.activeClueId = ?1 AND r.status = 'ACTIVE' AND r.phase IN ('QUESTION', 'JUDGING', 'RESULT'))
           OR EXISTS (SELECT 1 FROM PlayedClue p JOIN GameRun r ON r.id = p.runId
                      WHERE p.clueId = ?1 AND r.status = 'COMPLETED' AND (?2 = 1 OR r.id = ?3)) AS ok`
    )
    .bind(clueId, viewer.isHost ? 1 : 0, viewer.runId)
    .first<{ ok: number }>();
  return !!row?.ok;
}

/** `at` (the upload time) makes a replaced picture a new URL, so browsers can cache it for good. */
export function clueImageUrl(clueId: string, at: number | null): string | null {
  return at === null ? null : `/api/clue-image?clue=${encodeURIComponent(clueId)}&v=${at}`;
}
