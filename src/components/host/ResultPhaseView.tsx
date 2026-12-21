"use client";

import { useState } from "react";
import type { HostSubmission } from "@/lib/types";
import { endGame, fixVerdict, returnToBoard } from "@/app/host/actions";
import { ClueImage } from "@/components/ClueImage";
import { ACTION_BAR, AnswerBox, Chip, ClueMeta, ErrorText, fmtDelta, useHostAction, VERDICTS, type HostClue } from "./shared";

type ResultPhaseViewProps = {
  runId: number;
  activeClue: HostClue | null;
  revealAnswer: string | null;
  submissions: HostSubmission[];
};

export function ResultPhaseView({ runId, activeClue, revealAnswer, submissions: rows }: ResultPhaseViewProps) {
  const next = useHostAction();
  const correctCount = rows.filter((r) => r.verdict === "CORRECT").length;
  const incorrectCount = rows.filter((r) => r.verdict === "INCORRECT").length;
  const skippedCount = rows.filter((r) => r.verdict === "NO_SCORE" || r.status === "SKIPPED").length;
  const isFinal = activeClue?.isFinal ?? false;

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      {activeClue && <ClueMeta clue={activeClue} />}

      {activeClue?.question && (
        <div className="rounded-xl border border-line bg-panel px-5 py-4 text-center">
          <p className="font-clue text-lg text-white">{activeClue.question}</p>
          <ClueImage url={activeClue.imageUrl} className="mt-3 max-h-60" />
        </div>
      )}

      <AnswerBox answer={revealAnswer ?? activeClue?.answer ?? null} />

      <div className="rounded-xl border border-line bg-panel p-4">
        <div className="mb-3 flex items-center justify-between">
          <h3 className="font-display text-xl tracking-wide text-[var(--wtq-accent)]">The reveal</h3>
          <p className="text-sm text-slate-300">
            <span className="font-bold text-green-400">{correctCount}</span> correct ·{" "}
            <span className="font-bold text-red-400">{incorrectCount}</span> incorrect ·{" "}
            <span className="font-bold text-slate-200">{skippedCount}</span> skipped
          </p>
        </div>

        {rows.length === 0 ? (
          <p className="py-4 text-center text-sm text-slate-400">No submissions for this clue.</p>
        ) : (
          <ul className="space-y-2">
            {rows.map((r, i) => (
              <ResultRow key={r.id} runId={runId} submission={r} index={i} />
            ))}
          </ul>
        )}
      </div>

      <div className={ACTION_BAR}>
        <button
          type="button"
          onClick={() => next.exec(() => (isFinal ? endGame(runId) : returnToBoard(runId)))}
          disabled={next.isPending}
          className="rounded-xl bg-[var(--wtq-accent)] px-8 py-3 text-xl font-bold text-black transition hover:brightness-110 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white active:translate-y-0.5 disabled:opacity-50"
        >
          {next.isPending ? "Working…" : isFinal ? "End Game 🎉" : "Back to Board"}
        </button>
        <ErrorText error={next.error} />
      </div>
    </div>
  );
}

/** One answer in the reveal. "Fix" corrects its verdict; the server re-scores the whole clue. */
function ResultRow({ runId, submission: r, index }: { runId: number; submission: HostSubmission; index: number }) {
  const fix = useHostAction();
  const [fixing, setFixing] = useState(false);
  return (
    <li
      className={`rounded-lg border px-3 py-2 ${
        r.verdict === "CORRECT"
          ? "border-green-600 bg-green-900/40"
          : r.verdict === "INCORRECT"
            ? "border-red-600 bg-red-900/40"
            : "border-line bg-white/5"
      }`}
    >
      <div className="flex items-center justify-between gap-3">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <span className="font-bold text-white">{r.playerName}</span>
          {r.status === "SKIPPED" ? (
            <Chip tone="slate">Skipped</Chip>
          ) : r.status === "NO_ANSWER" ? (
            <Chip tone="amber">No answer</Chip>
          ) : (
            <span className="truncate text-sm text-slate-300">&ldquo;{r.answerText}&rdquo;</span>
          )}
          {r.verdict === "CORRECT" && !r.beatenBy && <Chip tone="green">Correct</Chip>}
          {r.verdict === "CORRECT" && r.beatenBy && <Chip tone="amber">Right, but {r.beatenBy} was faster</Chip>}
          {r.verdict === "INCORRECT" && <Chip tone="red">Incorrect</Chip>}
          {r.verdict === "NO_SCORE" && <Chip tone="slate">Skipped</Chip>}
          {r.wager != null && <Chip tone="amber">wagered ${r.wager.toLocaleString()}</Chip>}
        </div>
        <div className="flex shrink-0 items-center gap-3">
          <span
            className={`pop-in shrink-0 font-display text-lg tracking-wide ${
              r.scoreDelta && r.scoreDelta > 0
                ? "text-green-400"
                : r.scoreDelta && r.scoreDelta < 0
                  ? "text-red-400"
                  : "text-slate-400"
            }`}
            style={{ animationDelay: `${index * 70}ms` }}
          >
            {fmtDelta(r.scoreDelta)}
          </span>
          {r.status !== "SKIPPED" && (
            <button
              type="button"
              aria-expanded={fixing}
              aria-label={`Fix the verdict for ${r.playerName}`}
              onClick={() => setFixing((v) => !v)}
              className="rounded-lg border border-line px-2.5 py-1 text-xs font-semibold text-slate-300 transition-colors hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--wtq-accent)]"
            >
              {fixing ? "Cancel" : "Fix"}
            </button>
          )}
        </div>
      </div>

      {fixing && (
        <div className="mt-2 flex flex-wrap items-center gap-1.5 border-t border-line pt-2">
          <span className="mr-1 text-xs text-slate-300">Change to</span>
          {VERDICTS.filter((v) => v.verdict !== r.verdict).map((v) => (
            <button
              key={v.verdict}
              type="button"
              disabled={fix.isPending}
              onClick={() =>
                fix.exec(async () => {
                  const result = await fixVerdict(runId, r.id, v.verdict);
                  if (result.ok) setFixing(false);
                  return result;
                })
              }
              className={`rounded-lg border px-3 py-1 text-sm font-bold transition-colors disabled:opacity-50 ${v.idle}`}
            >
              {v.label}
            </button>
          ))}
          <span className="text-xs text-slate-400">Re-scores this clue for everyone.</span>
        </div>
      )}
      <ErrorText error={fix.error} className="mt-1" />
    </li>
  );
}
