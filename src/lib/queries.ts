// Read-side payload builders. Each client view polls exactly ONE endpoint that
// calls exactly ONE of these, keeping request counts and CPU inside Workers
// free-tier limits. All reads for a payload go out in a single D1 batch.
import { resolveRules, resolveTheme } from "./theme";
import { clueImageUrl } from "./clue-image";
import { parseHighlights } from "./recap";
import { beatenBy, oneWinner, timeLeftMs } from "./scoring";
import { getFollowedRunId, type RunRow } from "./game";
import type {
  ActiveCluePublic,
  BoardCategory,
  BoardPayload,
  HostLobby,
  HostPayload,
  HostSubmission,
  JudgeVerdict,
  PastRun,
  PlayPayload,
  PlayerPublic,
  QuizPublic,
  QuizRules,
  ResultRow,
  RunPublic,
} from "./types";

type QuizRow = {
  id: string;
  title: string;
  description: string | null;
  status: QuizPublic["status"];
  theme: string;
  rules: string;
};

type ClueJoinRow = {
  id: string;
  categoryId: string;
  categoryName: string;
  question: string;
  answer: string;
  value: number | null;
  isDailyDouble: number;
  round: string;
  imageAt: number | null;
};

const toRunPublic = (run: RunRow): RunPublic => ({
  id: run.id,
  quizId: run.quizId,
  label: run.label,
  status: run.status,
  activeRound: run.activeRound,
  phase: run.phase,
  activeClueId: run.activeClueId,
  createdAt: run.createdAt,
  endedAt: run.endedAt,
});

const toQuizPublic = (quiz: QuizRow): QuizPublic => ({
  id: quiz.id,
  title: quiz.title,
  description: quiz.description,
  status: quiz.status,
  theme: resolveTheme(quiz.theme),
  rules: resolveRules(quiz.rules),
});

async function getFollowedRunWithQuiz(db: D1Database): Promise<{ run: RunRow; quiz: QuizRow } | null> {
  const row = await db
    .prepare(
      `SELECT r.id, r.quizId, r.label, r.status, r.activeRound, r.phase, r.activeClueId, r.createdAt, r.endedAt, r.questionOpenedAt, r.highlights,
              q.title AS q_title, q.description AS q_description, q.status AS q_status, q.theme AS q_theme, q.rules AS q_rules
       FROM GameRun r JOIN Quiz q ON q.id = r.quizId
       WHERE r.id = (SELECT activeRunId FROM AppState WHERE id = 1)`
    )
    .first<RunRow & { q_title: string; q_description: string | null; q_status: QuizPublic["status"]; q_theme: string; q_rules: string }>();
  if (!row) return null;
  const { q_title, q_description, q_status, q_theme, q_rules, ...run } = row;
  return {
    run: run as RunRow,
    quiz: { id: run.quizId, title: q_title, description: q_description, status: q_status, theme: q_theme, rules: q_rules },
  };
}

function shapeClue(clue: ClueJoinRow, phase: string, redact: boolean, rules: QuizRules): ActiveCluePublic {
  const questionVisible = !redact || phase === "QUESTION" || phase === "JUDGING" || phase === "RESULT";
  return {
    id: clue.id,
    categoryId: clue.categoryId,
    categoryName: clue.categoryName,
    question: questionVisible ? clue.question : null,
    value: clue.value,
    // With Daily Doubles disabled the clue IS a regular clue — every view keys off this flag.
    isDailyDouble: !!clue.isDailyDouble && rules.dailyDoubles,
    isFinal: clue.round === "FINAL_JEOPARDY",
    imageUrl: questionVisible ? clueImageUrl(clue.id, clue.imageAt) : null,
  };
}

function groupCategories(rows: {
  catId: string;
  catName: string;
  catDescription: string | null;
  catOrd: number;
  id: string;
  value: number | null;
  isDailyDouble: number;
  ord: number;
  isPlayed: number;
}[], rules: QuizRules): BoardCategory[] {
  const map = new Map<string, BoardCategory>();
  for (const row of rows) {
    let cat = map.get(row.catId);
    if (!cat) {
      cat = { id: row.catId, name: row.catName, description: row.catDescription, ord: row.catOrd, clues: [] };
      map.set(row.catId, cat);
    }
    cat.clues.push({
      id: row.id,
      value: row.value,
      isDailyDouble: !!row.isDailyDouble && rules.dailyDoubles,
      ord: row.ord,
      isPlayed: !!row.isPlayed,
    });
  }
  return [...map.values()].sort((a, b) => a.ord - b.ord);
}

