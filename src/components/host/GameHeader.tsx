"use client";

import { useSettings } from "@/providers/SettingsProvider";
import type { Phase, RoundKey } from "@/lib/types";
import { roundLabel } from "@/lib/settings";
import { endGame, exitToLobby, newJoinCode, setJoinOverlay } from "@/app/host/actions";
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
  /** Phones join with this (the TV shows it as a QR). Null once the game is over. */
  joinCode: string | null;
  /** The join QR is currently full screen on the TV. */
  joinOverlay: boolean;
};

export function GameHeader({ title, label, activeRound, phase, runId, isGameOver, joinCode, joinOverlay }: GameHeaderProps) {
  const exit = useHostAction();
  const end = useHostAction();
  const rotate = useHostAction();
  const overlay = useHostAction();
  const { terms } = useSettings();

  return (
    <header className="shrink-0 border-b border-line bg-panel px-3 py-2 md:px-5 md:py-3">
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
        <div className="min-w-0">
          <h1 className="truncate font-display text-xl tracking-wide md:text-2xl text-[var(--wtq-accent)]">{title}</h1>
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

        {joinCode && (
          <div className="flex items-center gap-2 rounded-lg border border-line bg-black/20 px-3 py-1.5">
            <span className="font-mono text-[11px] uppercase tracking-[0.25em] text-slate-400">Join code</span>
            <span className="font-mono text-sm font-bold tracking-widest text-white">
              {joinCode.slice(0, 3)} {joinCode.slice(3)}
            </span>
            <ConfirmButton
              label="New"
              confirmLabel="Sure? New code"
              title="Makes a fresh code (the TV's QR updates). Phones already in stay in."
              onConfirm={() => rotate.exec(() => newJoinCode())}
              disabled={rotate.isPending}
              className="rounded px-1.5 py-0.5 text-xs font-semibold text-slate-400 hover:bg-white/5 hover:text-white focus-visible:outline-2 focus-visible:outline-[var(--wtq-accent)] disabled:opacity-50"
              armedClassName="rounded bg-amber-500/10 px-1.5 py-0.5 text-xs font-bold text-amber-300 focus-visible:outline-2 focus-visible:outline-amber-400 disabled:opacity-50"
            />
            {phase === "BOARD" && (
              <button
                type="button"
                onClick={() => overlay.exec(() => setJoinOverlay(!joinOverlay))}
                disabled={overlay.isPending}
                title={joinOverlay ? "Take the join QR off the TV" : "Show the join QR full screen on the TV (hides when you pick a clue)"}
                className={`rounded px-1.5 py-0.5 text-xs font-semibold focus-visible:outline-2 focus-visible:outline-[var(--wtq-accent)] disabled:opacity-50 ${
                  joinOverlay ? "bg-[var(--wtq-accent)] text-black" : "text-slate-400 hover:bg-white/5 hover:text-white"
                }`}
              >
                {joinOverlay ? "Hide from TV" : "Show on TV"}
              </button>
            )}
          </div>
        )}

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

      {(exit.error || end.error || rotate.error || overlay.error) && (
        <div className="mt-1 flex justify-end gap-4">
          <ErrorText error={exit.error} />
          <ErrorText error={end.error} />
          <ErrorText error={rotate.error} />
          <ErrorText error={overlay.error} />
        </div>
      )}
    </header>
  );
}
