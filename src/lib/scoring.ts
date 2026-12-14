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
