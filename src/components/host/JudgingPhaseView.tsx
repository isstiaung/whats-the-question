"use client";

import type { HostSubmission, QuizRules } from "@/lib/types";
import { finalizeClue, judgeSubmission } from "@/app/host/actions";
import { AnswerBox, Chip, ClueMeta, ErrorText, fmtTime, useHostAction, type HostClue } from "./shared";

type JudgingPhaseViewProps = {
  runId: number;
  activeClue: HostClue;
  submissions: HostSubmission[];
  rules: QuizRules;
};

export function JudgingPhaseView({ runId, activeClue, submissions, rules }: JudgingPhaseViewProps) {
  const finalize = useHostAction();
  const isWagerClue = activeClue.isWagerClue || activeClue.isFinal;
  // SKIPPED rows carry no stake and are not judgeable; ANSWERED and NO_ANSWER
  // rows (a wager with no answer) must all get a verdict before finalizing.
  const judgeable = submissions.filter((s) => s.status !== "SKIPPED");
  const remaining = judgeable.filter((s) => s.isCorrect === null).length;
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
            {submissions.map((s) => (
              <JudgeRow
                key={s.id}
                runId={runId}
                submission={s}
                isWagerClue={isWagerClue}
                clueValue={activeClue.value}
                penalizeIncorrect={rules.penalizeIncorrect}
              />
            ))}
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
            {remaining} submission{remaining === 1 ? "" : "s"} still need{remaining === 1 ? "s" : ""} a verdict —
            skipped players are exempt.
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
  penalizeIncorrect: boolean;
};

function JudgeRow({ runId, submission: s, isWagerClue, clueValue, penalizeIncorrect }: JudgeRowProps) {
  const judge = useHostAction();
  const isSkipped = s.status === "SKIPPED";

  // Stake preview — mirrors finalizeClue: wager clues stake the wager (missing
  // wager = 0) and always penalize; regular clues stake the value and only
  // penalize when the quiz rules say so.
  const stake = isWagerClue ? (s.wager ?? 0) : (clueValue ?? 0);
  const penalized = isWagerClue || penalizeIncorrect;
  const gain = `+$${stake.toLocaleString()}`;
  const loss = penalized ? `−$${stake.toLocaleString()}` : "$0";
  const lossNote = penalized ? "" : " (no penalty)";

  const frame = isSkipped
    ? "border-line bg-stage/40"
    : s.isCorrect === true
      ? "border-green-600 bg-green-900/40"
      : s.isCorrect === false
        ? "border-red-600 bg-red-900/40"
        : "border-line bg-white/5";

  return (
    <div className={`rounded-lg border p-3 ${frame}`}>
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-bold text-white">{s.playerName}</span>
        {s.wager != null && <Chip tone="amber">wagered ${s.wager.toLocaleString()}</Chip>}
        <span className="text-xs text-slate-400">{fmtTime(s.submittedAt)}</span>

        <div className="ml-auto flex items-center gap-2">
          {isSkipped ? (
            <Chip tone="slate">Skipped</Chip>
          ) : s.isCorrect !== null ? (
            <>
              <Chip tone={s.isCorrect ? "green" : "red"}>{s.isCorrect ? "Correct" : "Incorrect"}</Chip>
              <button
                type="button"
                onClick={() => judge.exec(() => judgeSubmission(runId, s.id, "CLEAR"))}
                disabled={judge.isPending}
                className="text-xs text-slate-400 underline transition-colors hover:text-white disabled:opacity-50"
              >
                undo
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={() => judge.exec(() => judgeSubmission(runId, s.id, "CORRECT"))}
                disabled={judge.isPending}
                className="rounded bg-green-700 px-3 py-1 text-sm font-bold text-white transition-colors hover:bg-green-600 disabled:opacity-50"
              >
                ✓ Correct
              </button>
              <button
                type="button"
                onClick={() => judge.exec(() => judgeSubmission(runId, s.id, "INCORRECT"))}
                disabled={judge.isPending}
                className="rounded bg-red-700 px-3 py-1 text-sm font-bold text-white transition-colors hover:bg-red-600 disabled:opacity-50"
              >
                ✗ Incorrect
              </button>
            </>
          )}
        </div>
      </div>

      {s.status === "ANSWERED" && <p className="mt-2 text-lg text-white">&ldquo;{s.answerText}&rdquo;</p>}
      {s.status === "NO_ANSWER" && (
        <p className="mt-2">
          <Chip tone="amber">No answer{s.wager != null ? ` (wagered $${s.wager.toLocaleString()})` : ""}</Chip>
          <span className="ml-2 text-xs text-slate-400">the wager is still at stake — give a verdict</span>
        </p>
      )}

      {!isSkipped && (
        <p className="mt-2 text-xs text-slate-400">
          {s.isCorrect === null ? (
            <>
              At finalize: correct <span className="font-display text-sm tracking-wide text-green-400">{gain}</span> · incorrect{" "}
              <span className={`font-display text-sm tracking-wide ${penalized ? "text-red-400" : "text-slate-300"}`}>{loss}</span>
              {lossNote}
            </>
          ) : s.isCorrect ? (
            <>
              Will apply <span className="font-display text-sm tracking-wide text-green-400">{gain}</span>
            </>
          ) : (
            <>
              Will apply <span className={`font-display text-sm tracking-wide ${penalized ? "text-red-400" : "text-slate-300"}`}>{loss}</span>
              {lossNote}
            </>
          )}
        </p>
      )}

      <ErrorText error={judge.error} className="mt-1" />
    </div>
  );
}
