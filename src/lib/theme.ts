import type { QuizRules, QuizTheme } from "./types";

export const DEFAULT_THEME: QuizTheme = {
  title: "Quiz Night",
  tagline: "The board on the TV, the answers on your phones",
  loginHeading: "Quiz Night",
  loginSubheading: "Grab a seat. The board's on the TV.",
  accent: "#fbbf24",
  board1: "#1e40af",
  board2: "#991b1b",
  boardFinal: "#6b21a8",
  gameOverMessages: [
    { min: 10000, message: "Outstanding! A true champion!" },
    { min: 5000, message: "Excellent game!" },
    { min: 1000, message: "Well played!" },
    { min: 0, message: "Thanks for playing!" },
    { min: -1000000, message: "Better luck next time!" },
  ],
};

export const DEFAULT_RULES: QuizRules = { dailyDoubles: true, firstCorrectWins: true, answerSeconds: 0 };

/** The answer countdown's choices, in seconds (0 = off). */
export const ANSWER_SECONDS: readonly number[] = [0, 20, 30, 45, 60, 90, 120];

export function answerSecondsLabel(seconds: number): string {
  return seconds === 0 ? "Off" : `${seconds} seconds`;
}

export function isAnswerSeconds(value: unknown): value is number {
  return typeof value === "number" && ANSWER_SECONDS.includes(value);
}

export function resolveTheme(raw: string | null | undefined): QuizTheme {
  let parsed: Partial<QuizTheme> = {};
  if (raw) {
    try {
      parsed = JSON.parse(raw) as Partial<QuizTheme>;
    } catch {
      parsed = {};
    }
  }
  const theme = { ...DEFAULT_THEME, ...parsed };
  if (!Array.isArray(theme.gameOverMessages) || theme.gameOverMessages.length === 0) {
    theme.gameOverMessages = DEFAULT_THEME.gameOverMessages;
  }
  theme.gameOverMessages = [...theme.gameOverMessages].sort((a, b) => b.min - a.min);
  return theme;
}

export function resolveRules(raw: string | null | undefined): QuizRules {
  let parsed: Partial<QuizRules> = {};
  if (raw) {
    try {
      parsed = JSON.parse(raw) as Partial<QuizRules>;
    } catch {
      parsed = {};
    }
  }
  // Pick known fields only: stored JSON may carry retired rules (penalizeIncorrect).
  return {
    dailyDoubles: typeof parsed.dailyDoubles === "boolean" ? parsed.dailyDoubles : DEFAULT_RULES.dailyDoubles,
    firstCorrectWins: typeof parsed.firstCorrectWins === "boolean" ? parsed.firstCorrectWins : DEFAULT_RULES.firstCorrectWins,
    answerSeconds: isAnswerSeconds(parsed.answerSeconds) ? parsed.answerSeconds : DEFAULT_RULES.answerSeconds,
  };
}

export function gameOverMessage(theme: QuizTheme, score: number): string {
  for (const tier of theme.gameOverMessages) {
    if (score >= tier.min) return tier.message;
  }
  return theme.gameOverMessages[theme.gameOverMessages.length - 1]?.message ?? "Thanks for playing!";
}
