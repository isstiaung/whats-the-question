"use client";

import { useState } from "react";
import type { PlayerPublic } from "@/lib/types";
import { adjustScore } from "@/app/host/actions";
import { ErrorText, fmtMoney, useHostAction } from "./shared";

type ScoreboardProps = {
  runId: number;
  players: PlayerPublic[];
  /** Value of the active clue — used as the quick ± step when set. */
  activeClueValue: number | null;
};

export function Scoreboard({ runId, players, activeClueValue }: ScoreboardProps) {
  const [customRaw, setCustomRaw] = useState("");
  const parsed = Number.parseInt(customRaw, 10);
  const custom = Number.isFinite(parsed) && parsed > 0 ? parsed : null;
  const step = custom ?? activeClueValue ?? 200;
  const sorted = [...players].sort((a, b) => b.score - a.score);
  // "In the lead" only when someone is strictly ahead — no leader on a tie.
  const leaderId = sorted.length > 1 && sorted[0].score > sorted[1].score ? sorted[0].id : null;

  return (
    <div>
      <h2 className="mb-3 text-center font-mono text-[11px] uppercase tracking-[0.25em] text-slate-400">Scoreboard</h2>

      {sorted.length === 0 ? (
        <p className="text-center text-sm text-slate-400">No players yet. Phones join by scanning the QR code on the TV.</p>
      ) : (
        <div className="space-y-2">
          {sorted.map((player) => (
            <PlayerRow key={player.id} runId={runId} player={player} step={step} isLeader={player.id === leaderId} />
          ))}
        </div>
      )}

      <div className="mt-3 rounded-lg border border-line bg-stage/50 p-2.5">
        <label htmlFor="custom-adjust" className="block text-xs font-semibold text-slate-300">
          Custom ± amount
        </label>
        <div className="mt-1 flex items-center gap-1.5">
          <span className="text-sm text-slate-400">$</span>
          <input
            id="custom-adjust"
            type="number"
            min={1}
            step={100}
            value={customRaw}
            onChange={(e) => setCustomRaw(e.target.value)}
            placeholder={String(activeClueValue ?? 200)}
            className="w-full min-w-0 rounded border border-line bg-stage px-2 py-1 text-base text-white md:text-sm placeholder:text-slate-500 focus:border-[var(--wtq-accent)] focus:outline-none"
          />
          {custom !== null && (
            <button
              type="button"
              onClick={() => setCustomRaw("")}
              className="shrink-0 rounded text-xs text-slate-400 underline hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--wtq-accent)]"
            >
              clear
            </button>
          )}
        </div>
        <p className="mt-1 text-[11px] leading-tight text-slate-500">
          {custom !== null
            ? `± buttons apply $${custom.toLocaleString()}`
            : activeClueValue != null
              ? `± buttons use the clue value ($${activeClueValue.toLocaleString()})`
              : "± buttons apply $200"}
        </p>
      </div>
    </div>
  );
}

function PlayerRow({
  runId,
  player,
  step,
  isLeader,
}: {
  runId: number;
  player: PlayerPublic;
  step: number;
  isLeader: boolean;
}) {
  const adjust = useHostAction();

  return (
    <div className="rounded-lg border border-line bg-stage/50 p-2.5">
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          {isLeader && (
            <p className="font-mono text-[9px] uppercase tracking-[0.25em] text-[var(--wtq-accent)]">In the lead</p>
          )}
          <span className="block truncate text-sm font-semibold text-white">{player.name}</span>
        </div>
        <span
          className={`shrink-0 font-display text-lg tracking-wide ${
            isLeader ? "text-[var(--wtq-accent)]" : player.score < 0 ? "text-red-400" : "text-white"
          }`}
        >
          {fmtMoney(player.score)}
        </span>
      </div>
      <div className="mt-1.5 flex gap-1.5">
        <button
          type="button"
          onClick={() => adjust.exec(() => adjustScore(runId, player.id, -step))}
          disabled={adjust.isPending}
          className="flex-1 rounded bg-red-700 px-1 py-2 text-xs font-bold md:py-1 text-white transition-colors hover:bg-red-600 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-red-400 disabled:opacity-50"
        >
          −${step.toLocaleString()}
        </button>
        <button
          type="button"
          onClick={() => adjust.exec(() => adjustScore(runId, player.id, step))}
          disabled={adjust.isPending}
          className="flex-1 rounded bg-green-700 px-1 py-2 text-xs font-bold md:py-1 text-white transition-colors hover:bg-green-600 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-green-400 disabled:opacity-50"
        >
          +${step.toLocaleString()}
        </button>
      </div>
      <ErrorText error={adjust.error} className="mt-1" />
    </div>
  );
}
