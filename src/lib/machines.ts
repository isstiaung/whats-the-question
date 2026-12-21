// The app's state machines, declared once as data.
//
// Pure and client-safe (no D1): the server derives its conditional UPDATEs
// from these tables, views derive what to show and offer from them, and the
// e2e test walks them. To add a state or an edge, change it here first —
// TypeScript then points at every place that must handle it.
//
// The database stays the enforcement point: every write is a conditional
// UPDATE (`WHERE <state> IN (<allowed from>)`) so a lost race throws instead of
// writing. These tables say WHICH writes are legal; D1 makes them atomic.
import type { JudgeVerdict, Phase, PlayPayload, QuizStatus, RoundKey, SubmissionStatus } from "./types";

// ------------------------------------------------------------ game: phase

/**
 * One clue's trip through a run, keyed by the action that takes each edge.
 * selectClue lands in WAGERING only when the clue takes wagers (an enabled
 * Daily Double); the final round always wagers first.
 */
export const PHASE_EDGES = {
  selectClue: { from: "BOARD", to: ["WAGERING", "QUESTION"] },
  startFinalRound: { from: "BOARD", to: ["WAGERING"] },
  revealQuestion: { from: "WAGERING", to: ["QUESTION"] },
  lockSubmissions: { from: "QUESTION", to: ["JUDGING"] },
  finalizeClue: { from: "JUDGING", to: ["RESULT"] },
  returnToBoard: { from: "RESULT", to: ["BOARD"] },
  // The round changes; the phase stays BOARD.
  advanceRound: { from: "BOARD", to: ["BOARD"] },
} as const satisfies Record<string, { from: Phase; to: readonly Phase[] }>;

export type PhaseAction = keyof typeof PHASE_EDGES;
export type PhaseTarget<A extends PhaseAction> = (typeof PHASE_EDGES)[A]["to"][number];

export const PHASES: readonly Phase[] = ["BOARD", "WAGERING", "QUESTION", "JUDGING", "RESULT"];

/** Player writes are open only in these phases. */
export const PLAYER_WRITE_PHASE = { wager: "WAGERING", answer: "QUESTION", skip: "QUESTION" } as const satisfies Record<
  string,
  Phase
>;

/** Host verdicts are given while judging, until finalizeClue applies the scores. */
export const JUDGE_PHASE: Phase = "JUDGING";

/** After that, a verdict can only be corrected (fixVerdict, which re-scores the clue) while its result shows. */
export const FIX_VERDICT_PHASE: Phase = "RESULT";

const PHASE_LABEL: Record<Phase, string> = {
  BOARD: "on the board",
  WAGERING: "taking wagers",
  QUESTION: "taking answers",
  JUDGING: "judging answers",
  RESULT: "showing the result",
};

const ACTION_LABEL: Record<PhaseAction, string> = {
  selectClue: "pick a clue",
  startFinalRound: "start the final round",
  revealQuestion: "reveal the question",
  lockSubmissions: "lock answers",
  finalizeClue: "apply scores",
  returnToBoard: "go back to the board",
  advanceRound: "change rounds",
};

export function canPhase(action: PhaseAction, phase: Phase | null | undefined): boolean {
  return phase === PHASE_EDGES[action].from;
}

/** "Can't <verb> right now: the game is <phase>." — for any phase-gated action. */
export function refusal(verb: string, phase: Phase | null | undefined): string {
  const where = phase ? `the game is ${PHASE_LABEL[phase]}` : "no clue is in play";
  return `Can't ${verb} right now: ${where}.`;
}

/** Host-facing explanation for a refused (or lost-race) phase action. */
export function phaseRefusal(action: PhaseAction, phase: Phase | null | undefined): string {
  return refusal(ACTION_LABEL[action], phase);
}

// ------------------------------------------------------------ game: round

/** Rounds only move forward; endGame jumps straight to GAME_OVER. */
export const ROUND_ORDER: readonly RoundKey[] = ["JEOPARDY", "DOUBLE_JEOPARDY", "FINAL_JEOPARDY", "GAME_OVER"];

export function nextRound(round: RoundKey): RoundKey | null {
  const i = ROUND_ORDER.indexOf(round);
  return i >= 0 && i < ROUND_ORDER.length - 1 ? ROUND_ORDER[i + 1] : null;
}

// ------------------------------------------------------------ answers

