// Game state machine. Every mutation lives here so /host and /play server
// actions stay thin. Key invariants (enforced loudly):
//   - all clients follow AppState.activeRunId; exactly one followed run
//   - one active clue at a time per run; a clue plays once per run (PlayedClue)
//   - phase transitions are conditional UPDATEs (WHERE phase = expected), so a
//     double-click or second tab can never apply scores twice
//   - wagers live in the Wager table and are the stake for DD/Final clues
import { GameError, isConstraintViolation, isUniqueViolation } from "./db";
import { ANSWER_SECONDS, resolveRules } from "./theme";
import { matchesAnswer, oneWinner } from "./scoring";
import { newDeviceNonce } from "./auth";
import { rotateJoinCode } from "./auth-store";
import { computeHighlights } from "./recap";
import { getSettings } from "./settings-store";
import {
  FIX_VERDICT_PHASE,
  JUDGE_PHASE,
  PHASE_EDGES,
  PLAYER_WRITE_PHASE,
  canPhase,
  nextRound,
  phaseRefusal,
  refusal,
  type PhaseAction,
  type PhaseTarget,
} from "./machines";
import type { JudgeVerdict, Phase, QuizRules, RoundKey, Verdict } from "./types";

export type RunRow = {
  id: number;
  quizId: string;
  label: string | null;
  status: "ACTIVE" | "COMPLETED";
  activeRound: RoundKey;
  phase: Phase;
  activeClueId: string | null;
  createdAt: number;
  endedAt: number | null;
  /** When phones could start answering the current question (the countdown runs from here). */
  questionOpenedAt: number | null;
  /** JSON, set when the game ends (parseHighlights). */
  highlights: string | null;
};

export type ClueRow = {
  id: string;
  categoryId: string;
  question: string;
  answer: string;
  value: number | null;
  isDailyDouble: number;
  ord: number;
  categoryName: string;
  round: Exclude<RoundKey, "GAME_OVER">;
  quizId: string;
  rules: QuizRules;
};

const now = () => Date.now();

export async function getFollowedRunId(db: D1Database): Promise<number | null> {
  const row = await db.prepare("SELECT activeRunId FROM AppState WHERE id = 1").first<{ activeRunId: number | null }>();
  return row?.activeRunId ?? null;
}

export async function getRun(db: D1Database, runId: number): Promise<RunRow | null> {
  return db.prepare("SELECT * FROM GameRun WHERE id = ?").bind(runId).first<RunRow>();
}

async function requireActiveRun(db: D1Database, runId: number): Promise<RunRow> {
  const run = await getRun(db, runId);
  if (!run) throw new GameError(`Game run ${runId} not found`);
  if (run.status !== "ACTIVE") throw new GameError("This game has ended");
  const followed = await getFollowedRunId(db);
  if (followed !== runId) throw new GameError("This game is no longer the one on screen — refresh");
  return run;
}

export async function getClue(db: D1Database, clueId: string): Promise<ClueRow | null> {
  const row = await db
    .prepare(
      `SELECT cl.id, cl.categoryId, cl.question, cl.answer, cl.value, cl.isDailyDouble, cl.ord,
              c.name AS categoryName, c.round AS round, c.quizId AS quizId, q.rules AS rulesJson
       FROM Clue cl JOIN Category c ON c.id = cl.categoryId JOIN Quiz q ON q.id = c.quizId WHERE cl.id = ?`
    )
    .bind(clueId)
    .first<Omit<ClueRow, "rules"> & { rulesJson: string }>();
  if (!row) return null;
  const { rulesJson, ...clue } = row;
  return { ...clue, rules: resolveRules(rulesJson) };
}

/** Wager stakes apply on Daily Doubles (unless the quiz rules disable them) and every Final Jeopardy clue. */
export function isWagerClue(clue: Pick<ClueRow, "isDailyDouble" | "round" | "rules">): boolean {
  return (!!clue.isDailyDouble && clue.rules.dailyDoubles) || clue.round === "FINAL_JEOPARDY";
}

/** Refuses (with a readable reason) unless the run is where `action` starts. */
function requirePhase(run: RunRow, action: PhaseAction): void {
  if (!canPhase(action, run.phase)) throw new GameError(phaseRefusal(action, run.phase));
}

/**
 * Takes one PHASE_EDGES edge as a conditional UPDATE — `to` must be one of the
 * action's targets (checked by the type). Throws if the run left `from` first.
 */
