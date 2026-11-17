"use client";

import { useSettings } from "@/providers/SettingsProvider";
import { revealQuestion } from "@/app/host/actions";
import { AnswerBox, ErrorText, fmtMoney, useHostAction, type HostClue } from "./shared";

type WageringPhaseViewProps = {
  runId: number;
  activeClue: HostClue;
  wagerCount: number;
  playerCount: number;
};

export function WageringPhaseView({ runId, activeClue, wagerCount, playerCount }: WageringPhaseViewProps) {
  const reveal = useHostAction();
  const { terms } = useSettings();
  const pct = playerCount > 0 ? Math.min(100, Math.round((wagerCount / playerCount) * 100)) : 0;

  return (
    <div className="flex min-h-full flex-col items-center justify-center gap-6 text-center">
      <div>
        <p className="font-mono text-[11px] uppercase tracking-[0.25em] text-slate-400">Category</p>
        <h2 className="mt-1 font-display text-4xl tracking-wide text-[var(--wtq-accent)]">{activeClue.categoryName}</h2>
      </div>

      <span
        className={`rounded-full px-5 py-1.5 text-lg font-bold ring-1 ring-inset ${
          activeClue.isFinal
            ? "bg-purple-500/15 text-purple-300 ring-purple-500/40"
            : "bg-amber-500/15 text-amber-300 ring-amber-500/40"
        }`}
      >
        {activeClue.isFinal ? terms.finalRound : `${terms.wagerClue}!`}
      </span>

      {activeClue.isWagerClue && activeClue.value != null && (
        <p className="text-sm text-slate-400">
          Original value <span className="font-bold text-white">{fmtMoney(activeClue.value)}</span>
        </p>
      )}

      <div className="w-full max-w-md rounded-xl border border-line bg-panel p-4">
        <p className="text-lg text-slate-200">
          <span
            className={`mr-2 inline-block h-2 w-2 rounded-full bg-[var(--wtq-accent)] align-middle ${
              wagerCount < playerCount ? "pulse-dot" : ""
            }`}
          />
          <span className="font-display text-2xl tracking-wide text-[var(--wtq-accent)]">{wagerCount}</span>
          <span className="text-slate-400"> of </span>
          <span className="font-bold text-white">{playerCount}</span>
          <span className="text-slate-400"> wagers in</span>
        </p>
        <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-line">
          <div className="h-full rounded-full bg-[var(--wtq-accent)] transition-all" style={{ width: `${pct}%` }} />
        </div>
      </div>

      <div className="w-full max-w-xl">
        <AnswerBox answer={activeClue.answer} />
      </div>

      <div className="flex flex-col items-center gap-2">
        <button
          type="button"
          onClick={() => reveal.exec(() => revealQuestion(runId))}
          disabled={reveal.isPending}
          className="rounded-xl bg-[var(--wtq-accent)] px-8 py-3 text-xl font-bold text-black transition hover:brightness-110 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white active:translate-y-0.5 disabled:opacity-50"
        >
          {reveal.isPending ? "Revealing…" : "Reveal Question"}
        </button>
        <p className="text-xs text-slate-400">Revealing closes wagering — you don&apos;t have to wait for everyone.</p>
        <ErrorText error={reveal.error} />
      </div>
    </div>
  );
}
