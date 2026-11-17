// Server-side settings persistence + strict validation. Kept apart from
// settings.ts (pure, client-safe) so client bundles never pull in the D1 layer.
import { GameError } from "./db";
import {
  HEX,
  MUSIC_MAX_BYTES,
  MUSIC_MIME_TYPES,
  TEXT_MAX,
  resolveSettings,
  type AppSettings,
  type MusicFile,
  type PublicSettings,
} from "./settings";

/** Strict check for host input — rejects instead of silently defaulting. */
export function validateSettings(input: AppSettings): AppSettings {
  const problems: string[] = [];
  const text = (label: string, v: string) => {
    if (typeof v !== "string" || !v.trim()) problems.push(`${label} can't be empty`);
    else if (v.trim().length > TEXT_MAX) problems.push(`${label} is longer than ${TEXT_MAX} characters`);
  };
  text("App name", input.appName);
  text("Round 1 name", input.terms?.round1);
  text("Round 2 name", input.terms?.round2);
  text("Final round name", input.terms?.finalRound);
  text("Wager clue name", input.terms?.wagerClue);
  for (const [key, value] of Object.entries(input.theme ?? {})) {
    if (typeof value !== "string" || !HEX.test(value)) problems.push(`Color "${key}" must be a #rrggbb hex value`);
  }
  const v = input.music?.volume;
  if (typeof v !== "number" || v < 0 || v > 1) problems.push("Volume must be between 0 and 1");
  if (problems.length) throw new GameError(problems.join(". "));
  return resolveSettings(JSON.stringify(input));
}

// ---------------------------------------------------------------- persistence

export async function getSettings(db: D1Database): Promise<PublicSettings> {
  const [stateRes, musicRes] = await db.batch([
    db.prepare("SELECT settings FROM AppState WHERE id = 1"),
    db.prepare("SELECT name, mime, size, updatedAt FROM Media WHERE key = 'themeMusic'"),
  ]);
  const raw = (stateRes.results[0] as { settings: string } | undefined)?.settings;
  return { ...resolveSettings(raw), musicFile: (musicRes.results[0] as MusicFile | undefined) ?? null };
}

export async function saveSettings(db: D1Database, input: AppSettings): Promise<AppSettings> {
  const clean = validateSettings(input);
  await db.prepare("UPDATE AppState SET settings = ? WHERE id = 1").bind(JSON.stringify(clean)).run();
  return clean;
}

export async function putThemeMusic(db: D1Database, file: { name: string; mime: string; bytes: Uint8Array }): Promise<MusicFile> {
  if (!MUSIC_MIME_TYPES.includes(file.mime)) throw new GameError(`Unsupported audio type ${file.mime || "(unknown)"} — use MP3, M4A, OGG, WAV or WebM`);
  if (file.bytes.byteLength === 0) throw new GameError("That file is empty");
  if (file.bytes.byteLength > MUSIC_MAX_BYTES) {
    throw new GameError(`File is ${(file.bytes.byteLength / 1e6).toFixed(1)}MB — the limit is ${MUSIC_MAX_BYTES / 1e6}MB (about 90 seconds of 128kbps MP3)`);
  }
  const name = file.name.slice(0, 120) || "theme";
  const updatedAt = Date.now();
  await db
    .prepare(
      `INSERT INTO Media (key, mime, name, size, data, updatedAt) VALUES ('themeMusic', ?1, ?2, ?3, ?4, ?5)
       ON CONFLICT (key) DO UPDATE SET mime = ?1, name = ?2, size = ?3, data = ?4, updatedAt = ?5`
    )
    .bind(file.mime, name, file.bytes.byteLength, Buffer.from(file.bytes).toString("base64"), updatedAt)
    .run();
  return { name, mime: file.mime, size: file.bytes.byteLength, updatedAt };
}

export async function getThemeMusic(db: D1Database): Promise<(MusicFile & { bytes: Uint8Array<ArrayBuffer> }) | null> {
  const row = await db
    .prepare("SELECT name, mime, size, updatedAt, data FROM Media WHERE key = 'themeMusic'")
    .first<MusicFile & { data: string }>();
  if (!row) return null;
  const { data, ...meta } = row;
  return { ...meta, bytes: new Uint8Array(Buffer.from(data, "base64")) };
}

export async function deleteThemeMusic(db: D1Database): Promise<void> {
  await db.prepare("DELETE FROM Media WHERE key = 'themeMusic'").run();
}
