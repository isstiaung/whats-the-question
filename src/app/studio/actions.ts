"use server";

import { revalidatePath } from "next/cache";
import { getDb, GameError } from "@/lib/db";
import { cancelGeneration, generationAvailable, regenerateClue as regenClue, runFullGeneration } from "@/lib/generation";
import { pushQuizToRemote } from "@/lib/publish";
import { requireHost } from "@/lib/server-auth";
import { setWagerClues } from "@/lib/game";
import { DEFAULT_THEME, resolveRules } from "@/lib/theme";
import { getSettings } from "@/lib/settings-store";
import type { ActionResult, QuizRules, QuizTheme } from "@/lib/types";

async function wrap<T extends object>(fn: (db: D1Database) => Promise<T | void>): Promise<ActionResult<T>> {
  try {
    await requireHost();
    const db = await getDb();
    const value = await fn(db);
    return { ok: true, ...((value ?? {}) as T) };
  } catch (err) {
    if (err instanceof GameError) return { ok: false, error: err.message };
    console.error("studio action failed:", err);
    return { ok: false, error: err instanceof Error ? err.message : "Unexpected error" };
  }
}

function slugify(text: string): string {
  return (
    text
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 40) || "quiz"
  );
}

/**
 * Creates a quiz and kicks off full AI generation via the local `claude` CLI.
 * Dev machine only — the deployed site can browse/edit/publish but not generate.
 */
export async function createQuiz(input: { title?: string; prompt: string }): Promise<ActionResult<{ quizId: string }>> {
  return wrap(async (db) => {
    if (!generationAvailable()) {
      throw new GameError("AI generation only runs on the dev machine (`npm run dev`).");
    }
    const prompt = input.prompt.trim();
    if (prompt.length < 10) throw new GameError("Describe the quiz you want in a bit more detail (10+ characters)");
    const base = slugify(input.title?.trim() || prompt.split(/\s+/).slice(0, 5).join(" "));
    let quizId = base;
    for (let i = 2; ; i++) {
      const exists = await db.prepare("SELECT 1 AS x FROM Quiz WHERE id = ?").bind(quizId).first();
      if (!exists) break;
      quizId = `${base}-${i}`;
    }
    const title = input.title?.trim() || "Generating…";
    const now = Date.now();
    // New quizzes start from the app's Settings: its colors and default rules.
    const { theme: colors, defaultRules } = await getSettings(db);
    const theme: QuizTheme = {
      ...DEFAULT_THEME,
      title,
      accent: colors.accent,
      board1: colors.board1,
      board2: colors.board2,
      boardFinal: colors.boardFinal,
    };
    await db
      .prepare(
        `INSERT INTO Quiz (id, title, description, status, theme, rules, genPrompt, createdAt, updatedAt)
         VALUES (?, ?, NULL, 'GENERATING', ?, ?, ?, ?, ?)`
      )
      .bind(quizId, title, JSON.stringify(theme), JSON.stringify(defaultRules), prompt, now, now)
      .run();
    const job = await db
      .prepare("INSERT INTO GenerationJob (quizId, scope, prompt, createdAt) VALUES (?, 'FULL', ?, ?) RETURNING id")
      .bind(quizId, prompt, now)
      .first<{ id: number }>();
    if (!job) throw new GameError("Failed to create generation job");
    // Fire and forget — the dev server keeps the promise alive; UI polls the job row.
    void runFullGeneration(db, job.id, quizId, prompt);
    return { quizId };
  });
}

/** Re-runs full generation for an existing quiz (replaces all categories/clues). */
export async function regenerateQuiz(quizId: string): Promise<ActionResult> {
  return wrap(async (db) => {
    if (!generationAvailable()) throw new GameError("AI generation only runs on the dev machine (`npm run dev`).");
    const quiz = await db.prepare("SELECT genPrompt, status FROM Quiz WHERE id = ?").bind(quizId).first<{ genPrompt: string | null; status: string }>();
    if (!quiz) throw new GameError("Quiz not found");
    if (!quiz.genPrompt) throw new GameError("This quiz has no generation prompt (imported quiz) — edit clues directly instead");
    if (quiz.status === "GENERATING") throw new GameError("Generation already in progress");
    const now = Date.now();
    await db.prepare("UPDATE Quiz SET status = 'GENERATING', updatedAt = ? WHERE id = ?").bind(now, quizId).run();
    const job = await db
      .prepare("INSERT INTO GenerationJob (quizId, scope, prompt, createdAt) VALUES (?, 'FULL', ?, ?) RETURNING id")
      .bind(quizId, quiz.genPrompt, now)
      .first<{ id: number }>();
    if (!job) throw new GameError("Failed to create generation job");
    void runFullGeneration(db, job.id, quizId, quiz.genPrompt);
    revalidatePath(`/studio/${quizId}`);
  });
}

