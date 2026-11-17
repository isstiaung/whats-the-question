"use client";

import { useSettings } from "@/providers/SettingsProvider";
import type { Phase, RoundKey } from "@/lib/types";
import { roundLabel } from "@/lib/settings";
import { endGame, exitToLobby } from "@/app/host/actions";
import { ConfirmButton, ErrorText, useHostAction } from "./shared";

/** Producer-register phase pills. QUESTION gets the pulsing ON AIR treatment;
 *  BOARD shows the round name instead (handled inline). */
const PHASE_PILLS: Record<Exclude<Phase, "BOARD" | "QUESTION">, string> = {
  WAGERING: "Wagers open",
  JUDGING: "Judges' table",
  RESULT: "Reveal",
};

type GameHeaderProps = {
  title: string;
  label: string | null;
  activeRound: RoundKey;
  phase: Phase;
  runId: number;
  isGameOver: boolean;
};

export function GameHeader({ title, label, activeRound, phase, runId, isGameOver }: GameHeaderProps) {
  const exit = useHostAction();
  const end = useHostAction();
  const { terms } = useSettings();

  return (
    <header className="shrink-0 border-b border-line bg-panel px-5 py-3">
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
        <div className="min-w-0">
          <h1 className="truncate font-display text-2xl tracking-wide text-[var(--wtq-accent)]">{title}</h1>
          <p className="font-mono text-[11px] uppercase tracking-[0.25em] text-slate-400">
            Control room
            {label && (
              <>
                {" · "}
                <span className="text-slate-200">{label}</span>
              </>
            )}
          </p>
        </div>

        <div className="ml-auto flex flex-wrap items-center gap-3">
          {(isGameOver || phase !== "BOARD") && (
            <span className="text-sm font-semibold text-white">{roundLabel(terms, activeRound)}</span>
          )}
          {!isGameOver &&
            (phase === "QUESTION" ? (
              <span className="on-air rounded-full bg-red-600 px-3 py-1 font-mono text-xs uppercase tracking-widest text-white">
                On air
              </span>
            ) : (
              <span className="rounded-full border border-line bg-panel px-3 py-1 font-mono text-xs uppercase tracking-widest text-slate-300">
                {phase === "BOARD" ? roundLabel(terms, activeRound) : PHASE_PILLS[phase]}
              </span>
            ))}

          <ConfirmButton
            label="Exit to lobby"
            confirmLabel="Sure? Exit"
            title="Returns to the lobby — the game stays resumable"
            onConfirm={() => exit.exec(() => exitToLobby())}
            disabled={exit.isPending}
            className="rounded-lg border border-line bg-panel px-3 py-1.5 text-xs font-semibold text-slate-300 transition-colors hover:bg-white/5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--wtq-accent)] disabled:opacity-50"
            armedClassName="rounded-lg border border-amber-500 bg-amber-500/10 px-3 py-1.5 text-xs font-bold text-amber-300 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-400 disabled:opacity-50"
          />

          {!isGameOver && (
            <ConfirmButton
              label="End game"
              confirmLabel="Sure? End"
              title="Ends the game for good and saves the final scores"
              onConfirm={() => end.exec(() => endGame(runId))}
              disabled={end.isPending}
              className="rounded-lg border border-red-700 px-3 py-1.5 text-xs font-semibold text-red-300 transition-colors hover:bg-red-900/40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-400 disabled:opacity-50"
              armedClassName="rounded-lg border border-red-500 bg-red-600 px-3 py-1.5 text-xs font-bold text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-400 disabled:opacity-50"
            />
          )}
        </div>
      </div>

      {(exit.error || end.error) && (
        <div className="mt-1 flex justify-end gap-4">
          <ErrorText error={exit.error} />
          <ErrorText error={end.error} />
        </div>
      )}
    </header>
  );
}
