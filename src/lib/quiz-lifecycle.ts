// Quiz status writes — every one takes a QUIZ_EDGES edge (src/lib/machines.ts)
// as a conditional UPDATE, so a quiz can't be archived mid-generation, started
// generating twice, or published while Claude is still writing it.
import { GameError } from "./db";
import { QUIZ_EDGES, quizRefusal, sqlList, type QuizAction } from "./machines";
import type { QuizStatus } from "./types";

/** The edge as a statement, for use inside a larger atomic batch (0 rows = not allowed). */
export function quizTransition(db: D1Database, quizId: string, action: QuizAction, at = Date.now()): D1PreparedStatement {
  const { from, to } = QUIZ_EDGES[action];
  return db
    .prepare(`UPDATE Quiz SET status = ?1, updatedAt = ?2 WHERE id = ?3 AND status IN (${sqlList(from)})`)
    .bind(to, at, quizId);
}

/** Takes the edge on its own; throws a readable GameError when the quiz isn't where `action` starts. */
export async function moveQuiz(db: D1Database, quizId: string, action: QuizAction): Promise<void> {
  const res = await quizTransition(db, quizId, action).run();
  if (res.meta.changes) return;
  const row = await db.prepare("SELECT status FROM Quiz WHERE id = ?").bind(quizId).first<{ status: QuizStatus }>();
  throw new GameError(quizRefusal(action, row?.status ?? null));
}