const EMPTY_BOARD: BoardPayload = {
  run: null,
  quiz: null,
  categories: [],
  activeClue: null,
  revealAnswer: null,
  players: [],
  answeredCount: 0,
  results: null,
  joinCode: null,
  joinOverlay: false,
  timeLeftMs: null,
  highlights: null,
};

async function buildShared(db: D1Database) {
  const followed = await getFollowedRunWithQuiz(db);
  if (!followed) return null;
  const { run, quiz } = followed;

  const boardRound = run.activeRound === "GAME_OVER" ? null : run.activeRound;
  const statements = [
    db
      .prepare(
        `SELECT c.id AS catId, c.name AS catName, c.description AS catDescription, c.ord AS catOrd,
                cl.id, cl.value, cl.isDailyDouble, cl.ord,
                EXISTS (SELECT 1 FROM PlayedClue p WHERE p.runId = ?1 AND p.clueId = cl.id) AS isPlayed
         FROM Category c JOIN Clue cl ON cl.categoryId = c.id
         WHERE c.quizId = ?2 AND c.round = ?3
         ORDER BY c.ord, cl.ord`
      )
      .bind(run.id, run.quizId, boardRound ?? "JEOPARDY"),
    db.prepare("SELECT id, name, score FROM Player WHERE runId = ? ORDER BY score DESC, name").bind(run.id),
    db
      .prepare(
        `SELECT cl.id, cl.categoryId, cl.question, cl.answer, cl.value, cl.isDailyDouble,
                c.name AS categoryName, c.round AS round,
                (SELECT i.updatedAt FROM ClueImage i WHERE i.clueId = cl.id) AS imageAt
         FROM Clue cl JOIN Category c ON c.id = cl.categoryId WHERE cl.id = ?`
      )
      .bind(run.activeClueId ?? "__none__"),
    db
      .prepare(
        `SELECT s.id, s.playerId, p.name AS playerName, s.status, s.answerText, s.verdict, s.scoreDelta, s.submittedAt,
                w.amount AS wager
         FROM Submission s
         JOIN Player p ON p.id = s.playerId
         LEFT JOIN Wager w ON w.runId = s.runId AND w.clueId = s.clueId AND w.playerId = s.playerId
         WHERE s.runId = ?1 AND s.clueId = ?2
         ORDER BY s.submittedAt, s.id`
      )
      .bind(run.id, run.activeClueId ?? "__none__"),
    db.prepare("SELECT COUNT(*) AS n FROM Wager WHERE runId = ?1 AND clueId = ?2").bind(run.id, run.activeClueId ?? "__none__"),
    db.prepare("SELECT a.joinCode, s.joinOverlay FROM AuthState a, AppState s WHERE a.id = 1 AND s.id = 1"),
  ];
  const [cellsRes, playersRes, clueRes, subsRes, wagerCountRes, authRes] = await db.batch(statements);

  const rules = resolveRules(quiz.rules);
  const categories = boardRound ? groupCategories(cellsRes.results as Parameters<typeof groupCategories>[0], rules) : [];
  const players = playersRes.results as PlayerPublic[];
  const clueRow = (clueRes.results[0] as ClueJoinRow | undefined) ?? null;
  // Who a faster Correct answer beat (one-winner rule) — the same order finalizeClue scores by.
  const rawSubs = subsRes.results as Omit<HostSubmission, "beatenBy">[];
  const beaten = beatenBy(rawSubs, !!clueRow && oneWinner(rules, clueRow.round === "FINAL_JEOPARDY"));
  const submissions: HostSubmission[] = rawSubs.map((s) => ({ ...s, beatenBy: beaten.get(s.id) ?? null }));
  const wagerCount = (wagerCountRes.results[0] as { n: number } | undefined)?.n ?? 0;
  // Joining only makes sense while the game is live.
  const joinRow = authRes.results[0] as { joinCode: string | null; joinOverlay: number } | undefined;
  const joinCode = run.status === "ACTIVE" ? (joinRow?.joinCode ?? null) : null;
  const joinOverlay = !!joinCode && !!joinRow?.joinOverlay;

  return { run, quiz, rules, categories, players, clueRow, submissions, wagerCount, joinCode, joinOverlay };
}

