// Looking back at finished games: podium highlights, the clue-by-clue recap and the
// all-time leaderboard. Read on page load (or once, when a game ends), never polled.
import { clueImageUrl } from "./clue-image";
import type { Highlight, JudgeVerdict, RoundKey, SubmissionStatus } from "./types";

// ------------------------------------------------------------ highlights

export type ScoredAnswer = {
  playerName: string;
  verdict: JudgeVerdict | null;
  scoreDelta: number | null;
  wager: number | null;
};

/** Everyone holding the best value, or nothing when nobody got above zero. */
function best(kind: Highlight["kind"], values: Map<string, number>): Highlight[] {
  const value = Math.max(0, ...values.values());
  if (value === 0) return [];
  return [{ kind, value, names: [...values].filter(([, v]) => v === value).map(([name]) => name).sort() }];
}

/** Pure: a game's answers, in the order its clues were played. Ties share a highlight. */
export function highlightsFrom(answers: ScoredAnswer[]): Highlight[] {
  const right = new Map<string, number>();
  const wagerWon = new Map<string, number>();
  const running = new Map<string, number>();
  const lowest = new Map<string, number>();
  for (const a of answers) {
    const delta = a.scoreDelta ?? 0;
    if (a.verdict === "CORRECT") right.set(a.playerName, (right.get(a.playerName) ?? 0) + 1);
    if (a.wager !== null && delta > 0) wagerWon.set(a.playerName, Math.max(wagerWon.get(a.playerName) ?? 0, delta));
    const score = (running.get(a.playerName) ?? 0) + delta;
    running.set(a.playerName, score);
    lowest.set(a.playerName, Math.min(lowest.get(a.playerName) ?? 0, score));
  }
  // A comeback starts below zero: how far a player climbed from their lowest point.
  const climb = new Map([...lowest].filter(([, low]) => low < 0).map(([name, low]) => [name, running.get(name)! - low]));
  return [...best("MOST_RIGHT", right), ...best("BIGGEST_WAGER", wagerWon), ...best("COMEBACK", climb)];
}

export async function computeHighlights(db: D1Database, runId: number): Promise<Highlight[]> {
  const { results } = await db
    .prepare(
      `SELECT p.name AS playerName, s.verdict, s.scoreDelta, w.amount AS wager
       FROM Submission s
       JOIN PlayedClue pc ON pc.runId = s.runId AND pc.clueId = s.clueId
       JOIN Player p ON p.id = s.playerId
       LEFT JOIN Wager w ON w.runId = s.runId AND w.clueId = s.clueId AND w.playerId = s.playerId
       WHERE s.runId = ?
       ORDER BY pc.playedAt, pc.rowid, s.id`
    )
    .bind(runId)
    .all<ScoredAnswer>();
  return highlightsFrom(results);
}

export function parseHighlights(raw: string | null | undefined): Highlight[] | null {
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as Highlight[]) : null;
  } catch {
    return null;
  }
}

// ------------------------------------------------------------ recap

export type RecapAnswer = {
  playerName: string;
  status: SubmissionStatus;
  answerText: string | null;
  verdict: JudgeVerdict | null;
  scoreDelta: number | null;
  wager: number | null;
};

export type RecapClue = {
  id: string;
  round: Exclude<RoundKey, "GAME_OVER">;
  categoryName: string;
  value: number | null;
  question: string;
  answer: string;
  imageUrl: string | null;
  answers: RecapAnswer[];
};

export type Recap = {
  runId: number;
  quizTitle: string;
  label: string | null;
  endedAt: number | null;
  players: { name: string; score: number }[];
  highlights: Highlight[];
  /** Played clues only, in the order they were played: the rest can still be used in a replay. */
  clues: RecapClue[];
  /** Played clues whose text is gone because the quiz was rewritten since. */
  missingClues: number;
};

/** The run a host's plain /recap means: the finished game on screen, else the latest one. */
export async function latestFinishedRunId(db: D1Database): Promise<number | null> {
  const row = await db
    .prepare(
      `SELECT id FROM GameRun WHERE status = 'COMPLETED'
       ORDER BY id = (SELECT activeRunId FROM AppState WHERE id = 1) DESC, endedAt DESC LIMIT 1`
    )
    .first<{ id: number }>();
  return row?.id ?? null;
}