/** Regenerates a single clue with extra instructions. Synchronous (~15-60s). */
export async function regenerateClue(clueId: string, note: string): Promise<ActionResult<{ question: string; answer: string }>> {
  return wrap(async (db) => {
    const result = await regenClue(db, clueId, note);
    revalidatePath("/studio");
    return result;
  });
}

export async function updateClue(
  clueId: string,
  fields: { question: string; answer: string; isWagerClue?: boolean }
): Promise<ActionResult> {
  return wrap(async (db) => {
    const question = fields.question.trim();
    const answer = fields.answer.trim();
    if (!question || !answer) throw new GameError("Question and answer are both required");
    const clue = await db
      .prepare("SELECT cl.id, c.quizId AS quizId, c.round AS round FROM Clue cl JOIN Category c ON c.id = cl.categoryId WHERE cl.id = ?")
      .bind(clueId)
      .first<{ id: string; quizId: string; round: string }>();
    if (!clue) throw new GameError("Clue not found");
    const wagerFlag = fields.isWagerClue === undefined ? null : fields.isWagerClue && clue.round !== "FINAL_ROUND" ? 1 : 0;
    await db.batch([
      wagerFlag === null
        ? db.prepare("UPDATE Clue SET question = ?, answer = ? WHERE id = ?").bind(question, answer, clueId)
        : db.prepare("UPDATE Clue SET question = ?, answer = ?, isWagerClue = ? WHERE id = ?").bind(question, answer, wagerFlag, clueId),
      db.prepare("UPDATE Quiz SET updatedAt = ? WHERE id = ?").bind(Date.now(), clue.quizId),
    ]);
    revalidatePath(`/studio/${clue.quizId}`);
  });
}

export async function updateCategory(categoryId: string, fields: { name: string; description: string | null }): Promise<ActionResult> {
  return wrap(async (db) => {
    const name = fields.name.trim();
    if (!name) throw new GameError("Category name is required");
    const cat = await db.prepare("SELECT quizId FROM Category WHERE id = ?").bind(categoryId).first<{ quizId: string }>();
    if (!cat) throw new GameError("Category not found");
    await db.batch([
      db.prepare("UPDATE Category SET name = ?, description = ? WHERE id = ?").bind(name, fields.description?.trim() || null, categoryId),
      db.prepare("UPDATE Quiz SET updatedAt = ? WHERE id = ?").bind(Date.now(), cat.quizId),
    ]);
    revalidatePath(`/studio/${cat.quizId}`);
  });
}

export async function updateQuizMeta(
  quizId: string,
  fields: { title: string; description: string | null; theme: QuizTheme; rules: QuizRules }
): Promise<ActionResult> {
  return wrap(async (db) => {
    const title = fields.title.trim();
    if (!title) throw new GameError("Title is required");
    const current = await db.prepare("SELECT rules FROM Quiz WHERE id = ?").bind(quizId).first<{ rules: string }>();
    if (!current) throw new GameError("Quiz not found");
    // Rules change only through the guarded game helper (refused mid-clue), never
    // as client-supplied JSON.
    const wagerClues = fields.rules?.wagerClues;
    if (typeof wagerClues === "boolean" && wagerClues !== resolveRules(current.rules).wagerClues) {
      await setWagerClues(db, quizId, wagerClues);
    }
    await db
      .prepare("UPDATE Quiz SET title = ?, description = ?, theme = ?, updatedAt = ? WHERE id = ?")
      .bind(title, fields.description?.trim() || null, JSON.stringify(fields.theme), Date.now(), quizId)
      .run();
    revalidatePath(`/studio/${quizId}`);
  });
}

