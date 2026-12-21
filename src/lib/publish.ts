// Publishing: flips a quiz to PUBLISHED, and — when running on the dev machine
// (local D1) — pushes the quiz's full content to the REMOTE D1 database via the
// wrangler CLI so the deployed Worker can host it. On the deployed Worker the
// content is already in remote D1, so publish is just the status flip.
import { GameError } from "./db";

/**
 * Resolves the D1 database name for wrangler CLI calls. Precedence:
 * D1_DB_NAME env var, then wrangler.jsonc's d1_databases binding — so renaming
 * the database only requires touching wrangler.jsonc (and package.json scripts).
 * Dev-machine-only code: it may read the filesystem.
 */
async function resolveDbName(): Promise<string> {
  const fromEnv = process.env.D1_DB_NAME?.trim();
  if (fromEnv) return fromEnv;
  try {
    const { readFile } = await import("node:fs/promises");
    const raw = await readFile("wrangler.jsonc", "utf8");
    const withoutComments = raw.replace(/^\s*\/\/.*$/gm, "");
    const config = JSON.parse(withoutComments) as { d1_databases?: { database_name?: string }[] };
    const name = config.d1_databases?.[0]?.database_name;
    if (name) return name;
  } catch {
    // fall through to the loud failure below
  }
  throw new GameError("Could not resolve the D1 database name — set D1_DB_NAME or check wrangler.jsonc d1_databases");
}

type QuizRowFull = {
  id: string;
  title: string;
  description: string | null;
  status: string;
  theme: string;
  rules: string;
  genPrompt: string | null;
};

const esc = (v: string | number | null): string => {
  if (v === null || v === undefined) return "NULL";
  if (typeof v === "number") return String(v);
  return `'${String(v).replace(/'/g, "''")}'`;
};

/** Base64 characters per statement, safely under D1's 100KB statement limit. */
const PICTURE_PIECE = 80_000;

export async function exportQuizSql(db: D1Database, quizId: string): Promise<string> {
  const quiz = await db.prepare("SELECT * FROM Quiz WHERE id = ?").bind(quizId).first<QuizRowFull>();
  if (!quiz) throw new GameError("Quiz not found");
  const cats = await db.prepare("SELECT * FROM Category WHERE quizId = ? ORDER BY round, ord").bind(quizId).all<{
    id: string;
    name: string;
    description: string | null;
    round: string;
    ord: number;
  }>();
  const clues = await db
    .prepare(
      `SELECT cl.* FROM Clue cl JOIN Category c ON c.id = cl.categoryId WHERE c.quizId = ? ORDER BY cl.categoryId, cl.ord`
    )
    .bind(quizId)
    .all<{ id: string; categoryId: string; question: string; answer: string; value: number | null; isDailyDouble: number; ord: number }>();

  // Upsert the Quiz row instead of DELETE + INSERT: played quizzes are referenced
  // by GameRun (no cascade, so history survives), and deleting them fails the
  // push with a FOREIGN KEY error. Content is replaced below the Quiz row —
  // deleting the categories cascades to their clues. Runs reference clues by
  // soft TEXT ids, so past scores are unaffected.
  const lines = [
    `INSERT INTO Quiz (id, title, description, status, theme, rules, genPrompt) VALUES (` +
      `${esc(quiz.id)}, ${esc(quiz.title)}, ${esc(quiz.description)}, 'PUBLISHED', ${esc(quiz.theme)}, ${esc(quiz.rules)}, ${esc(quiz.genPrompt)}) ` +
      `ON CONFLICT (id) DO UPDATE SET title = excluded.title, description = excluded.description, status = 'PUBLISHED', ` +
      `theme = excluded.theme, rules = excluded.rules, genPrompt = excluded.genPrompt, updatedAt = excluded.updatedAt;`,
    `DELETE FROM Category WHERE quizId = ${esc(quizId)};`,
  ];
  for (const c of cats.results) {
    lines.push(
      `INSERT INTO Category (id, quizId, name, description, round, ord) VALUES (` +
        `${esc(c.id)}, ${esc(quizId)}, ${esc(c.name)}, ${esc(c.description)}, ${esc(c.round)}, ${c.ord});`
    );
  }
  for (const cl of clues.results) {
    lines.push(
      `INSERT INTO Clue (id, categoryId, question, answer, value, isDailyDouble, ord) VALUES (` +
        `${esc(cl.id)}, ${esc(cl.categoryId)}, ${esc(cl.question)}, ${esc(cl.answer)}, ${esc(cl.value)}, ${cl.isDailyDouble ? 1 : 0}, ${cl.ord});`
    );
  }
  const pictures = await db
    .prepare(
      `SELECT i.* FROM ClueImage i JOIN Clue cl ON cl.id = i.clueId JOIN Category c ON c.id = cl.categoryId WHERE c.quizId = ?`
    )
    .bind(quizId)
    .all<{ clueId: string; mime: string; size: number; data: string; updatedAt: number }>();
  for (const p of pictures.results) {
    // D1 refuses a statement over 100KB, so a picture goes over in pieces.
    lines.push(
      `INSERT INTO ClueImage (clueId, mime, size, data, updatedAt) VALUES (${esc(p.clueId)}, ${esc(p.mime)}, ${p.size}, '', ${p.updatedAt});`
    );
    for (let at = 0; at < p.data.length; at += PICTURE_PIECE) {
      lines.push(`UPDATE ClueImage SET data = data || ${esc(p.data.slice(at, at + PICTURE_PIECE))} WHERE clueId = ${esc(p.clueId)};`);
    }
  }
  return lines.join("\n") + "\n";
}

/** Pushes exported quiz SQL to remote D1 via wrangler. Dev machine only. */
export async function pushQuizToRemote(db: D1Database, quizId: string): Promise<void> {
  if (process.env.NODE_ENV !== "development") {
    throw new GameError("Remote push runs only from the dev machine");
  }
  const sql = await exportQuizSql(db, quizId);
  const dbName = await resolveDbName();
  const [{ writeFile, rm }, { execFile }, { tmpdir }, { join }] = await Promise.all([
    import("node:fs/promises"),
    import("node:child_process"),
    import("node:os"),
    import("node:path"),
  ]);
  const file = join(tmpdir(), `publish-${quizId.replace(/[^a-z0-9-]/gi, "_")}-${Date.now()}.sql`);
  await writeFile(file, sql, "utf8");
  try {
    await new Promise<void>((resolve, reject) => {
      execFile(
        "npx",
        ["--no-install", "wrangler", "d1", "execute", dbName, "--remote", "--file", file, "--yes"],
        { cwd: process.cwd(), timeout: 5 * 60 * 1000, maxBuffer: 16 * 1024 * 1024 },
        (err, _stdout, stderr) => {
          if (err) reject(new GameError(`wrangler push failed: ${(stderr || err.message).slice(0, 1500)}`));
          else resolve();
        }
      );
    });
  } finally {
    await rm(file, { force: true });
  }
}
