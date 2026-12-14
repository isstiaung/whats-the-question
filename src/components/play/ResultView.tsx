"use client";

import type { JudgeVerdict } from "@/lib/types";
import { EYEBROW, formatMoney, PhoneHeader, STAGE, StandByLine } from "./ui";

type ResultViewProps = {
  playerName: string;
  /** Score after the round's deltas were applied — the new score. */
  score: number;
  verdict: JudgeVerdict | null;
  /** The actual applied delta from the server (0 = no change applied). */
  scoreChange: number | null;
  submittedAnswer: string | null;
  hasSkipped: boolean;
  /** Right, but this player's Correct answer came in first (one-winner rule). */
  beatenBy: string | null;
};

export function ResultView({
  playerName,
  score,
  verdict,
  scoreChange,
  submittedAnswer,
  hasSkipped,
  beatenBy,
}: ResultViewProps) {
  const result = hasSkipped
    ? { title: "Skipped", subtitle: "You sat this one out", color: "text-slate-300" }
    : verdict === "CORRECT" && beatenBy
      ? { title: "Right!", subtitle: `But ${beatenBy} was faster`, color: "text-[var(--wtq-accent)]" }
      : verdict === "CORRECT"
      ? { title: "Got it!", subtitle: null, color: "text-[var(--wtq-accent)]" }
      : verdict === "INCORRECT"
        ? { title: "Not this one", subtitle: null, color: "text-red-400" }
        : verdict === "NO_SCORE"
          ? { title: "No score", subtitle: "The host didn't count this one", color: "text-slate-300" }
          : { title: "Not judged", subtitle: "No points awarded or deducted", color: "text-slate-400" };

  const shouldShake = !hasSkipped && verdict === "INCORRECT";

  return (
    <div className={`min-h-screen ${STAGE} flex flex-col`}>
      <PhoneHeader left={playerName} score={score} scoreLabel="Score" />

      <main className="flex-1 flex flex-col items-center justify-center p-6">
        <div
          className={`show-card w-full max-w-sm px-6 py-8 text-center ${
            shouldShake ? "shake-once" : ""
          }`}
        >
          <h2 className={`pop-in font-display uppercase text-4xl leading-tight ${result.color}`}>
            {result.title}
          </h2>
          {result.subtitle && <p className="text-slate-400 mt-2">{result.subtitle}</p>}

          {/* Applied score change */}
          {scoreChange !== null && scoreChange !== 0 && (
            <p
              className={`pop-in font-display text-6xl mt-5 ${
                scoreChange > 0 ? "text-[var(--wtq-accent)]" : "text-red-400"
              }`}
            >
              {scoreChange > 0 ? "+" : "−"}${Math.abs(scoreChange).toLocaleString()}
            </p>
          )}
          {scoreChange === 0 && !hasSkipped && (verdict === "CORRECT" || verdict === "INCORRECT") && (
            <div className="pop-in mt-5">
              <p className="font-display text-4xl text-slate-400">$0</p>
              <p className="text-slate-400 mt-1">
                {verdict === "CORRECT" ? (beatenBy ? "Only the first right answer scores" : "No points awarded") : "No points lost"}
              </p>
            </div>
          )}

          {/* Submitted answer */}
          {!hasSkipped && submittedAnswer && (
            <div className="bg-black/30 border border-line rounded-xl p-3 mt-6">
              <p className={`${EYEBROW} mb-1`}>Your answer</p>
              <p className="font-clue text-white">&ldquo;{submittedAnswer}&rdquo;</p>
            </div>
          )}

          {/* New score */}
          <div className="bg-black/30 border border-line rounded-xl p-3 mt-4">
            <p className={`${EYEBROW} mb-1`}>New score</p>
            <p className={`font-display text-2xl ${score >= 0 ? "text-white" : "text-red-400"}`}>
              {formatMoney(score)}
            </p>
          </div>
        </div>

        <div className="mt-6">
          <StandByLine>Back to the board shortly&hellip;</StandByLine>
        </div>
      </main>
    </div>
  );
}
