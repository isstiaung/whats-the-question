"use client";

import type { HostSubmission, JudgeVerdict } from "@/lib/types";
import { finalizeClue, judgeRemaining, judgeSubmission } from "@/app/host/actions";
import { answerState } from "@/lib/machines";
import { AnswerBox, Chip, ClueMeta, ErrorText, fmtTime, useHostAction, type HostClue } from "./shared";

type JudgingPhaseViewProps = {
  runId: number;
  activeClue: HostClue;
  submissions: HostSubmission[];
  /** One winner per clue: a Correct answer after an earlier Correct one scores 0. */
  oneWinner: boolean;
};

const money = (n: number) => `$${n.toLocaleString()}`;

/** Points a verdict applies — mirrors finalizeClue. */
function deltaFor(verdict: JudgeVerdict, stake: number): number {
  return verdict === "CORRECT" ? stake : verdict === "INCORRECT" ? -stake : 0;
}

function fmtSigned(n: number): string {
  return n > 0 ? `+${money(n)}` : n < 0 ? `−${money(-n)}` : "$0";
}

const VERDICTS: { verdict: JudgeVerdict; label: string; idle: string; active: string }[] = [
  {
    verdict: "CORRECT",
    label: "✓ Correct",
    idle: "border-green-700/60 text-green-300 hover:bg-green-900/40",
    active: "border-green-500 bg-green-700 text-white",
  },
  {
    verdict: "INCORRECT",
    label: "✗ Incorrect",
    idle: "border-red-700/60 text-red-300 hover:bg-red-900/40",
    active: "border-red-500 bg-red-700 text-white",
  },
  {
    verdict: "NO_SCORE",
    label: "Skip",
    idle: "border-line text-slate-300 hover:bg-white/10",
    active: "border-slate-300 bg-slate-600 text-white",
  },
];

export function JudgingPhaseView({ runId, activeClue, submissions, oneWinner }: JudgingPhaseViewProps) {
  const finalize = useHostAction();
  const bulk = useHostAction();
  const isWagerClue = activeClue.isWagerClue || activeClue.isFinal;
  // Player-SKIPPED rows carry no stake and are not judgeable; ANSWERED and
  // NO_ANSWER rows (a wager with no answer) must all get a verdict first —
  // finalizeClue refuses otherwise.
  const judgeable = submissions.filter((s) => answerState(s) !== "SKIPPED");
  const remaining = judgeable.filter((s) => answerState(s) === "UNJUDGED").length;
  const allJudged = remaining === 0;

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <ClueMeta clue={activeClue} />

      <div className="rounded-xl border border-line bg-panel px-5 py-4 text-center">
        <p className="font-clue text-lg text-white">{activeClue.question}</p>
      </div>

      <AnswerBox answer={activeClue.answer} />

      <div className="rounded-xl border border-line bg-panel p-4">
        <h3 className="mb-3 font-display text-xl tracking-wide text-[var(--wtq-accent)]">Judges&apos; table</h3>

        {submissions.length === 0 ? (
          <p className="py-4 text-center text-sm text-slate-400">
            No submissions received — apply scores to move on.
          </p>
        ) : (
          <div className="space-y-3">
            {submissions.map((s, i) => (
              <JudgeRow
                key={s.id}
                runId={runId}
                submission={s}
                isWagerClue={isWagerClue}
                clueValue={activeClue.value}
                // Submissions arrive in submission order: an earlier Correct answer means this one would score 0.
                fasterCorrect={oneWinner ? (submissions.slice(0, i).find((e) => e.verdict === "CORRECT")?.playerName ?? null) : null}
              />
            ))}
          </div>
        )}

        {remaining > 0 && judgeable.length > 1 && (
          <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-line pt-3">
            <span className="text-sm text-slate-300">
              {remaining === judgeable.length ? "Mark all as" : `Mark the other ${remaining} as`}
            </span>
            <button
              type="button"
              onClick={() => bulk.exec(() => judgeRemaining(runId, "INCORRECT"))}
              disabled={bulk.isPending}
              className="rounded-lg border border-red-700/60 px-3 py-1 text-sm font-bold text-red-300 transition-colors hover:bg-red-900/40 disabled:opacity-50"
            >
              ✗ Incorrect
            </button>
            <button
              type="button"
              onClick={() => bulk.exec(() => judgeRemaining(runId, "NO_SCORE"))}
              disabled={bulk.isPending}
              className="rounded-lg border border-line px-3 py-1 text-sm font-bold text-slate-300 transition-colors hover:bg-white/10 disabled:opacity-50"
            >
              Skip
            </button>
            <ErrorText error={bulk.error} className="w-full" />
          </div>
        )}
      </div>

      <div className="flex flex-col items-center gap-2">
        <button
          type="button"
          onClick={() => finalize.exec(() => finalizeClue(runId))}
          disabled={finalize.isPending || !allJudged}
          className={`rounded-xl px-8 py-3 text-xl font-bold transition focus-visible:outline-2 focus-visible:outline-offset-2 ${
            allJudged
              ? "bg-[var(--wtq-accent)] text-black hover:brightness-110 focus-visible:outline-white active:translate-y-0.5 disabled:opacity-50"
              : "cursor-not-allowed border border-line bg-panel text-slate-500 focus-visible:outline-[var(--wtq-accent)]"
          }`}
        >
          {finalize.isPending ? "Applying…" : "Apply Scores & Show Result"}
        </button>
        {!allJudged && (
          <p className="text-xs text-slate-400">
            {remaining} answer{remaining === 1 ? "" : "s"} still need{remaining === 1 ? "s" : ""} a verdict —
            players who skipped are exempt.
          </p>
        )}
        <ErrorText error={finalize.error} />
      </div>
    </div>
  );
}