async function transition<A extends PhaseAction>(
  db: D1Database,
  runId: number,
  action: A,
  to: PhaseTarget<A>,
  extra: { activeClueId?: string | null; activeRound?: RoundKey } = {}
): Promise<void> {
  const from: Phase = PHASE_EDGES[action].from;
  const sets: string[] = ["phase = ?"];
  const binds: unknown[] = [to];
  if ("activeClueId" in extra) {
    sets.push("activeClueId = ?");
    binds.push(extra.activeClueId);
  }
  if (extra.activeRound) {
    sets.push("activeRound = ?");
    binds.push(extra.activeRound);
  }
  if (to === "QUESTION") {
    sets.push("questionOpenedAt = ?");
    binds.push(now());
  }
  binds.push(runId, from);
  const res = await db
    .prepare(`UPDATE GameRun SET ${sets.join(", ")} WHERE id = ? AND phase = ? AND status = 'ACTIVE'`)
    .bind(...binds)
    .run();
  if (!res.meta.changes) {
    throw new GameError(phaseRefusal(action, (await getRun(db, runId))?.phase));
  }
}

// ---------------------------------------------------------------- run control

/** True in a WHERE clause when the currently followed run is still a live game. */
const LIVE_GAME_ON_SCREEN = `EXISTS (
  SELECT 1 FROM GameRun live WHERE live.id = AppState.activeRunId AND live.status = 'ACTIVE'
)`;

/**
 * Starts a run and atomically claims the screens — but ONLY if no other live
 * game is currently on screen. Two hosts racing "Start game" resolve to exactly
 * one winner: the whole insert/claim/rollback runs as one D1 transaction, and
 * the loser's just-created run is deleted before the batch commits.
 */
export async function startRun(db: D1Database, quizId: string, label?: string): Promise<number> {
  const quiz = await db.prepare("SELECT id, status FROM Quiz WHERE id = ?").bind(quizId).first<{ id: string; status: string }>();
  if (!quiz) throw new GameError("Quiz not found");
  if (quiz.status !== "PUBLISHED") throw new GameError("Quiz is not published yet");
  const [insert, claim] = await db.batch([
    db.prepare("INSERT INTO GameRun (quizId, label, createdAt) VALUES (?, ?, ?)").bind(quizId, label?.trim() || null, now()),
    db.prepare(`UPDATE AppState SET activeRunId = last_insert_rowid() WHERE id = 1 AND NOT ${LIVE_GAME_ON_SCREEN}`),
    db.prepare(
      `DELETE FROM GameRun WHERE id = last_insert_rowid()
       AND NOT EXISTS (SELECT 1 FROM AppState WHERE id = 1 AND activeRunId = last_insert_rowid())`
    ),
  ]);
  if (!claim.meta.changes) {
    throw new GameError("Another game is already running — end it or exit to lobby first");
  }
  // Fresh phone join code per game; phones that already joined stay signed in.
  await rotateJoinCode(db);
  return insert.meta.last_row_id;
}

/** Points the screens at an existing ACTIVE run — refused while a different live game is on screen. */
export async function resumeRun(db: D1Database, runId: number): Promise<void> {
  const run = await getRun(db, runId);
  if (!run) throw new GameError("Game run not found");
  if (run.status !== "ACTIVE") throw new GameError("That game already ended");
  const res = await db
    .prepare(
      `UPDATE AppState SET activeRunId = ?1
       WHERE id = 1 AND (activeRunId = ?1 OR NOT ${LIVE_GAME_ON_SCREEN})`
    )
    .bind(runId)
    .run();
  if (!res.meta.changes) {
    throw new GameError("Another game is already running — end it or exit to lobby first");
  }
}

/** Ends the game. Keeps AppState pointing at the run so TV/phones show final standings. */
export async function endGame(db: D1Database, runId: number): Promise<void> {
  const res = await db
    .prepare(
      `UPDATE GameRun SET status = 'COMPLETED', endedAt = ?, activeRound = 'GAME_OVER',
              phase = 'BOARD', activeClueId = NULL
       WHERE id = ? AND status = 'ACTIVE'`
    )
    .bind(now(), runId)
    .run();
  if (!res.meta.changes) throw new GameError("Game already ended");
  // After the flip nothing can change the answers any more.
  const highlights = await computeHighlights(db, runId);
  await db.prepare("UPDATE GameRun SET highlights = ? WHERE id = ?").bind(JSON.stringify(highlights), runId).run();
}

/** Stop following any run (host returns to lobby; TV/phones show idle). */
export async function exitToLobby(db: D1Database): Promise<void> {
  await db.prepare("UPDATE AppState SET activeRunId = NULL WHERE id = 1").run();
}

// ---------------------------------------------------------------- board flow

