"use client";

import type { HostSubmission } from "@/lib/types";
import { Countdown } from "@/components/Countdown";
import { lockSubmissions } from "@/app/host/actions";
import { ClueImage } from "@/components/ClueImage";
import { ACTION_BAR, AnswerBox, Chip, ClueMeta, ErrorText, fmtTime, useHostAction, type HostClue } from "./shared";

type QuestionPhaseViewProps = {
  runId: number;
  activeClue: HostClue;
  submissions: HostSubmission[];
  answeredCount: number;
  playerCount: number;
  timeLeftMs: number | null;
  receivedAt: number;
};

export function QuestionPhaseView({
  runId,
  activeClue,
  submissions,
  answeredCount,
  playerCount,
  timeLeftMs,
  receivedAt,
}: QuestionPhaseViewProps) {
  const lock = useHostAction();

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <ClueMeta clue={activeClue} />
      {timeLeftMs !== null && (
        <p className="text-center">
          <Countdown timeLeftMs={timeLeftMs} receivedAt={receivedAt} className="font-display text-3xl" />
        </p>
      )}

      <div className="rounded-xl border border-line bg-panel p-6 text-center">
        <h2 className="font-clue text-2xl leading-relaxed text-white">{activeClue.question}</h2>
        <ClueImage url={activeClue.imageUrl} className="mt-3 max-h-60" />
      </div>

      <AnswerBox answer={activeClue.answer} compact />

      <div className="rounded-xl border border-line bg-panel p-4">
        <div className="mb-3 flex items-center justify-between">
          <h3 className="font-mono text-[11px] uppercase tracking-[0.25em] text-slate-400">Live answers</h3>
          <span className="text-sm text-slate-300">
            {answeredCount < playerCount && (
              <span className="pulse-dot mr-2 inline-block h-2 w-2 rounded-full bg-[var(--wtq-accent)] align-middle" />
            )}
            <span className="font-bold text-white">{answeredCount}</span> / {playerCount} answered
          </span>
        </div>

        {submissions.length === 0 ? (
          <p className="py-4 text-center text-sm text-slate-400">
            <span className="pulse-dot mr-2 inline-block h-2 w-2 rounded-full bg-[var(--wtq-accent)] align-middle" />
            Waiting for answers…
          </p>
        ) : (
          <ul className="space-y-2">
            {submissions.map((s) => (
              <li key={s.id} className="flex items-center justify-between gap-3 rounded-lg bg-white/5 px-3 py-2">
                <div className="flex min-w-0 items-center gap-2">
                  <span className="shrink-0 font-semibold text-white">{s.playerName}</span>
                  {/* Answer text arrives only from JUDGING (the host may be playing). */}
                  {s.status === "SKIPPED" ? <Chip tone="slate">Skipped</Chip> : <Chip tone="green">Answered</Chip>}
                </div>
                <span className="shrink-0 text-xs text-slate-400">{fmtTime(s.submittedAt)}</span>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className={ACTION_BAR}>
        <button
          type="button"
          onClick={() => lock.exec(() => lockSubmissions(runId))}
          disabled={lock.isPending}
          className="rounded-xl bg-[var(--wtq-accent)] px-8 py-3 text-xl font-bold text-black transition hover:brightness-110 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white active:translate-y-0.5 disabled:opacity-50"
        >
          {lock.isPending ? "Locking…" : "Lock answers & judge"}
        </button>
        <ErrorText error={lock.error} />
      </div>
    </div>
  );
}