type JudgeRowProps = {
  runId: number;
  submission: HostSubmission;
  isWagerClue: boolean;
  clueValue: number | null;
  /** Under the one-winner rule: who already has an earlier Correct answer (this one would score 0). */
  fasterCorrect: string | null;
};

function JudgeRow({ runId, submission: s, isWagerClue, clueValue, fasterCorrect }: JudgeRowProps) {
  const judge = useHostAction();
  const playerSkipped = s.status === "SKIPPED";
  // Wager clues stake the wager (missing wager = 0); regular clues the value.
  const stake = isWagerClue ? (s.wager ?? 0) : (clueValue ?? 0);

  const frame = playerSkipped
    ? "border-line bg-stage/40"
    : s.verdict === "CORRECT"
      ? "border-green-600 bg-green-900/40"
      : s.verdict === "INCORRECT"
        ? "border-red-600 bg-red-900/40"
        : s.verdict === "NO_SCORE"
          ? "border-slate-500 bg-white/10"
          : "border-line bg-white/5";

  return (
    <div className={`rounded-lg border p-3 ${frame}`}>
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-bold text-white">{s.playerName}</span>
        {s.wager != null && <Chip tone="amber">wagered {money(s.wager)}</Chip>}
        <span className="text-xs text-slate-400">{fmtTime(s.submittedAt)}</span>

        <div className="ml-auto flex flex-wrap items-center gap-1.5">
          {playerSkipped ? (
            <Chip tone="slate">Player skipped · $0</Chip>
          ) : (
            VERDICTS.map((v) => {
              const active = s.verdict === v.verdict;
              return (
                <button
                  key={v.verdict}
                  type="button"
                  aria-pressed={active}
                  title={active ? "Click again to clear" : undefined}
                  // Clicking the selected verdict again clears it.
                  onClick={() => judge.exec(() => judgeSubmission(runId, s.id, active ? "CLEAR" : v.verdict))}
                  disabled={judge.isPending}
                  className={`rounded-lg border px-3 py-1 text-sm font-bold transition-colors disabled:opacity-50 ${
                    active ? v.active : v.idle
                  }`}
                >
                  {v.label}{" "}
                  <span className="font-normal opacity-80">
                    {fmtSigned(v.verdict === "CORRECT" && fasterCorrect ? 0 : deltaFor(v.verdict, stake))}
                  </span>
                </button>
              );
            })
          )}
        </div>
      </div>

      {s.status === "ANSWERED" && <p className="mt-2 text-lg text-white">&ldquo;{s.answerText}&rdquo;</p>}
      {s.verdict === "CORRECT" && fasterCorrect && (
        <p className="mt-1 text-sm text-amber-300">Right, but {fasterCorrect} was faster · $0</p>
      )}
      {s.status === "NO_ANSWER" && (
        <p className="mt-2">
          <Chip tone="amber">No answer{s.wager != null ? ` (wagered ${money(s.wager)})` : ""}</Chip>
          <span className="ml-2 text-xs text-slate-400">the wager is still at stake — give a verdict</span>
        </p>
      )}

      <ErrorText error={judge.error} className="mt-1" />
    </div>
  );
}
