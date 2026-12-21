"use client";

import { useSettings } from "@/providers/SettingsProvider";
import { useState } from "react";
import type { BoardCategory, RoundKey } from "@/lib/types";
import { advanceRound, selectClue, setAnswerSeconds, setDailyDoubles, setFirstCorrectWins, startFinalJeopardy } from "@/app/host/actions";
import { AnswerSecondsSelect } from "@/components/AnswerSecondsSelect";
import { CategoryDescriptionModal } from "@/components/CategoryDescriptionModal";
import { ConfirmButton, ErrorText, fmtMoney, useHostAction } from "./shared";

type HostBoardGridProps = {
  runId: number;
  quizId: string;
  categories: BoardCategory[];
  activeRound: RoundKey;
  unplayedCount: number;
  dailyDoubles: boolean;
  firstCorrectWins: boolean;
  answerSeconds: number;
  /** Mark the wager clues on the grid. Off by default: the host may be playing too. */
  showWagerClues: boolean;
  onShowWagerClues: (show: boolean) => void;
};

export function HostBoardGrid({
  runId,
  quizId,
  categories,
  activeRound,
  unplayedCount,
  dailyDoubles,
  firstCorrectWins,
  answerSeconds,
  showWagerClues,
  onShowWagerClues,
}: HostBoardGridProps) {
  const select = useHostAction();
  const advance = useHostAction();
  const ddToggle = useHostAction();
  const winnerToggle = useHostAction();
  const countdown = useHostAction();
  const { terms } = useSettings();
  const [modalCategory, setModalCategory] = useState<{ name: string; description: string | null } | null>(null);

  // Final Jeopardy: no grid — show the category and let the host open wagering.
  // activeClue is null here; the answer becomes visible once WAGERING starts.
  if (activeRound === "FINAL_JEOPARDY") {
    const finalCategory = categories[0] ?? null;
    return (
      <div className="flex min-h-full flex-col items-center justify-center gap-6 text-center">
        <h2 className="font-display text-4xl tracking-wide text-[var(--jq-accent)]">{terms.finalRound}</h2>

        {finalCategory ? (
          <div className="max-w-xl rounded-xl bg-[var(--jq-final)] px-10 py-6 shadow-lg">
            <p className="font-mono text-[11px] uppercase tracking-[0.25em] text-white/60">Category</p>
            <p className="mt-1 text-2xl font-bold text-white">{finalCategory.name}</p>
            {finalCategory.description && <p className="mt-2 text-sm text-white/80">{finalCategory.description}</p>}
          </div>
        ) : (
          <p className="font-semibold text-red-400">Invariant broken: this quiz has no final round category.</p>
        )}

        <p className="max-w-md text-sm text-slate-400">
          Starting opens wagering on every phone. The clue and its answer appear here once wagering begins.
        </p>

        <div className="flex flex-col items-center gap-2">
          <button
            type="button"
            onClick={() => select.exec(() => startFinalJeopardy(runId))}
            disabled={select.isPending || !finalCategory}
            className="rounded-xl bg-[var(--jq-accent)] px-8 py-3 text-xl font-bold text-black transition hover:brightness-110 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white active:translate-y-0.5 disabled:opacity-50"
          >
            {select.isPending ? "Starting…" : `Begin ${terms.finalRound}`}
          </button>
          <ErrorText error={select.error} />
        </div>
      </div>
    );
  }

  const isDouble = activeRound === "DOUBLE_JEOPARDY";
  const headerBg = isDouble
    ? "bg-[color-mix(in_srgb,var(--jq-board2)_55%,black)]"
    : "bg-[color-mix(in_srgb,var(--jq-board)_55%,black)]";
  const tileBg = isDouble ? "bg-[var(--jq-board2)]" : "bg-[var(--jq-board)]";
  const gridCols = { gridTemplateColumns: `repeat(${Math.max(categories.length, 1)}, minmax(0, 1fr))` };
  const rowOrds = [...new Set(categories.flatMap((c) => c.clues.map((cl) => cl.ord)))].sort((a, b) => a - b);

  return (
    <div className="mx-auto max-w-6xl">
      {/* A phone can't fit six columns: one row of values per category instead. */}
      <ul className="space-y-2 md:hidden">
        {categories.map((category) => (
          <li key={category.id} className={`${headerBg} rounded-lg p-2`}>
            <button
              type="button"
              onClick={() => setModalCategory({ name: category.name, description: category.description })}
              title="Show category description"
              className="mb-1.5 block w-full text-left text-sm font-bold text-white"
            >
              {category.name}
            </button>
            <div className="grid grid-cols-5 gap-1.5">
              {category.clues.map((cell) => (
                <button
                  key={cell.id}
                  type="button"
                  onClick={() => select.exec(() => selectClue(runId, cell.id))}
                  disabled={cell.isPlayed || select.isPending}
                  className={`relative rounded py-3 text-sm font-bold ${
                    cell.isPlayed ? "bg-black/30 text-slate-500 line-through" : `${tileBg} text-[var(--jq-accent)]`
                  }`}
                >
                  {cell.value != null ? fmtMoney(cell.value) : "?"}
                  {showWagerClues && cell.isDailyDouble && (
                    <span className="absolute right-0.5 top-0.5 font-mono text-[9px]">DD</span>
                  )}
                </button>
              ))}
            </div>
          </li>
        ))}
      </ul>

      <div className="hidden gap-2 md:grid" style={gridCols}>
        {categories.map((category) => (
          <button
            key={category.id}
            type="button"
            onClick={() => setModalCategory({ name: category.name, description: category.description })}
            title="Show category description"
            className={`${headerBg} min-h-14 rounded-t-lg p-2.5 text-center transition-all hover:brightness-125`}
          >
            <span className="line-clamp-2 text-sm font-bold leading-tight text-white">{category.name}</span>
          </button>
        ))}

        {rowOrds.map((ord) =>
          categories.map((category) => {
            const cell = category.clues.find((c) => c.ord === ord);
            if (!cell) return <div key={`${category.id}-${ord}`} />;
            return (
              <button
                key={cell.id}
                type="button"
                onClick={() => select.exec(() => selectClue(runId, cell.id))}
                disabled={cell.isPlayed || select.isPending}
                className={`relative rounded-lg p-4 text-center transition-all disabled:cursor-not-allowed ${
                  cell.isPlayed ? "bg-slate-800 opacity-40" : `${tileBg} hover:brightness-110`
                }`}
              >
                <span
                  className={`text-xl font-bold ${
                    cell.isPlayed ? "text-slate-500 line-through" : "text-[var(--jq-accent)]"
                  }`}
                >
                  {cell.value != null ? fmtMoney(cell.value) : "?"}
                </span>
                {showWagerClues && cell.isDailyDouble && (
                  <span
                    title={`${terms.wagerClue} — only you can see this`}
                    className="absolute right-1 top-1 rounded bg-black/60 px-1 py-px font-mono text-[9px] font-bold tracking-widest text-[var(--jq-accent)] ring-1 ring-inset ring-[var(--jq-accent)]/40"
                  >
                    DD
                  </span>
                )}
              </button>
            );
          })
        )}
      </div>
      <ErrorText error={select.error} className="mt-2 text-center" />

      <div className="mt-6 flex flex-col items-center gap-2">
        {unplayedCount === 0 ? (
          <button
            type="button"
            onClick={() => advance.exec(() => advanceRound(runId))}
            disabled={advance.isPending}
            className="rounded-xl bg-[var(--jq-accent)] px-8 py-3 text-lg font-bold text-black transition hover:brightness-110 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white active:translate-y-0.5 disabled:opacity-50"
          >
            {advance.isPending ? "Advancing…" : "Next Round →"}
          </button>
        ) : (
          <ConfirmButton
            label={`End round early (${unplayedCount} clue${unplayedCount === 1 ? "" : "s"} left)`}
            confirmLabel="Sure? End round now"
            onConfirm={() => advance.exec(() => advanceRound(runId, true))}
            disabled={advance.isPending}
            className="rounded-lg border border-line bg-panel px-4 py-1.5 text-xs font-semibold text-slate-400 transition-colors hover:bg-white/5 hover:text-slate-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--jq-accent)] disabled:opacity-50"
            armedClassName="rounded-lg border border-amber-500 bg-amber-500/10 px-4 py-1.5 text-xs font-bold text-amber-300 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-400 disabled:opacity-50"
          />
        )}
        <ErrorText error={advance.error} />

        <button
          type="button"
          onClick={() => ddToggle.exec(() => setDailyDoubles(quizId, !dailyDoubles))}
          disabled={ddToggle.isPending}
          title={dailyDoubles ? `Turn off to play ${terms.wagerClue} clues as regular clues (no wagering)` : `${terms.wagerClue} clues are off — they play at face value`}
          className={`rounded-lg border px-4 py-1.5 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--jq-accent)] disabled:opacity-50 ${
            dailyDoubles
              ? "border-[var(--jq-accent)]/40 bg-panel text-[var(--jq-accent)] hover:bg-white/5"
              : "border-line bg-panel text-slate-400 hover:bg-white/5 hover:text-slate-200"
          }`}
        >
          {terms.wagerClue} clues: {dailyDoubles ? "On" : "Off"}
        </button>
        <ErrorText error={ddToggle.error} />

        {dailyDoubles && (
          <button
            type="button"
            aria-pressed={showWagerClues}
            onClick={() => onShowWagerClues(!showWagerClues)}
            title={showWagerClues ? "Hide them if you're playing too" : "Mark them on this board. Leave hidden if you're playing too"}
            className="rounded-lg border border-line bg-panel px-4 py-1.5 text-xs font-semibold text-slate-400 transition-colors hover:bg-white/5 hover:text-slate-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--jq-accent)]"
          >
            {showWagerClues ? "Hide" : "Show"} where {terms.wagerClue} clues are
          </button>
        )}

        <button
          type="button"
          onClick={() => winnerToggle.exec(() => setFirstCorrectWins(quizId, !firstCorrectWins))}
          disabled={winnerToggle.isPending}
          title={
            firstCorrectWins
              ? "Only the first Correct answer scores. Turn off to let every Correct answer score"
              : "Every Correct answer scores. Turn on so only the first Correct answer scores"
          }
          className={`rounded-lg border px-4 py-1.5 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--jq-accent)] disabled:opacity-50 ${
            firstCorrectWins
              ? "border-[var(--jq-accent)]/40 bg-panel text-[var(--jq-accent)] hover:bg-white/5"
              : "border-line bg-panel text-slate-400 hover:bg-white/5 hover:text-slate-200"
          }`}
        >
          One winner per clue: {firstCorrectWins ? "On" : "Off"}
        </button>
        <ErrorText error={winnerToggle.error} />

        <AnswerSecondsSelect
          value={answerSeconds}
          disabled={countdown.isPending}
          onChange={(seconds) => countdown.exec(() => setAnswerSeconds(quizId, seconds))}
        />
        <ErrorText error={countdown.error} />
      </div>

      {modalCategory && (
        <CategoryDescriptionModal
          categoryName={modalCategory.name}
          description={modalCategory.description}
          onClose={() => setModalCategory(null)}
        />
      )}
    </div>
  );
}