/**
 * One player's answer on one clue, derived from the Submission row:
 *   (no row) → ANSWERED | SKIPPED          player, during QUESTION
 *   (no row) → NO_ANSWER                   lockSubmissions, for wagerers who never answered
 *   UNJUDGED ⇄ JUDGED                      host verdicts / CLEAR, during JUDGING
 *   JUDGED   → FINALIZED                   finalizeClue (scoreDelta set)
 *   FINALIZED → FINALIZED                  fixVerdict, during RESULT (verdict and scoreDelta replaced);
 *                                          terminal once the clue leaves the screen
 * SKIPPED answers are never judged and score 0.
 */
export type AnswerState = "SKIPPED" | "UNJUDGED" | "JUDGED" | "FINALIZED";

export function answerState(s: {
  status: SubmissionStatus;
  verdict: JudgeVerdict | null;
  scoreDelta: number | null;
}): AnswerState {
  if (s.scoreDelta !== null) return "FINALIZED";
  if (s.status === "SKIPPED") return "SKIPPED";
  return s.verdict === null ? "UNJUDGED" : "JUDGED";
}

// ------------------------------------------------------------ quiz

/**
 * A quiz's lifecycle in the studio. createQuiz inserts it GENERATING; delete is
 * not a status (allowed whenever no game was recorded, and kills generation).
 * A generation that finishes — or fails, or is found orphaned — returns the
 * quiz to DRAFT for review.
 */
export const QUIZ_EDGES = {
  regenerate: { from: ["DRAFT", "PUBLISHED", "ARCHIVED"], to: "GENERATING" },
  generationEnded: { from: ["GENERATING"], to: "DRAFT" },
  publish: { from: ["DRAFT", "PUBLISHED", "ARCHIVED"], to: "PUBLISHED" },
  archive: { from: ["DRAFT", "PUBLISHED"], to: "ARCHIVED" },
} as const satisfies Record<string, { from: readonly QuizStatus[]; to: QuizStatus }>;

export type QuizAction = keyof typeof QUIZ_EDGES;

export function canQuiz(action: QuizAction, status: QuizStatus): boolean {
  return (QUIZ_EDGES[action].from as readonly QuizStatus[]).includes(status);
}

/** Only published quizzes can be started from the host lobby. */
export function isPlayable(status: QuizStatus): boolean {
  return status === "PUBLISHED";
}

const QUIZ_ACTION_LABEL: Record<QuizAction, string> = {
  regenerate: "regenerate",
  generationEnded: "finish generating",
  publish: "publish",
  archive: "archive",
};

const QUIZ_STATUS_LABEL: Record<QuizStatus, string> = {
  DRAFT: "a draft",
  GENERATING: "still generating",
  PUBLISHED: "published",
  ARCHIVED: "archived",
};

export function quizRefusal(action: QuizAction, status: QuizStatus | null): string {
  return status
    ? `Can't ${QUIZ_ACTION_LABEL[action]} this quiz: it is ${QUIZ_STATUS_LABEL[status]}.`
    : "Quiz not found.";
}

/** `'A','B'` for a SQL IN list. Values come from the constant table above, never from input. */
export function sqlList(values: readonly string[]): string {
  return values.map((v) => `'${v}'`).join(", ");
}

// ------------------------------------------------------------ phone screen

export type PlayScreen = "LOADING" | "JOIN" | "NEW_RUN" | "GAME_OVER" | "WAITING" | "WAGER" | "ANSWER" | "JUDGING" | "RESULT";

/**
 * Which screen a phone shows, from its stored identity and its latest poll.
 * The page renders exactly this, so the e2e test can assert every phone's
 * screen at every step without a browser.
 */
export function playScreen(input: {
  hydrated: boolean;
  storedPlayerId: number | null;
  payload: PlayPayload | null | undefined;
  loading: boolean;
}): PlayScreen {
  const { hydrated, storedPlayerId, payload, loading } = input;
  if (!hydrated) return "LOADING";
  if (storedPlayerId === null) return "JOIN";
  // A different, joinable run is now the followed run: offer the jump.
  if (payload?.newRunAvailable) return "NEW_RUN";
  // Signed out because this name joined on another phone: back to the name screen.
  if (payload?.playingElsewhere) return "JOIN";
  // Stored identity the poll hasn't confirmed (yet): spinner while loading, else re-join.
  if (!payload?.me) return loading ? "LOADING" : "JOIN";
  const run = payload.run;
  if (run && (run.activeRound === "GAME_OVER" || run.status === "COMPLETED")) return "GAME_OVER";
  if (!run || !payload.activeClue) return "WAITING";
  switch (run.phase) {
    case "WAGERING":
      return "WAGER";
    case "QUESTION":
      return "ANSWER";
    case "JUDGING":
      return "JUDGING";
    case "RESULT":
      return "RESULT";
    default:
      return "WAITING";
  }
}