/**
 * Publishes a quiz: validates board shape (6x5 + 6x5 + final, 1 wager clue in round 1,
 * 2 in round 2), flips status, and from the dev machine pushes content to the
 * remote D1 so the deployed site can run it.
 */
export async function publishQuiz(quizId: string): Promise<ActionResult<{ pushedRemote: boolean }>> {
  return wrap(async (db) => {
    const counts = await db
      .prepare(
        `SELECT c.round AS round, COUNT(DISTINCT c.id) AS cats, COUNT(cl.id) AS clues,
                SUM(CASE WHEN cl.isWagerClue = 1 THEN 1 ELSE 0 END) AS wagerCount
         FROM Category c LEFT JOIN Clue cl ON cl.categoryId = c.id
         WHERE c.quizId = ? GROUP BY c.round`
      )
      .bind(quizId)
      .all<{ round: string; cats: number; clues: number; wagerCount: number }>();
    const byRound = new Map(counts.results.map((r) => [r.round, r]));
    const r1 = byRound.get("ROUND_ONE");
    const r2 = byRound.get("ROUND_TWO");
    const fin = byRound.get("FINAL_ROUND");
    const { terms } = await getSettings(db);
    const problems: string[] = [];
    if (!r1 || r1.cats !== 6 || r1.clues !== 30) problems.push(`Round 1 needs 6 categories × 5 clues (has ${r1?.cats ?? 0}×, ${r1?.clues ?? 0} clues)`);
    if (r1 && r1.wagerCount !== 1) problems.push(`${terms.round1} needs exactly 1 ${terms.wagerClue} clue (has ${r1.wagerCount})`);
    if (!r2 || r2.cats !== 6 || r2.clues !== 30) problems.push(`Round 2 needs 6 categories × 5 clues (has ${r2?.cats ?? 0}×, ${r2?.clues ?? 0} clues)`);
    if (r2 && r2.wagerCount !== 2) problems.push(`${terms.round2} needs exactly 2 ${terms.wagerClue} clues (has ${r2.wagerCount})`);
    if (!fin || fin.clues !== 1) problems.push(`${terms.finalRound} needs exactly 1 clue`);
    if (problems.length) throw new GameError(problems.join(". "));

    const current = await db.prepare("SELECT status FROM Quiz WHERE id = ?").bind(quizId).first<{ status: string }>();
    if (!current || current.status === "GENERATING") throw new GameError("Quiz not found (or still generating)");

    // Push first, flip the local status only once the remote has the content —
    // otherwise a failed push leaves the studio claiming PUBLISHED.
    let pushedRemote = false;
    if (process.env.NODE_ENV === "development") {
      await pushQuizToRemote(db, quizId);
      pushedRemote = true;
    }
    const res = await db
      .prepare("UPDATE Quiz SET status = 'PUBLISHED', updatedAt = ? WHERE id = ? AND status != 'GENERATING'")
      .bind(Date.now(), quizId)
      .run();
    if (!res.meta.changes) throw new GameError("Quiz started generating during publish — publish again once it finishes");
    revalidatePath(`/studio/${quizId}`);
    revalidatePath("/studio");
    return { pushedRemote };
  });
}

/** Unpublishes / archives. Quizzes with recorded runs can only be archived, never deleted. */
export async function archiveQuiz(quizId: string): Promise<ActionResult> {
  return wrap(async (db) => {
    const res = await db.prepare("UPDATE Quiz SET status = 'ARCHIVED', updatedAt = ? WHERE id = ?").bind(Date.now(), quizId).run();
    if (!res.meta.changes) throw new GameError("Quiz not found");
    revalidatePath("/studio");
  });
}

export async function deleteQuiz(quizId: string): Promise<ActionResult> {
  return wrap(async (db) => {
    const runs = await db.prepare("SELECT COUNT(*) AS n FROM GameRun WHERE quizId = ?").bind(quizId).first<{ n: number }>();
    if ((runs?.n ?? 0) > 0) throw new GameError("This quiz has recorded games — archive it instead of deleting");
    // Stop an in-flight generation first so it can't write into a deleted quiz.
    cancelGeneration(quizId);
    await db.prepare("DELETE FROM Quiz WHERE id = ?").bind(quizId).run();
    revalidatePath("/studio");
  });
}