export async function selectClue(db: D1Database, runId: number, clueId: string): Promise<void> {
  const run = await requireActiveRun(db, runId);
  requirePhase(run, "selectClue");
  const clue = await getClue(db, clueId);
  if (!clue) throw new GameError("Clue not found");
  if (clue.quizId !== run.quizId) throw new GameError("Clue belongs to a different quiz");
  if (clue.round !== run.activeRound) throw new GameError("Clue is not part of the current round");
  const played = await db
    .prepare("SELECT 1 AS x FROM PlayedClue WHERE runId = ? AND clueId = ?")
    .bind(runId, clueId)
    .first();
  if (played) throw new GameError("This clue has already been played");
  await transition(db, runId, "selectClue", isWagerClue(clue) ? "WAGERING" : "QUESTION", { activeClueId: clueId });
  await setJoinOverlay(db, false); // never let the join QR cover a question
}

export async function startFinalJeopardy(db: D1Database, runId: number): Promise<void> {
  const run = await requireActiveRun(db, runId);
  if (run.activeRound !== "FINAL_JEOPARDY") throw new GameError(`Not in the ${(await getSettings(db)).terms.finalRound} yet`);
  requirePhase(run, "startFinalRound");
  const finalClue = await db
    .prepare(
      `SELECT cl.id FROM Clue cl JOIN Category c ON c.id = cl.categoryId
       WHERE c.quizId = ? AND c.round = 'FINAL_JEOPARDY' ORDER BY cl.ord LIMIT 1`
    )
    .bind(run.quizId)
    .first<{ id: string }>();
  if (!finalClue) throw new GameError(`This quiz has no ${(await getSettings(db)).terms.finalRound} clue`);
  const played = await db
    .prepare("SELECT 1 AS x FROM PlayedClue WHERE runId = ? AND clueId = ?")
    .bind(runId, finalClue.id)
    .first();
  if (played) throw new GameError(`The ${(await getSettings(db)).terms.finalRound} has already been played — end the game`);
  await transition(db, runId, "startFinalRound", "WAGERING", { activeClueId: finalClue.id });
  await setJoinOverlay(db, false);
}

export async function revealQuestion(db: D1Database, runId: number): Promise<void> {
  const run = await requireActiveRun(db, runId);
  requirePhase(run, "revealQuestion");
  if (!run.activeClueId) throw new GameError("No active clue");
  await transition(db, runId, "revealQuestion", "QUESTION");
}

/**
 * Locks answering (QUESTION → JUDGING). Players who wagered but never answered
 * get a NO_ANSWER submission so the host must explicitly judge their wager.
 */
export async function lockSubmissions(db: D1Database, runId: number): Promise<void> {
  const run = await requireActiveRun(db, runId);
  requirePhase(run, "lockSubmissions");
  if (!run.activeClueId) throw new GameError("No active clue");
  // One atomic batch: the phase flip and the NO_ANSWER rows land together, so a
  // wagerer can never reach JUDGING without a row for the host to judge. The
  // insert is idempotent (NOT EXISTS), so a losing concurrent lock adds nothing.
  const [flip] = await db.batch([
    // Edge PHASE_EDGES.lockSubmissions: QUESTION → JUDGING.
    db
      .prepare("UPDATE GameRun SET phase = 'JUDGING' WHERE id = ? AND phase = 'QUESTION' AND status = 'ACTIVE' AND activeClueId = ?")
      .bind(runId, run.activeClueId),
    db
      .prepare(
        `INSERT INTO Submission (runId, clueId, playerId, status, answerText, submittedAt)
         SELECT w.runId, w.clueId, w.playerId, 'NO_ANSWER', NULL, ?3
         FROM Wager w
         WHERE w.runId = ?1 AND w.clueId = ?2
           AND EXISTS (SELECT 1 FROM GameRun r WHERE r.id = ?1 AND r.phase = 'JUDGING' AND r.activeClueId = ?2)
           AND NOT EXISTS (SELECT 1 FROM Submission s
                           WHERE s.runId = w.runId AND s.clueId = w.clueId AND s.playerId = w.playerId)`
      )
      .bind(runId, run.activeClueId, now()),
  ]);
  if (!flip.meta.changes) {
    throw new GameError(phaseRefusal("lockSubmissions", (await getRun(db, runId))?.phase));
  }
  await suggestVerdicts(db, runId, run.activeClueId);
}

/**
 * Starts the judges' table with the plainly right answers marked Correct. Only a
 * starting point: the host can change them, and scores apply only when the host says
 * so. Never touches an answer the host already judged.
 */