/** Null unless the game is over: a recap holds every answer. */
export async function getRecap(db: D1Database, runId: number): Promise<Recap | null> {
  const run = await db
    .prepare(
      `SELECT r.id, r.label, r.endedAt, q.title FROM GameRun r JOIN Quiz q ON q.id = r.quizId
       WHERE r.id = ? AND r.status = 'COMPLETED'`
    )
    .bind(runId)
    .first<{ id: number; label: string | null; endedAt: number | null; title: string }>();
  if (!run) return null;
  const [playersRes, cluesRes, answersRes] = await db.batch([
    db.prepare("SELECT name, score FROM Player WHERE runId = ? ORDER BY score DESC, name").bind(runId),
    db
      .prepare(
        `SELECT pc.clueId AS id, c.round, c.name AS categoryName, cl.value, cl.question, cl.answer,
                (SELECT i.updatedAt FROM ClueImage i WHERE i.clueId = cl.id) AS imageAt
         FROM PlayedClue pc LEFT JOIN Clue cl ON cl.id = pc.clueId LEFT JOIN Category c ON c.id = cl.categoryId
         WHERE pc.runId = ? ORDER BY pc.playedAt, pc.rowid`
      )
      .bind(runId),
    db
      .prepare(
        `SELECT s.clueId, p.name AS playerName, s.status, s.answerText, s.verdict, s.scoreDelta, w.amount AS wager
         FROM Submission s JOIN Player p ON p.id = s.playerId
         LEFT JOIN Wager w ON w.runId = s.runId AND w.clueId = s.clueId AND w.playerId = s.playerId
         WHERE s.runId = ? ORDER BY s.submittedAt, s.id`
      )
      .bind(runId),
  ]);
  const answers = Map.groupBy(answersRes.results as (RecapAnswer & { clueId: string })[], (a) => a.clueId);
  const played = cluesRes.results as (Omit<RecapClue, "answers" | "question" | "imageUrl"> & { question: string | null; imageAt: number | null })[];
  const clues = played
    .filter((c): c is typeof c & { question: string } => c.question !== null)
    .map((c) => ({ ...c, imageUrl: clueImageUrl(c.id, c.imageAt), answers: answers.get(c.id) ?? [] }));
  return {
    runId,
    quizTitle: run.title,
    label: run.label,
    endedAt: run.endedAt,
    players: playersRes.results as Recap["players"],
    highlights: await computeHighlights(db, runId),
    clues,
    missingClues: played.length - clues.length,
  };
}

// ------------------------------------------------------------ leaderboard

export type LeaderboardRow = { name: string; games: number; wins: number; total: number; best: number };

/**
 * Wins and totals by name over every finished game. There are no accounts, so a name
 * IS the player ("maya" and "Maya" are one; the latest spelling shows). The top score
 * wins, ties included, but only against someone.
 */
export async function getLeaderboard(db: D1Database): Promise<LeaderboardRow[]> {
  const { results } = await db
    .prepare(
      `SELECT p.name, p.score,
              p.score = MAX(p.score) OVER (PARTITION BY p.runId) AND COUNT(*) OVER (PARTITION BY p.runId) > 1 AS won
       FROM Player p JOIN GameRun r ON r.id = p.runId
       WHERE r.status = 'COMPLETED' AND EXISTS (SELECT 1 FROM PlayedClue pc WHERE pc.runId = r.id)
       ORDER BY p.id`
    )
    .all<{ name: string; score: number; won: number }>();
  const rows = new Map<string, LeaderboardRow>();
  for (const { name, score, won } of results) {
    const row = rows.get(name.toLowerCase()) ?? { name, games: 0, wins: 0, total: 0, best: score };
    rows.set(name.toLowerCase(), {
      name,
      games: row.games + 1,
      wins: row.wins + (won ? 1 : 0),
      total: row.total + score,
      best: Math.max(row.best, score),
    });
  }
  return [...rows.values()].sort((a, b) => b.wins - a.wins || b.total - a.total || a.name.localeCompare(b.name));
}
