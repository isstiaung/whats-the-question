"use client";

import type { Highlight, PlayerPublic, QuizTheme } from "@/lib/types";
import { Highlights } from "@/components/Highlights";
import { gameOverMessage } from "@/lib/theme";
import { fmtMoney, MEDALS } from "./shared";

type GameOverPanelProps = {
  players: PlayerPublic[];
  theme: QuizTheme;
  highlights: Highlight[] | null;
};

/** Final standings shown when the run is over; the lobby renders below it. */
export function GameOverPanel({ players, theme, highlights }: GameOverPanelProps) {
  const sorted = [...players].sort((a, b) => b.score - a.score);
  const winner = sorted[0] ?? null;

  return (
    <section className="show-card mx-auto max-w-2xl px-6 py-10 text-center">
      <p className="font-mono text-[11px] uppercase tracking-[0.25em] text-slate-400">Final standings</p>
      <h2 className="mt-2 font-display text-5xl tracking-wide text-[var(--wtq-accent)]">That&apos;s a wrap</h2>
      {winner && <p className="mt-3 text-slate-300">{gameOverMessage(theme, winner.score)}</p>}

      <div className="mx-auto mt-6 max-w-md space-y-2 text-left">
        {sorted.length === 0 ? (
          <p className="text-center text-sm text-slate-400">No players joined this game.</p>
        ) : (
          sorted.map((player, i) => (
            <div
              key={player.id}
              className={`flex items-center justify-between rounded-lg px-4 py-3 ${
                i === 0
                  ? "border border-[var(--wtq-accent)]/60 bg-[var(--wtq-accent)]/10"
                  : "border border-line bg-white/5"
              }`}
            >
              <span className="flex min-w-0 items-center gap-2 font-semibold text-white">
                <span className="w-7 shrink-0 text-lg">{MEDALS[i] ?? `${i + 1}.`}</span>
                <span className="truncate">{player.name}</span>
              </span>
              <span
                className={`shrink-0 font-display text-lg tracking-wide ${
                  player.score >= 0 ? "text-green-400" : "text-red-400"
                }`}
              >
                {fmtMoney(player.score)}
              </span>
            </div>
          ))
        )}
      </div>
      {highlights && highlights.length > 0 && (
        <div className="mt-6">
          <Highlights highlights={highlights} />
        </div>
      )}
    </section>
  );
}