async function suggestVerdicts(db: D1Database, runId: number, clueId: string): Promise<void> {
  const clue = await getClue(db, clueId);
  if (!clue) return;
  const { results } = await db
    .prepare("SELECT id, answerText FROM Submission WHERE runId = ? AND clueId = ? AND status = 'ANSWERED' AND verdict IS NULL")
    .bind(runId, clueId)
    .all<{ id: number; answerText: string | null }>();
  const matches = results.filter((s) => matchesAnswer(s.answerText, clue.answer));
  if (!matches.length) return;
  await db.batch(
    matches.map((s) =>
      db
        .prepare(
          `UPDATE Submission SET verdict = 'CORRECT'
           WHERE id = ?3 AND runId = ?1 AND clueId = ?2 AND verdict IS NULL AND scoreDelta IS NULL AND ${STILL_JUDGING_SQL}`
        )
        .bind(runId, clueId, s.id)
    )
  );
}

const VERDICTS: readonly Verdict[] = ["CORRECT", "INCORRECT", "NO_SCORE", "CLEAR"];

/** Server actions take arbitrary arguments at runtime — never trust the TS type. */
function assertVerdict(verdict: unknown, allowed: readonly Verdict[] = VERDICTS): asserts verdict is Verdict {
  if (!allowed.includes(verdict as Verdict)) throw new GameError("Invalid verdict");
}

/** Matches only while the run is still JUDGING this clue (binds ?1 runId, ?2 clueId). */
const STILL_JUDGING_SQL = `EXISTS (SELECT 1 FROM GameRun r
  WHERE r.id = ?1 AND r.phase = 'JUDGING' AND r.status = 'ACTIVE' AND r.activeClueId = ?2)`;

export async function judgeSubmission(db: D1Database, runId: number, submissionId: number, verdict: Verdict): Promise<void> {
  assertVerdict(verdict);
  const run = await requireActiveRun(db, runId);
  if (run.phase !== JUDGE_PHASE || !run.activeClueId) throw new GameError(refusal("judge answers", run.phase));
  const res = await db
    .prepare(
      `UPDATE Submission SET verdict = ?3
       WHERE id = ?4 AND runId = ?1 AND clueId = ?2 AND status != 'SKIPPED' AND scoreDelta IS NULL
         AND ${STILL_JUDGING_SQL}`
    )
    .bind(runId, run.activeClueId, verdict === "CLEAR" ? null : verdict, submissionId)
    .run();
  if (!res.meta.changes) throw new GameError("Submission not found for the active clue (or already finalized)");
}

/**
 * Gives every not-yet-judged answer on the active clue the same verdict — the
 * host picks the winner(s), then marks the rest INCORRECT or NO_SCORE in one go.
 * Returns how many answers it judged.
 */
export async function judgeRemaining(db: D1Database, runId: number, verdict: "INCORRECT" | "NO_SCORE"): Promise<number> {
  assertVerdict(verdict, ["INCORRECT", "NO_SCORE"]);
  const run = await requireActiveRun(db, runId);
  if (run.phase !== JUDGE_PHASE || !run.activeClueId) throw new GameError(refusal("judge answers", run.phase));
  const res = await db
    .prepare(
      `UPDATE Submission SET verdict = ?3
       WHERE runId = ?1 AND clueId = ?2 AND status != 'SKIPPED' AND verdict IS NULL AND scoreDelta IS NULL
         AND ${STILL_JUDGING_SQL}`
    )
    .bind(runId, run.activeClueId, verdict)
    .run();
  return res.meta.changes;
}

/** Matches only while the run is still showing this clue's result (binds ?1 runId, ?2 clueId). */
const STILL_RESULT_SQL = `EXISTS (SELECT 1 FROM GameRun r
  WHERE r.id = ?1 AND r.phase = 'RESULT' AND r.status = 'ACTIVE' AND r.activeClueId = ?2)`;

/**
 * Sets every answer's scoreDelta on a clue from the verdicts as they stand inside
 * the batch. Shared by finalizeClue and fixVerdict, so a corrected clue scores
 * exactly as if it had been judged that way the first time.
 */
function scoreAnswers(db: D1Database, runId: number, clue: ClueRow, onlyIf = "1"): D1PreparedStatement {
  // Wager clues stake the player's wager (missing = 0); regular clues the value.
  const wagered = isWagerClue(clue);
  const stake = wagered
    ? `COALESCE((SELECT w.amount FROM Wager w
                 WHERE w.runId = Submission.runId AND w.clueId = Submission.clueId AND w.playerId = Submission.playerId), 0)`
    : "?3";
  // One winner per clue: a Correct answer scores 0 when another Correct answer was
  // submitted earlier (ties: the lower row id). The rule can't change mid-clue (setQuizRule).
  const beaten = oneWinner(clue.rules, clue.round === "FINAL_JEOPARDY")
    ? `EXISTS (SELECT 1 FROM Submission e
               WHERE e.runId = Submission.runId AND e.clueId = Submission.clueId
                 AND e.verdict = 'CORRECT' AND e.status != 'SKIPPED'
                 AND (e.submittedAt < Submission.submittedAt OR (e.submittedAt = Submission.submittedAt AND e.id < Submission.id)))`
    : "0";
  return db
    .prepare(
      `UPDATE Submission SET scoreDelta = CASE
         WHEN status = 'SKIPPED' THEN 0
         WHEN verdict = 'CORRECT' AND ${beaten} THEN 0
         WHEN verdict = 'CORRECT' THEN ${stake}
         WHEN verdict = 'INCORRECT' THEN -(${stake})
         ELSE 0 END
       WHERE runId = ?1 AND clueId = ?2 AND ${onlyIf}`
    )
    .bind(...(wagered ? [runId, clue.id] : [runId, clue.id, clue.value ?? 0]));
}