function resultsFromSubmissions(submissions: HostSubmission[]): ResultRow[] {
  return submissions.map((s) => ({
    playerId: s.playerId,
    playerName: s.playerName,
    status: s.status,
    answerText: s.answerText,
    verdict: s.verdict,
    scoreDelta: s.scoreDelta,
    wager: s.wager,
    beatenBy: s.beatenBy,
  }));
}

export async function pollBoard(db: D1Database): Promise<BoardPayload> {
  const shared = await buildShared(db);
  if (!shared) return EMPTY_BOARD;
  const { run, quiz, rules, categories, players, clueRow, submissions, joinCode, joinOverlay } = shared;
  const isResult = run.phase === "RESULT";
  return {
    run: toRunPublic(run),
    quiz: toQuizPublic(quiz),
    // The TV learns a cell is a wager clue only once it's picked (activeClue says so).
    categories: categories.map((c) => ({
      ...c,
      clues: c.clues.map((cl) => (cl.isPlayed ? cl : { ...cl, isDailyDouble: false })),
    })),
    activeClue: clueRow ? shapeClue(clueRow, run.phase, true, rules) : null,
    revealAnswer: isResult && clueRow ? clueRow.answer : null,
    players,
    answeredCount: submissions.filter((s) => s.status !== "NO_ANSWER").length,
    results: isResult ? resultsFromSubmissions(submissions) : null,
    joinCode,
    joinOverlay,
    timeLeftMs: timeLeftMs(run, rules, Date.now()),
    highlights: parseHighlights(run.highlights),
  };
}

async function buildLobby(db: D1Database): Promise<HostLobby> {
  const [quizzesRes, runsRes, runPlayersRes] = await db.batch([
    db.prepare(
      `SELECT q.id, q.title, q.status, q.createdAt,
              (SELECT COUNT(*) FROM Clue cl JOIN Category c ON c.id = cl.categoryId WHERE c.quizId = q.id) AS clueCount
       FROM Quiz q WHERE q.status IN ('PUBLISHED','DRAFT','GENERATING') ORDER BY q.createdAt DESC`
    ),
    db.prepare(
      `SELECT r.id, r.quizId, r.label, r.status, r.activeRound, r.phase, r.activeClueId, r.createdAt, r.endedAt,
              q.title AS quizTitle
       FROM GameRun r JOIN Quiz q ON q.id = r.quizId
       ORDER BY COALESCE(r.endedAt, r.createdAt) DESC LIMIT 30`
    ),
    db.prepare(
      `SELECT p.runId, p.id, p.name, p.score FROM Player p
       WHERE p.runId IN (SELECT id FROM GameRun ORDER BY COALESCE(endedAt, createdAt) DESC LIMIT 30)
       ORDER BY p.score DESC, p.name`
    ),
  ]);
  const quizzes = quizzesRes.results as HostLobby["quizzes"];
  const playersByRun = new Map<number, PlayerPublic[]>();
  for (const p of runPlayersRes.results as (PlayerPublic & { runId: number })[]) {
    const list = playersByRun.get(p.runId) ?? [];
    list.push({ id: p.id, name: p.name, score: p.score });
    playersByRun.set(p.runId, list);
  }
  const allRuns = (runsRes.results as (RunRow & { quizTitle: string })[]).map<PastRun>((r) => {
    const { quizTitle, ...run } = r;
    return { run: toRunPublic(run as RunRow), quizTitle, players: playersByRun.get(r.id) ?? [] };
  });
  return {
    quizzes,
    activeRuns: allRuns.filter((r) => r.run.status === "ACTIVE"),
    pastRuns: allRuns.filter((r) => r.run.status === "COMPLETED"),
  };
}

