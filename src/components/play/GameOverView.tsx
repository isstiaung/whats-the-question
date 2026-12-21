"use client";

import Link from "next/link";
import { gameOverMessage } from "@/lib/theme";
import type { QuizTheme } from "@/lib/types";
import { EYEBROW, formatMoney, QUIET_BTN, STAGE } from "./ui";

type GameOverViewProps = {
  playerName: string;
  finalScore: number;
  theme: QuizTheme;
};

export function GameOverView({ playerName, finalScore, theme }: GameOverViewProps) {
  return (
    <div className={`min-h-screen ${STAGE} flex flex-col items-center justify-center p-6`}>
      <div className="w-full max-w-sm">
        <div className="show-card px-6 py-8 text-center">
          <p className={`${EYEBROW} mb-3`}>{theme.title}</p>
          <h1 className="font-display uppercase text-4xl leading-tight text-white">
            That&apos;s our show!
          </h1>

          <div className="text-5xl mt-5" aria-hidden>
            {finalScore >= 5000 ? "🏆" : finalScore >= 0 ? "⭐" : "💫"}
          </div>

          <h2 className="text-2xl font-semibold text-white mt-4">{playerName}</h2>

          <div className="mt-6">
            <p className={`${EYEBROW} mb-1`}>Final score</p>
            <p
              className={`font-display text-6xl ${
                finalScore >= 0 ? "text-[var(--wtq-accent)]" : "text-red-400"
              }`}
            >
              {formatMoney(finalScore)}
            </p>
          </div>

          <p className="font-clue text-lg text-slate-200 mt-6">
            {gameOverMessage(theme, finalScore)}
          </p>
        </div>

        <Link href="/recap" className={`mt-5 block text-center ${QUIET_BTN}`}>
          See every clue and answer
        </Link>

        <p className="text-slate-500 text-center mt-6 text-sm">
          Look at the TV for the final standings.
        </p>
      </div>
    </div>
  );
}