/** Adds a clue's recorded deltas to the players' scores, or takes them back out ("-"). */
function addDeltasToScores(db: D1Database, runId: number, clueId: string, sign: "+" | "-", onlyIf = "1"): D1PreparedStatement {
  return db
    .prepare(
      `UPDATE Player SET score = score ${sign} (
         SELECT s.scoreDelta FROM Submission s WHERE s.runId = ?1 AND s.clueId = ?2 AND s.playerId = Player.id)
       WHERE runId = ?1
         AND id IN (SELECT s.playerId FROM Submission s WHERE s.runId = ?1 AND s.clueId = ?2 AND s.scoreDelta != 0)
         AND ${onlyIf}`
    )
    .bind(runId, clueId);
}

/**
 * Applies scores for the active clue and moves JUDGING → RESULT.
 * Stakes: regular clue = clue value; Daily Double / Final Jeopardy = the
 * player's wager (missing wager = 0). CORRECT = +stake, INCORRECT = −stake,
 * NO_SCORE / unjudged / player-skipped = 0.
 *
 * Everything — PlayedClue marker, phase flip, scores, audit trail — is ONE atomic
 * D1 batch, so the run can never reach RESULT without its scores (or vice versa).
 * The PlayedClue insert leads the batch as the guard, because an UPDATE matching
 * zero rows does not abort a batch but a constraint violation rolls it all back:
 *   - its clueId comes from a subquery that is NULL unless the run is still
 *     JUDGING this clue → NOT NULL violation (game ended / moved on meanwhile)
 *   - its (runId, clueId) primary key rejects a second finalize → UNIQUE violation
 * So scores apply exactly once.
 */
export async function finalizeClue(db: D1Database, runId: number): Promise<void> {
  const run = await requireActiveRun(db, runId);
  requirePhase(run, "finalizeClue");
  if (!run.activeClueId) throw new GameError("No active clue");
  const clue = await getClue(db, run.activeClueId);
  if (!clue) throw new GameError("Active clue not found");

  // Friendly early refusal; the guard below re-checks it atomically.
  const unjudged = await countUnjudged(db, runId, clue.id);
  if (unjudged > 0) {
    throw new GameError(`${unjudged} answer${unjudged === 1 ? "" : "s"} still need${unjudged === 1 ? "s" : ""} a verdict`);
  }

  const statements = [
    // Guard: clueId is NULL (→ NOT NULL violation, whole batch rolls back) unless
    // the run is still JUDGING this clue AND every non-skipped answer has a verdict.
    db
      .prepare(
        `INSERT INTO PlayedClue (runId, clueId, playedAt) VALUES (?1,
           (SELECT activeClueId FROM GameRun
            WHERE id = ?1 AND phase = 'JUDGING' AND status = 'ACTIVE' AND activeClueId = ?2
              AND NOT EXISTS (${UNJUDGED_SQL})),
           ?3)`
      )
      .bind(runId, clue.id, now()),
    // Edge PHASE_EDGES.finalizeClue: JUDGING → RESULT.
    db.prepare("UPDATE GameRun SET phase = 'RESULT' WHERE id = ? AND phase = 'JUDGING'").bind(runId),
    // Scores come from the verdicts as they are INSIDE this transaction — never
    // from an earlier read a concurrent judge call could have made stale.
    scoreAnswers(db, runId, clue),
    addDeltasToScores(db, runId, clue.id, "+"),
  ];
  try {
    await db.batch(statements);
  } catch (err) {
    if (isConstraintViolation(err)) {
      const left = await countUnjudged(db, runId, clue.id);
      throw new GameError(
        left > 0
          ? `${left} answer${left === 1 ? "" : "s"} still need${left === 1 ? "s" : ""} a verdict`
          : phaseRefusal("finalizeClue", (await getRun(db, runId))?.phase)
      );
    }
    throw err;
  }
}

/**
 * Corrects one verdict after scores were applied, while the clue's result is still
 * showing, and re-scores the whole clue (under the one-winner rule another player's
 * points can change too). One atomic batch: take the clue's old points back out,
 * change the verdict, score again, add the new points. Working in deltas keeps
 * manual score adjustments. Every statement carries the same condition, and nothing
 * can change it between statements of a batch, so they all apply or none does.
 */
