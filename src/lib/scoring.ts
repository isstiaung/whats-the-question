// Pure, client-safe scoring helpers shared by the scoring writes (game.ts), the poll
// payloads (queries.ts) and the host's judging view. Never import D1 here.
import type { QuizRules } from "./types";

/**
 * One winner per clue (rules.firstCorrectWins): only the earliest-submitted answer
 * marked Correct scores. The final round is exempt — as on the show, everyone who
 * gets it right wins their wager.
 */
export function oneWinner(rules: Pick<QuizRules, "firstCorrectWins">, isFinal: boolean): boolean {
  return rules.firstCorrectWins && !isFinal;
}

type Judged = { id: number; playerName: string; verdict: string | null; submittedAt: number };

/**
 * For each answer marked Correct that a faster Correct answer beat, the faster
 * player's name; null otherwise. Order is submission time, ties broken by row id —
 * the same order finalizeClue's SQL uses, so what the host sees is what scores.
 */
export function beatenBy<T extends Judged>(subs: T[], applies: boolean): Map<number, string> {
  const beaten = new Map<number, string>();
  if (!applies) return beaten;
  const ordered = [...subs].sort((a, b) => a.submittedAt - b.submittedAt || a.id - b.id);
  const winner = ordered.find((s) => s.verdict === "CORRECT");
  if (!winner) return beaten;
  for (const s of ordered) if (s !== winner && s.verdict === "CORRECT") beaten.set(s.id, winner.playerName);
  return beaten;
}

/** Milliseconds left on the answer countdown, or null when there is none to show. */
export function timeLeftMs(
  run: { phase: string; questionOpenedAt: number | null },
  rules: Pick<QuizRules, "answerSeconds">,
  now: number
): number | null {
  if (run.phase !== "QUESTION" || !rules.answerSeconds || run.questionOpenedAt === null) return null;
  return Math.max(0, run.questionOpenedAt + rules.answerSeconds * 1000 - now);
}

/** Case, accents, punctuation and "what is …" don't matter; every word and number does. */
function normalizeAnswer(text: string): string {
  return text
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "") // Latin accents only: other scripts' vowel signs change the word
    .toLowerCase()
    .replace(/(\d),(?=\d{3})/g, "$1")
    .replace(/(^|\s)[-−](?=\d)/g, "$1minus ")
    .replace(/&/g, " and ")
    .replace(/%/g, " percent ")
    .replace(/\+/g, " plus ")
    .replace(/#/g, " sharp ")
    .replace(/['’]/g, "")
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, " ")
    .trim()
    .replace(/^(?:what|who|where|when)(?: (?:is|are|was|were)|s) /, "")
    .replace(/^(?:the|an?) /, "");
}

/**
 * True when a typed answer is plainly the correct one, so the host's table can start
 * with it marked Correct. Exact words only, with or without the answer's bracketed
 * extra ("S.D. Burman (Sachin Dev Burman)"); near misses stay the host's call.
 */
export function matchesAnswer(given: string | null, correct: string): boolean {
  const typed = normalizeAnswer(given ?? "");
  if (!typed) return false;
  return [correct, correct.replace(/\([^)]*\)/g, " ")].some((c) => normalizeAnswer(c) === typed);
}