export async function pollHost(db: D1Database): Promise<HostPayload> {
  const shared = await buildShared(db);
  if (!shared) {
    return { ...EMPTY_BOARD, activeClueFull: null, submissions: [], wagerCount: 0, unplayedCount: 0, lobby: await buildLobby(db) };
  }
  const { run, quiz, rules, categories, players, clueRow, submissions, wagerCount, joinCode, joinOverlay } = shared;
  const isResult = run.phase === "RESULT";
  // The host may be playing too: the answer arrives only once submissions are
  // locked, and a Daily Double / Final question stays hidden during WAGERING.
  const answerVisible = run.phase === "JUDGING" || isResult;
  const gameDone = run.status === "COMPLETED" || run.activeRound === "GAME_OVER";
  const unplayedRow =
    run.activeRound === "GAME_OVER"
      ? { n: 0 }
      : await db
          .prepare(
            `SELECT COUNT(*) AS n FROM Clue cl JOIN Category c ON c.id = cl.categoryId
             WHERE c.quizId = ?1 AND c.round = ?2
               AND NOT EXISTS (SELECT 1 FROM PlayedClue p WHERE p.runId = ?3 AND p.clueId = cl.id)`
          )
          .bind(run.quizId, run.activeRound, run.id)
          .first<{ n: number }>();
  return {
    run: toRunPublic(run),
    quiz: toQuizPublic(quiz),
    categories,
    activeClue: clueRow ? shapeClue(clueRow, run.phase, true, rules) : null,
    activeClueFull: clueRow ? { ...shapeClue(clueRow, run.phase, true, rules), answer: answerVisible ? clueRow.answer : null } : null,
    revealAnswer: isResult && clueRow ? clueRow.answer : null,
    players,
    answeredCount: submissions.filter((s) => s.status !== "NO_ANSWER").length,
    results: isResult ? resultsFromSubmissions(submissions) : null,
    joinCode,
    joinOverlay,
    timeLeftMs: timeLeftMs(run, rules, Date.now()),
    highlights: parseHighlights(run.highlights),
    // A playing host must not read other players' answers while still answering.
    submissions: answerVisible ? submissions : submissions.map((s) => ({ ...s, answerText: null })),
    wagerCount,
    unplayedCount: unplayedRow?.n ?? 0,
    lobby: gameDone ? await buildLobby(db) : null,
  };
}