export async function fixVerdict(db: D1Database, runId: number, submissionId: number, verdict: JudgeVerdict): Promise<void> {
  assertVerdict(verdict, ["CORRECT", "INCORRECT", "NO_SCORE"]);
  const run = await requireActiveRun(db, runId);
  if (run.phase !== FIX_VERDICT_PHASE || !run.activeClueId) throw new GameError(refusal("fix a verdict", run.phase));
  const clue = await getClue(db, run.activeClueId);
  if (!clue) throw new GameError("Active clue not found");
  const [, change] = await db.batch([
    addDeltasToScores(db, runId, clue.id, "-", STILL_RESULT_SQL),
    db
      .prepare(
        `UPDATE Submission SET verdict = ?3
         WHERE id = ?4 AND runId = ?1 AND clueId = ?2 AND status != 'SKIPPED' AND ${STILL_RESULT_SQL}`
      )
      .bind(runId, clue.id, verdict, submissionId),
    scoreAnswers(db, runId, clue, STILL_RESULT_SQL),
    addDeltasToScores(db, runId, clue.id, "+", STILL_RESULT_SQL),
  ]);
  if (!change.meta.changes) {
    const phase = (await getRun(db, runId))?.phase;
    throw new GameError(
      phase === FIX_VERDICT_PHASE ? "That answer can't be re-judged on this clue" : refusal("fix a verdict", phase)
    );
  }
}

/** Non-skipped answers on a clue that have no verdict yet (binds ?1 runId, ?2 clueId). */
const UNJUDGED_SQL = `SELECT 1 FROM Submission u
  WHERE u.runId = ?1 AND u.clueId = ?2 AND u.status != 'SKIPPED' AND u.verdict IS NULL`;

async function countUnjudged(db: D1Database, runId: number, clueId: string): Promise<number> {
  const row = await db
    .prepare(`SELECT COUNT(*) AS n FROM (${UNJUDGED_SQL})`)
    .bind(runId, clueId)
    .first<{ n: number }>();
  return row?.n ?? 0;
}

export async function returnToBoard(db: D1Database, runId: number): Promise<void> {
  await transition(db, runId, "returnToBoard", "BOARD", { activeClueId: null });
}

export async function countUnplayed(db: D1Database, run: RunRow): Promise<number> {
  if (run.activeRound === "GAME_OVER") return 0;
  const row = await db
    .prepare(
      `SELECT COUNT(*) AS n FROM Clue cl JOIN Category c ON c.id = cl.categoryId
       WHERE c.quizId = ? AND c.round = ?
         AND NOT EXISTS (SELECT 1 FROM PlayedClue p WHERE p.runId = ? AND p.clueId = cl.id)`
    )
    .bind(run.quizId, run.activeRound, run.id)
    .first<{ n: number }>();
  return row?.n ?? 0;
}

export async function advanceRound(db: D1Database, runId: number, force = false): Promise<RoundKey> {
  const run = await requireActiveRun(db, runId);
  requirePhase(run, "advanceRound");
  const next = nextRound(run.activeRound);
  if (!next) throw new GameError("The game is already over");
  if (!force) {
    const unplayed = await countUnplayed(db, run);
    if (unplayed > 0) {
      throw new GameError(`${unplayed} clue(s) still unplayed this round — pass force=true to end the round early`);
    }
  }
  if (next === "GAME_OVER") {
    await endGame(db, runId);
    return "GAME_OVER";
  }
  const res = await db
    .prepare(
      `UPDATE GameRun SET activeRound = ?, activeClueId = NULL, phase = 'BOARD'
       WHERE id = ? AND activeRound = ? AND phase = 'BOARD' AND status = 'ACTIVE'`
    )
    .bind(next, runId, run.activeRound)
    .run();
  if (!res.meta.changes) throw new GameError("Round already advanced");
  return next;
}

/**
 * Changes one of the quiz's rules (Daily Doubles, one winner per clue, countdown). Refused
 * while ANY active run of the quiz — on screen or paused in the lobby — has a clue
 * in flight, so how a clue scores (wagered or face value, one winner or several)
 * never changes between selectClue and finalizeClue. The check sits inside the
 * UPDATE, so it can't race a selectClue.
 */
