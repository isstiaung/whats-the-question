"use client";

import { EYEBROW, formatMoney, STAGE, StandByLine } from "./ui";

type WaitingViewProps = {
  playerName: string;
  score: number;
  /** Human round label from roundLabel(terms, round). */
  roundLabel: string;
};

export function WaitingView({ playerName, score, roundLabel }: WaitingViewProps) {
  return (
    <div className={`relative overflow-hidden min-h-screen ${STAGE} spotlight-sweep flex flex-col`}>
      {/* relative + z-10 keeps the card above the sweeping beam. */}
      <main className="relative z-10 flex-1 flex flex-col items-center justify-center p-6">
        <div className="show-card w-full max-w-sm px-6 py-8 text-center">
          <p className={`${EYEBROW} mb-4`}>Stand by</p>

          <h1 className="font-display uppercase text-3xl leading-tight text-white">
            {roundLabel || "You're in the studio"}
          </h1>
          <p className="font-clue text-slate-300 mt-2">{playerName}</p>

          <div className="mt-6 mb-6">
            <p className={`${EYEBROW} mb-1`}>Score</p>
            <p
              className={`font-display text-5xl ${
                score >= 0 ? "text-[var(--wtq-accent)]" : "text-red-400"
              }`}
            >
              {formatMoney(score)}
            </p>
          </div>

          <StandByLine>Waiting for the host&hellip;</StandByLine>
        </div>
      </main>
    </div>
  );
}
