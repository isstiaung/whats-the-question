// App-wide settings: name, game terms, UI theme, default quiz rules, theme music.
// Stored as JSON in AppState.settings (migration 0002); the music file lives in
// the Media table. Everything resolves against DEFAULT_SETTINGS so a fresh or
// partially-filled row always yields a complete, valid object.
import { DEFAULT_RULES, isAnswerSeconds } from "./theme";
import type { QuizRules, RoundKey } from "./types";

export const DEFAULT_APP_NAME = "What's the Question?";

export type GameTerms = {
  /** Round 1 name (internally JEOPARDY). */
  round1: string;
  /** Round 2 name — double values (internally DOUBLE_JEOPARDY). */
  round2: string;
  /** Final round name (internally FINAL_JEOPARDY). */
  finalRound: string;
  /** Name of a hidden wager clue on the board (internally a Daily Double). */
  wagerClue: string;
};

export type UiTheme = {
  /** Headings, values, buttons, marquee bulbs. */
  accent: string;
  /** Round 1 / round 2 / final round board colors. */
  board1: string;
  board2: string;
  boardFinal: string;
  /** Page background, card/panel fill, borders. App chrome only — quizzes don't set these. */
  stage: string;
  panel: string;
  line: string;
};

export type MusicSettings = {
  /** Play the uploaded track on the host screen while players answer. */
  enabled: boolean;
  /** 0–1. */
  volume: number;
};

export type AppSettings = {
  appName: string;
  terms: GameTerms;
  theme: UiTheme;
  /** When true, theme colors replace each quiz's own accent/board colors in game. */
  overrideQuizColors: boolean;
  /** Rules a newly created quiz starts with (each quiz can still change its own). */
  defaultRules: QuizRules;
  music: MusicSettings;
};

/** Metadata about the uploaded track (never the bytes). */
export type MusicFile = { name: string; mime: string; size: number; updatedAt: number };

export type PublicSettings = AppSettings & { musicFile: MusicFile | null };

export const THEME_PRESETS: { name: string; theme: UiTheme }[] = [
  {
    name: "Broadcast Night",
    theme: {
      accent: "#fbbf24",
      board1: "#1e40af",
      board2: "#991b1b",
      boardFinal: "#6b21a8",
      stage: "#0b0713",
      panel: "#161028",
      line: "#2c2344",
    },
  },
  {
    name: "Midnight Diner",
    theme: {
      accent: "#f472b6",
      board1: "#0e7490",
      board2: "#b45309",
      boardFinal: "#be185d",
      stage: "#071214",
      panel: "#0f2226",
      line: "#1f3d43",
    },
  },
  {
    name: "Garden Party",
    theme: {
      accent: "#a3e635",
      board1: "#166534",
      board2: "#9a3412",
      boardFinal: "#4c1d95",
      stage: "#08110b",
      panel: "#122117",
      line: "#24402c",
    },
  },
];

export const DEFAULT_SETTINGS: AppSettings = {
  appName: DEFAULT_APP_NAME,
  terms: { round1: "Round One", round2: "Round Two", finalRound: "Final Round", wagerClue: "Double Down" },
  theme: THEME_PRESETS[0].theme,
  overrideQuizColors: false,
  defaultRules: DEFAULT_RULES,
  music: { enabled: true, volume: 0.5 },
};

/** Raw file cap. base64 inflates by 4/3 and D1 caps a row at 2,000,000 bytes. */
export const MUSIC_MAX_BYTES = 1_400_000;
export const MUSIC_MIME_TYPES = ["audio/mpeg", "audio/mp4", "audio/aac", "audio/ogg", "audio/wav", "audio/webm", "audio/x-m4a"];

export const HEX = /^#[0-9a-f]{6}$/i;
export const TEXT_MAX = 40;

type Json = Record<string, unknown>;
const obj = (v: unknown): Json => (v && typeof v === "object" && !Array.isArray(v) ? (v as Json) : {});
const str = (v: unknown, fallback: string) => (typeof v === "string" && v.trim() ? v.trim().slice(0, TEXT_MAX) : fallback);
const hex = (v: unknown, fallback: string) => (typeof v === "string" && HEX.test(v) ? v.toLowerCase() : fallback);
const bool = (v: unknown, fallback: boolean) => (typeof v === "boolean" ? v : fallback);

/** Lenient read: anything missing or malformed falls back to the default. */
export function resolveSettings(raw: string | null | undefined): AppSettings {
  let parsed: Json = {};
  try {
    parsed = obj(raw ? JSON.parse(raw) : {});
  } catch {
    parsed = {};
  }
  const d = DEFAULT_SETTINGS;
  const terms = obj(parsed.terms);
  const theme = obj(parsed.theme);
  const rules = obj(parsed.defaultRules);
  const music = obj(parsed.music);
  const volume = typeof music.volume === "number" && music.volume >= 0 && music.volume <= 1 ? music.volume : d.music.volume;
  return {
    appName: str(parsed.appName, d.appName),
    terms: {
      round1: str(terms.round1, d.terms.round1),
      round2: str(terms.round2, d.terms.round2),
      finalRound: str(terms.finalRound, d.terms.finalRound),
      wagerClue: str(terms.wagerClue, d.terms.wagerClue),
    },
    theme: {
      accent: hex(theme.accent, d.theme.accent),
      board1: hex(theme.board1, d.theme.board1),
      board2: hex(theme.board2, d.theme.board2),
      boardFinal: hex(theme.boardFinal, d.theme.boardFinal),
      stage: hex(theme.stage, d.theme.stage),
      panel: hex(theme.panel, d.theme.panel),
      line: hex(theme.line, d.theme.line),
    },
    overrideQuizColors: bool(parsed.overrideQuizColors, d.overrideQuizColors),
    defaultRules: {
      dailyDoubles: bool(rules.dailyDoubles, d.defaultRules.dailyDoubles),
      firstCorrectWins: bool(rules.firstCorrectWins, d.defaultRules.firstCorrectWins),
      answerSeconds: isAnswerSeconds(rules.answerSeconds) ? rules.answerSeconds : d.defaultRules.answerSeconds,
    },
    music: { enabled: bool(music.enabled, d.music.enabled), volume },
  };
}

export function roundLabel(terms: GameTerms, round: RoundKey): string {
  switch (round) {
    case "JEOPARDY":
      return terms.round1;
    case "DOUBLE_JEOPARDY":
      return terms.round2;
    case "FINAL_JEOPARDY":
      return terms.finalRound;
    case "GAME_OVER":
      return "Game Over";
  }
}