export async function setQuizRule<R extends keyof QuizRules>(db: D1Database, quizId: string, rule: R, value: QuizRules[R]): Promise<void> {
  // Server actions take arbitrary arguments at runtime — never trust the TS type.
  const valid =
    rule === "answerSeconds"
      ? ANSWER_SECONDS.includes(value as number)
      : (rule === "dailyDoubles" || rule === "firstCorrectWins") && typeof value === "boolean";
  if (!valid) throw new GameError("Invalid setting");
  const quiz = await db.prepare("SELECT rules FROM Quiz WHERE id = ?").bind(quizId).first<{ rules: string }>();
  if (!quiz) throw new GameError("Quiz not found");
  const rules: QuizRules = { ...resolveRules(quiz.rules), [rule]: value };
  const res = await db
    .prepare(
      `UPDATE Quiz SET rules = ?1, updatedAt = ?2 WHERE id = ?3
         AND NOT EXISTS (SELECT 1 FROM GameRun r WHERE r.quizId = ?3 AND r.status = 'ACTIVE' AND r.activeClueId IS NOT NULL)`
    )
    .bind(JSON.stringify(rules), now(), quizId)
    .run();
  if (!res.meta.changes) {
    const { terms } = await getSettings(db);
    const name = rule === "dailyDoubles" ? `${terms.wagerClue} rule` : rule === "answerSeconds" ? "countdown" : "one-winner rule";
    throw new GameError(`Finish the clue in progress (in this or a paused game) before changing the ${name}`);
  }
}

/** Host toggle: when off, Daily Double clues play as regular clues (no wager, face value). */
export async function setDailyDoubles(db: D1Database, quizId: string, enabled: boolean): Promise<void> {
  await setQuizRule(db, quizId, "dailyDoubles", enabled);
}

/** Host toggle: one winner per clue (the first Correct answer) or every Correct answer scores. */
export async function setFirstCorrectWins(db: D1Database, quizId: string, enabled: boolean): Promise<void> {
  await setQuizRule(db, quizId, "firstCorrectWins", enabled);
}

/** Host choice: a countdown while phones answer (0 = off). */
export async function setAnswerSeconds(db: D1Database, quizId: string, seconds: number): Promise<void> {
  await setQuizRule(db, quizId, "answerSeconds", seconds);
}

/** Host toggle: full-screen join QR on the TV (shown during BOARD; cleared when a clue is picked). */
export async function setJoinOverlay(db: D1Database, show: boolean): Promise<void> {
  await db.prepare("UPDATE AppState SET joinOverlay = ? WHERE id = 1").bind(show ? 1 : 0).run();
}

export async function adjustScore(db: D1Database, runId: number, playerId: number, delta: number): Promise<void> {
  if (!Number.isInteger(delta)) throw new GameError("Adjustment must be a whole number");
  const res = await db
    .prepare("UPDATE Player SET score = score + ? WHERE id = ? AND runId = ?")
    .bind(delta, playerId, runId)
    .run();
  if (!res.meta.changes) throw new GameError("Player not found in this game");
}

// ---------------------------------------------------------------- player flow

export async function joinRun(
  db: D1Database,
  name: string
): Promise<{ playerId: number; runId: number; deviceNonce: string }> {
  const trimmed = name.trim();
  if (!trimmed) throw new GameError("Enter a name to join");
  if (trimmed.length > 24) throw new GameError("Name too long (24 characters max)");
  const runId = await getFollowedRunId(db);
  if (!runId) throw new GameError("No game is running yet — ask the host to start one");
  const run = await getRun(db, runId);
  if (!run || run.status !== "ACTIVE") throw new GameError("The current game has ended");
  // Names match ignoring case ("maya" is Maya: phones capitalize differently) and
  // keep the spelling they first joined with.
  // Rejoin-by-name: same name in the same run returns the existing player (phone
  // swap friendly) — and moves it to THIS device: the fresh deviceNonce signs the
  // previous phone out (it's told it's playing elsewhere), so a takeover shows.
  const deviceNonce = newDeviceNonce();
  const row = await db
    .prepare(
      `INSERT INTO Player (runId, name, createdAt, deviceNonce)
       VALUES (?1, COALESCE((SELECT name FROM Player WHERE runId = ?1 AND name = ?2 COLLATE NOCASE
                             ORDER BY name = ?2 DESC, id LIMIT 1), ?2), ?3, ?4)
       ON CONFLICT (runId, name) DO UPDATE SET deviceNonce = excluded.deviceNonce
       RETURNING id`
    )
    .bind(runId, trimmed, now(), deviceNonce)
    .first<{ id: number }>();
  if (!row) throw new GameError("Failed to join the game");
  return { playerId: row.id, runId, deviceNonce };
}

async function requirePlayerInRun(db: D1Database, runId: number, playerId: number): Promise<{ id: number; score: number }> {
  const player = await db
    .prepare("SELECT id, score FROM Player WHERE id = ? AND runId = ?")
    .bind(playerId, runId)
    .first<{ id: number; score: number }>();
  if (!player) throw new GameError("Player not found in this game — rejoin from the login screen");
  return player;
}

