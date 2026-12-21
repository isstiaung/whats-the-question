// Read helpers for the /studio quiz builder pages (server components).
import { resolveRules, resolveTheme } from "./theme";
import type { QuizPublic, QuizStatus, RoundKey } from "./types";

export type StudioClue = {
  id: string;
  question: string;
  answer: string;
  value: number | null;
  isDailyDouble: boolean;
  ord: number;
  /** When the clue's picture was uploaded; null without one. */
  imageAt: number | null;
};

export type StudioCategory = {
  id: string;
  name: string;
  description: string | null;
  round: Exclude<RoundKey, "GAME_OVER">;
  ord: number;
  clues: StudioClue[];
};

export type StudioQuiz = QuizPublic & {
  genPrompt: string | null;
  createdAt: number;
  updatedAt: number;
  categories: StudioCategory[];
  latestJob: { id: number; scope: string; status: string; error: string | null; createdAt: number } | null;
  runCount: number;
};

export type StudioQuizListItem = {
  id: string;
  title: string;
  description: string | null;
  status: QuizStatus;
  createdAt: number;
  updatedAt: number;
  clueCount: number;
  runCount: number;
};

export async function listQuizzes(db: D1Database): Promise<StudioQuizListItem[]> {
  const res = await db
    .prepare(
      `SELECT q.id, q.title, q.description, q.status, q.createdAt, q.updatedAt,
              (SELECT COUNT(*) FROM Clue cl JOIN Category c ON c.id = cl.categoryId WHERE c.quizId = q.id) AS clueCount,
              (SELECT COUNT(*) FROM GameRun r WHERE r.quizId = q.id) AS runCount
       FROM Quiz q ORDER BY q.updatedAt DESC`
    )
    .all<StudioQuizListItem>();
  return res.results;
}

export async function getStudioQuiz(db: D1Database, quizId: string): Promise<StudioQuiz | null> {
  const quiz = await db
    .prepare("SELECT * FROM Quiz WHERE id = ?")
    .bind(quizId)
    .first<{
      id: string;
      title: string;
      description: string | null;
      status: QuizStatus;
      theme: string;
      rules: string;
      genPrompt: string | null;
      createdAt: number;
      updatedAt: number;
    }>();
  if (!quiz) return null;
  const [catsRes, cluesRes, jobRes, runsRes] = await db.batch([
    db.prepare("SELECT id, name, description, round, ord FROM Category WHERE quizId = ? ORDER BY round, ord").bind(quizId),
    db
      .prepare(
        `SELECT cl.id, cl.categoryId, cl.question, cl.answer, cl.value, cl.isDailyDouble, cl.ord,
                (SELECT i.updatedAt FROM ClueImage i WHERE i.clueId = cl.id) AS imageAt
         FROM Clue cl JOIN Category c ON c.id = cl.categoryId WHERE c.quizId = ? ORDER BY cl.categoryId, cl.ord`
      )
      .bind(quizId),
    db
      .prepare("SELECT id, scope, status, error, createdAt FROM GenerationJob WHERE quizId = ? AND scope = 'FULL' ORDER BY id DESC LIMIT 1")
      .bind(quizId),
    db.prepare("SELECT COUNT(*) AS n FROM GameRun WHERE quizId = ?").bind(quizId),
  ]);
  const cluesByCat = new Map<string, StudioClue[]>();
  for (const raw of cluesRes.results as (Omit<StudioClue, "isDailyDouble"> & { categoryId: string; isDailyDouble: number })[]) {
    const list = cluesByCat.get(raw.categoryId) ?? [];
    list.push({ id: raw.id, question: raw.question, answer: raw.answer, value: raw.value, isDailyDouble: !!raw.isDailyDouble, ord: raw.ord, imageAt: raw.imageAt });
    cluesByCat.set(raw.categoryId, list);
  }
  const categories = (catsRes.results as Omit<StudioCategory, "clues">[]).map((c) => ({
    ...c,
    clues: cluesByCat.get(c.id) ?? [],
  }));
  return {
    id: quiz.id,
    title: quiz.title,
    description: quiz.description,
    status: quiz.status,
    theme: resolveTheme(quiz.theme),
    rules: resolveRules(quiz.rules),
    genPrompt: quiz.genPrompt,
    createdAt: quiz.createdAt,
    updatedAt: quiz.updatedAt,
    categories,
    latestJob: (jobRes.results[0] as StudioQuiz["latestJob"]) ?? null,
    runCount: (runsRes.results[0] as { n: number } | undefined)?.n ?? 0,
  };
}
