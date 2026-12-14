"use client";

import type { ResultRow } from "@/lib/types";
import { endGame, returnToBoard } from "@/app/host/actions";
import { AnswerBox, Chip, ClueMeta, ErrorText, fmtDelta, useHostAction, type HostClue } from "./shared";

type ResultPhaseViewProps = {
  runId: number;
  activeClue: HostClue | null;
  revealAnswer: string | null;
  results: ResultRow[] | null;
};

export function ResultPhaseView({ runId, activeClue, revealAnswer, results }: ResultPhaseViewProps) {
  const next = useHostAction();
  const rows = results ?? [];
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

        {results === null ? (
          <p className="py-4 text-center text-sm text-red-400">Invariant broken: RESULT phase without results.</p>
        ) : rows.length === 0 ? (
          <p className="py-4 text-center text-sm text-slate-400">No submissions for this clue.</p>
        ) : (
          <ul className="space-y-2">
            {rows.map((r, i) => (
              <li
                key={r.playerId}
                className={`flex items-center justify-between gap-3 rounded-lg border px-3 py-2 ${
                  r.verdict === "CORRECT"
                    ? "border-green-600 bg-green-900/40"
                    : r.verdict === "INCORRECT"
                      ? "border-red-600 bg-red-900/40"
                      : "border-line bg-white/5"
                }`}
              >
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
                <span
                  className={`pop-in shrink-0 font-display text-lg tracking-wide ${
                    r.scoreDelta && r.scoreDelta > 0
                      ? "text-green-400"
                      : r.scoreDelta && r.scoreDelta < 0
                        ? "text-red-400"
                        : "text-slate-400"
                  }`}
                  style={{ animationDelay: `${i * 70}ms` }}
                >
                  {fmtDelta(r.scoreDelta)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="flex flex-col items-center gap-2">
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