export async function maxWagerFor(db: D1Database, run: RunRow, clue: ClueRow, playerScore: number): Promise<number> {
  if (clue.round === "FINAL_JEOPARDY") return Math.max(0, playerScore);
  const top = await db
    .prepare(
      `SELECT MAX(cl.value) AS top FROM Clue cl JOIN Category c ON c.id = cl.categoryId
       WHERE c.quizId = ? AND c.round = ?`
    )
    .bind(run.quizId, clue.round)
    .first<{ top: number | null }>();
  return Math.max(playerScore, top?.top ?? 0);
}

export async function submitWager(db: D1Database, runId: number, playerId: number, clueId: string, amount: number): Promise<void> {
  const run = await requireActiveRun(db, runId);
  if (run.phase !== PLAYER_WRITE_PHASE.wager) throw new GameError("Wagering is closed");
  if (run.activeClueId !== clueId) throw new GameError("That clue is not active");
  const player = await requirePlayerInRun(db, runId, playerId);
  const clue = await getClue(db, clueId);
  if (!clue) throw new GameError("Clue not found");
  if (!isWagerClue(clue)) throw new GameError("This clue does not take wagers");
  if (!Number.isInteger(amount) || amount < 0) throw new GameError("Wager must be a whole number ≥ 0");
  const max = await maxWagerFor(db, run, clue, player.score);
  if (amount > max) throw new GameError(`Wager cannot exceed $${max.toLocaleString()}`);
  const res = await db
    .prepare(
      `INSERT INTO Wager (runId, clueId, playerId, amount)
       SELECT ?1, ?2, ?3, ?4 WHERE ${STILL_IN_PHASE}
       ON CONFLICT (runId, clueId, playerId) DO UPDATE SET amount = excluded.amount`
    )
    .bind(runId, clueId, playerId, amount, PLAYER_WRITE_PHASE.wager)
    .run();
  if (!res.meta.changes) throw new GameError("Wagering is closed");
}

/**
 * Player writes re-check the phase INSIDE the statement: the checks above run a
 * few round trips earlier, and the host may lock / reveal in between. Binds:
 * ?1 runId, ?2 clueId, ?5 expected phase.
 */
const STILL_IN_PHASE = `EXISTS (SELECT 1 FROM GameRun
  WHERE id = ?1 AND phase = ?5 AND activeClueId = ?2 AND status = 'ACTIVE')`;

/** Inserts a player's ANSWERED/SKIPPED row only while the clue is still in QUESTION. */
async function insertPlayerSubmission(
  db: D1Database,
  runId: number,
  playerId: number,
  clueId: string,
  status: "ANSWERED" | "SKIPPED",
  answerText: string | null
): Promise<void> {
  let res: D1Result;
  try {
    res = await db
      .prepare(
        `INSERT INTO Submission (runId, clueId, playerId, status, answerText, submittedAt)
         SELECT ?1, ?2, ?3, ?4, ?6, ?7 WHERE ${STILL_IN_PHASE}`
      )
      .bind(runId, clueId, playerId, status, PLAYER_WRITE_PHASE.answer, answerText, now())
      .run();
  } catch (err) {
    if (isUniqueViolation(err)) throw new GameError("You already answered or skipped this clue");
    throw err;
  }
  if (!res.meta.changes) throw new GameError("Too late — answers are locked");
}

export async function submitAnswer(db: D1Database, runId: number, playerId: number, clueId: string, answerText: string): Promise<void> {
  const run = await requireActiveRun(db, runId);
  if (run.phase !== PLAYER_WRITE_PHASE.answer) throw new GameError("Answers are locked");
  if (run.activeClueId !== clueId) throw new GameError("That clue is not active");
  const text = answerText.trim();
  if (!text) throw new GameError("Answer cannot be empty");
  if (text.length > 500) throw new GameError("Answer too long");
  await requirePlayerInRun(db, runId, playerId);
  await insertPlayerSubmission(db, runId, playerId, clueId, "ANSWERED", text);
}

export async function skipClue(db: D1Database, runId: number, playerId: number, clueId: string): Promise<void> {
  const run = await requireActiveRun(db, runId);
  if (run.phase !== PLAYER_WRITE_PHASE.skip) throw new GameError("Skipping is closed");
  if (run.activeClueId !== clueId) throw new GameError("That clue is not active");
  const clue = await getClue(db, clueId);
  if (!clue) throw new GameError("Clue not found");
  if (isWagerClue(clue)) throw new GameError("You can't skip a wager clue");
  await requirePlayerInRun(db, runId, playerId);
  await insertPlayerSubmission(db, runId, playerId, clueId, "SKIPPED", null);
}
