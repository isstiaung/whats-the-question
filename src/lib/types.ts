// Shared domain + API payload types. The server is the source of truth for all
// of these shapes; hooks and components must consume them as-is.

export type RoundKey = "JEOPARDY" | "DOUBLE_JEOPARDY" | "FINAL_JEOPARDY" | "GAME_OVER";
export type Phase = "BOARD" | "WAGERING" | "QUESTION" | "JUDGING" | "RESULT";
export type SubmissionStatus = "ANSWERED" | "SKIPPED" | "NO_ANSWER";
export type QuizStatus = "DRAFT" | "GENERATING" | "PUBLISHED" | "ARCHIVED";
export type RunStatus = "ACTIVE" | "COMPLETED";
/** A host's call on one answer: +stake, −stake, or no points either way. */
export type JudgeVerdict = "CORRECT" | "INCORRECT" | "NO_SCORE";
/** What the host can send: a verdict, or CLEAR to undo one. */
export type Verdict = JudgeVerdict | "CLEAR";

export type QuizTheme = {
  title: string;
  tagline: string;
  loginHeading: string;
  loginSubheading: string;
  /** Accent/gold color used for headings, values, buttons. Hex. */
  accent: string;
  /** Round 1 board/tile base color. Hex. */
  board1: string;
  /** Round 2 (Double Jeopardy) board/tile base color. Hex. */
  board2: string;
  /** Final Jeopardy background color. Hex. */
  boardFinal: string;
  /** Sorted descending by `min`; first entry whose min <= score wins. */
  gameOverMessages: { min: number; message: string }[];
};

export type QuizRules = {
  /** When false, Daily Double clues play as regular clues (no wagering, face value). */
  dailyDoubles: boolean;
  /**
   * One winner per clue: only the earliest-submitted answer the host marks Correct
   * scores; a later Correct answer scores 0 ("right, but X was faster"). Incorrect
   * still costs the stake. The final round is exempt: everyone right wins their wager.
   * When false, every Correct answer scores (several winners per clue).
   */
  firstCorrectWins: boolean;
  /** Countdown shown while phones answer, in seconds; 0 = none. The host still locks the answers. */
  answerSeconds: number;
};

export type RunPublic = {
  id: number;
  quizId: string;
  label: string | null;
  status: RunStatus;
  activeRound: RoundKey;
  phase: Phase;
  activeClueId: string | null;
  createdAt: number;
  endedAt: number | null;
};

export type QuizPublic = {
  id: string;
  title: string;
  description: string | null;
  status: QuizStatus;
  theme: QuizTheme;
  rules: QuizRules;
};

export type PlayerPublic = { id: number; name: string; score: number };

export type BoardCell = {
  id: string;
  value: number | null;
  isDailyDouble: boolean;
  ord: number;
  isPlayed: boolean;
};

export type BoardCategory = {
  id: string;
  name: string;
  description: string | null;
  ord: number;
  clues: BoardCell[];
};

export type ActiveCluePublic = {
  id: string;
  categoryId: string;
  categoryName: string;
  /** null while hidden (WAGERING phase on board/play). */
  question: string | null;
  value: number | null;
  isDailyDouble: boolean;
  isFinal: boolean;
  /** The clue's picture; hidden exactly when the question is. */
  imageUrl: string | null;
};

export type ResultRow = {
  playerId: number;
  playerName: string;
  status: SubmissionStatus;
  answerText: string | null;
  verdict: JudgeVerdict | null;
  scoreDelta: number | null;
  wager: number | null;
  /** Marked Correct, but another player's Correct answer came in first (one-winner rule): who. */
  beatenBy: string | null;
};

/** One of the game's best moments. Ties share it; value is a count or dollars. */
export type Highlight = { kind: "MOST_RIGHT" | "BIGGEST_WAGER" | "COMEBACK"; names: string[]; value: number };

export type BoardPayload = {
  run: RunPublic | null;
  quiz: QuizPublic | null;
  /** Categories+cells for the current round (empty for FINAL/GAME_OVER handled views). */
  categories: BoardCategory[];
  activeClue: ActiveCluePublic | null;
  /** Correct answer, RESULT phase only. */
  revealAnswer: string | null;
  players: PlayerPublic[];
  /** Submissions received for the active clue (all phases with a clue). */
  answeredCount: number;
  /** Per-player outcome rows, RESULT phase only. */
  results: ResultRow[] | null;
  /** Code phones scan/type to join (the TV shows it as a QR). Only while a game is live. */
  joinCode: string | null;
  /** Podium highlights, once the game is over. */
  highlights: Highlight[] | null;
  /** Host asked the TV to show the join QR full screen (BOARD phase only). */
  joinOverlay: boolean;
  /** Answer countdown at the moment of this poll (QUESTION phase, when the quiz has one). */
  timeLeftMs: number | null;
};

export type HostSubmission = {
  id: number;
  playerId: number;
  playerName: string;
  status: SubmissionStatus;
  answerText: string | null;
  verdict: JudgeVerdict | null;
  scoreDelta: number | null;
  submittedAt: number;
  wager: number | null;
  /** Marked Correct, but another player's Correct answer came in first (one-winner rule): who. */
  beatenBy: string | null;
};

export type QuizListItem = {
  id: string;
  title: string;
  status: QuizStatus;
  createdAt: number;
  clueCount: number;
};

export type PastRun = {
  run: RunPublic;
  quizTitle: string;
  players: PlayerPublic[];
};

export type HostLobby = {
  quizzes: QuizListItem[];
  activeRuns: PastRun[];
  pastRuns: PastRun[];
};

export type HostPayload = BoardPayload & {
  /** The host's clue: question from reveal on, answer only once submissions are locked (the host may be playing too). */
  activeClueFull: (ActiveCluePublic & { answer: string | null }) | null;
  submissions: HostSubmission[];
  wagerCount: number;
  /** Unplayed clues remaining in the current round (gates Next Round). */
  unplayedCount: number;
  /** Present when there is no followable run, or the run is over — data for the lobby UI. */
  lobby: HostLobby | null;
};

export type PlaySubmission = {
  status: SubmissionStatus;
  answerText: string | null;
  verdict: JudgeVerdict | null;
  scoreDelta: number | null;
  /** RESULT only, like the verdict: right, but this player was faster (one-winner rule). */
  beatenBy: string | null;
};

export type PlayPayload = {
  run: RunPublic | null;
  quiz: QuizPublic | null;
  activeClue: ActiveCluePublic | null;
  me: {
    player: PlayerPublic;
    submission: PlaySubmission | null;
    wager: number | null;
    /** Server-computed wager ceiling during WAGERING; null otherwise. */
    maxWager: number | null;
  } | null;
  /** The stored playerId no longer exists — client must log out. */
  playerNotFound: boolean;
  /** A different, joinable run is now the followed run. */
  newRunAvailable: boolean;
  /** This phone's name has since joined on another phone, which now holds the player. */
  playingElsewhere: boolean;
  /** Answer countdown at the moment of this poll (QUESTION phase, when the quiz has one). */
  timeLeftMs: number | null;
};

export type ActionResult<T extends object = Record<never, never>> =
  | ({ ok: true } & T)
  | { ok: false; error: string };

/** All views poll their single endpoint at this interval (ms). Chosen to fit
 *  a full game night comfortably inside Workers free tier's 100k req/day. */
export const POLL_MS = 1500;

export const ROUND_VALUES: Record<"JEOPARDY" | "DOUBLE_JEOPARDY", number[]> = {
  JEOPARDY: [200, 400, 600, 800, 1000],
  DOUBLE_JEOPARDY: [400, 800, 1200, 1600, 2000],
};