export async function pollPlay(
  db: D1Database,
  playerId: number | null,
  opts: { playingElsewhere?: boolean } = {}
): Promise<PlayPayload> {
  const empty: PlayPayload = {
    run: null,
    quiz: null,
    activeClue: null,
    me: null,
    playerNotFound: false,
    newRunAvailable: false,
    playingElsewhere: opts.playingElsewhere ?? false,
    timeLeftMs: null,
  };
  const followedId = await getFollowedRunId(db);

  // Resolve the player (they may belong to an older run than the followed one).
  const player = playerId
    ? await db
        .prepare("SELECT id, runId, name, score FROM Player WHERE id = ?")
        .bind(playerId)
        .first<{ id: number; runId: number; name: string; score: number }>()
    : null;
  if (playerId && !player) {
    // Stale localStorage id (db reset / other environment) — tell the client to log out.
    const followed = await getFollowedRunWithQuiz(db);
    return {
      ...empty,
      playerNotFound: true,
      run: followed ? toRunPublic(followed.run) : null,
      quiz: followed ? toQuizPublic(followed.quiz) : null,
    };
  }

  const targetRunId = player?.runId ?? followedId;
  if (!targetRunId) return empty;

  const row = await db
    .prepare(
      `SELECT r.id, r.quizId, r.label, r.status, r.activeRound, r.phase, r.activeClueId, r.createdAt, r.endedAt, r.questionOpenedAt, r.highlights,
              q.title AS q_title, q.description AS q_description, q.status AS q_status, q.theme AS q_theme, q.rules AS q_rules
       FROM GameRun r JOIN Quiz q ON q.id = r.quizId WHERE r.id = ?`
    )
    .bind(targetRunId)
    .first<RunRow & { q_title: string; q_description: string | null; q_status: QuizPublic["status"]; q_theme: string; q_rules: string }>();
  if (!row) return empty;
  const { q_title, q_description, q_status, q_theme, q_rules, ...runRaw } = row;
  const run = runRaw as RunRow;
  const quiz: QuizRow = { id: run.quizId, title: q_title, description: q_description, status: q_status, theme: q_theme, rules: q_rules };

  const payload: PlayPayload = {
    run: toRunPublic(run),
    quiz: toQuizPublic(quiz),
    activeClue: null,
    me: null,
    playerNotFound: false,
    newRunAvailable: followedId !== null && player !== null && player.runId !== followedId,
    playingElsewhere: empty.playingElsewhere,
    timeLeftMs: timeLeftMs(run, resolveRules(quiz.rules), Date.now()),
  };

  if (player) {
    type SubRow = { id: number; status: HostSubmission["status"]; answerText: string | null; verdict: JudgeVerdict | null; scoreDelta: number | null };
    let clueRow: ClueJoinRow | null = null;
    let wager: number | null = null;
    let maxWager: number | null = null;
    let subRow: SubRow | null = null;
    let beatenByName: string | null = null;

    if (run.activeClueId) {
      const [clueRes, subRes, wagerRes, judgedRes] = await db.batch([
        db
          .prepare(
            `SELECT cl.id, cl.categoryId, cl.question, cl.answer, cl.value, cl.isDailyDouble,
                    c.name AS categoryName, c.round AS round,
                (SELECT i.updatedAt FROM ClueImage i WHERE i.clueId = cl.id) AS imageAt
             FROM Clue cl JOIN Category c ON c.id = cl.categoryId WHERE cl.id = ?`
          )
          .bind(run.activeClueId),
        db
          .prepare("SELECT id, status, answerText, verdict, scoreDelta FROM Submission WHERE runId = ? AND clueId = ? AND playerId = ?")
          .bind(run.id, run.activeClueId, player.id),
        db.prepare("SELECT amount FROM Wager WHERE runId = ? AND clueId = ? AND playerId = ?").bind(run.id, run.activeClueId, player.id),
        // Correct answers on this clue (names only), to say who was faster — read only in RESULT.
        db
          .prepare(
            `SELECT s.id, s.verdict, s.submittedAt, p.name AS playerName FROM Submission s JOIN Player p ON p.id = s.playerId
             WHERE s.runId = ?1 AND s.clueId = ?2 AND s.verdict = 'CORRECT' AND s.status != 'SKIPPED' AND ?3 = 'RESULT'`
          )
          .bind(run.id, run.activeClueId, run.phase),
      ]);
      clueRow = (clueRes.results[0] as ClueJoinRow | undefined) ?? null;
      subRow = (subRes.results[0] as SubRow | undefined) ?? null;
      wager = (wagerRes.results[0] as { amount: number } | undefined)?.amount ?? null;
      if (clueRow && subRow && run.phase === "RESULT") {
        const judged = judgedRes.results as { id: number; verdict: string; submittedAt: number; playerName: string }[];
        beatenByName =
          beatenBy(judged, oneWinner(resolveRules(quiz.rules), clueRow.round === "FINAL_JEOPARDY")).get(subRow.id) ?? null;
      }

      if (clueRow && run.phase === "WAGERING") {
        if (clueRow.round === "FINAL_JEOPARDY") {
          maxWager = Math.max(0, player.score);
        } else {
          const top = await db
            .prepare(
              `SELECT MAX(cl.value) AS top FROM Clue cl JOIN Category c ON c.id = cl.categoryId
               WHERE c.quizId = ? AND c.round = ?`
            )
            .bind(run.quizId, clueRow.round)
            .first<{ top: number | null }>();
          maxWager = Math.max(player.score, top?.top ?? 0);
        }
      }
    }

    payload.activeClue = clueRow ? shapeClue(clueRow, run.phase, true, resolveRules(quiz.rules)) : null;
    payload.me = {
      player: { id: player.id, name: player.name, score: player.score },
      submission: subRow
        ? {
            status: subRow.status,
            answerText: subRow.answerText,
            // The host may still change it during JUDGING: phones learn it with the result.
            verdict: run.phase === "RESULT" ? subRow.verdict : null,
            scoreDelta: subRow.scoreDelta,
            beatenBy: beatenByName,
          }
        : null,
      wager,
      maxWager,
    };
  }

  return payload;
}
