"use client";

import { useState, useTransition } from "react";
import { skipClue, submitAnswer } from "@/app/play/actions";
import { ClueImage } from "@/components/ClueImage";
import { Countdown } from "@/components/Countdown";
import { sendAction } from "@/lib/client-net";
import {
  ErrorBanner,
  EYEBROW,
  FIELD,
  formatMoney,
  PRIMARY_BTN,
  QUIET_BTN,
  STAGE,
  StandByLine,
} from "./ui";

type AnswerFormProps = {
  runId: number;
  playerId: number;
  clueId: string;
  question: string;
  imageUrl: string | null;
  categoryName: string;
  /** Face value for regular clues (null for Final Jeopardy). */
  value: number | null;
  isDailyDouble: boolean;
  isFinal: boolean;
  /** The player's saved wager for Daily Double / Final Jeopardy clues. */
  currentWager: number | null;
  hasSubmitted: boolean;
  hasSkipped: boolean;
  submittedAnswer: string | null;
  timeLeftMs: number | null;
  receivedAt: number;
  /** Called after a successful submit/skip so the page can refetch. */
  onSaved: () => void;
};

export function AnswerForm({
  runId,
  playerId,
  clueId,
  question,
  imageUrl,
  categoryName,
  value,
  isDailyDouble,
  isFinal,
  currentWager,
  hasSubmitted,
  hasSkipped,
  submittedAnswer,
  timeLeftMs,
  receivedAt,
  onSaved,
}: AnswerFormProps) {
  const [answer, setAnswer] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  // Skipping is only allowed on regular clues.
  const canSkip = !isDailyDouble && !isFinal;
  const isWagerClue = isDailyDouble || isFinal;

  const stake = isWagerClue
    ? currentWager !== null
      ? { label: "Your wager", amount: formatMoney(currentWager) }
      : { label: "No wager", amount: "$0" }
    : value !== null
      ? { label: "At stake", amount: formatMoney(value) }
      : null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const trimmed = answer.trim();
    if (!trimmed) {
      setError("Please enter your answer");
      return;
    }

    startTransition(async () => {
      const result = await sendAction(() => submitAnswer(runId, playerId, clueId, trimmed));
      if (result.ok) {
        onSaved();
      } else {
        setError(result.error);
      }
    });
  };

  const handleSkip = () => {
    setError(null);
    startTransition(async () => {
      const result = await sendAction(() => skipClue(runId, playerId, clueId));
      if (result.ok) {
        onSaved();
      } else {
        setError(result.error);
      }
    });
  };

  const header = (
    <header className="bg-black/40 px-4 py-3 border-b border-line">
      <div className="flex justify-between items-center gap-3">
        <p className="text-white font-semibold truncate">{categoryName}</p>
        {timeLeftMs !== null && (
          <Countdown timeLeftMs={timeLeftMs} receivedAt={receivedAt} className="shrink-0 font-display text-xl" />
        )}
        {stake && (
          <div className="text-right shrink-0">
            <p className="font-display text-xl leading-none text-[var(--jq-accent)]">
              {stake.amount}
            </p>
            <p className={`${EYEBROW} mt-1`}>{stake.label}</p>
          </div>
        )}
      </div>
    </header>
  );

  // The classic clue card: round board color, white slab serif, centered.
  const questionCard = (
    <div className="rounded-xl bg-[var(--jq-round)] border border-white/15 p-5 mb-6 shadow-[0_12px_32px_rgba(0,0,0,0.45)]">
      <p className="font-clue text-white text-lg leading-relaxed text-center">{question}</p>
      <ClueImage url={imageUrl} className="mt-4 max-h-64" />
    </div>
  );

  // Locked state: already skipped or already answered.
  if (hasSkipped || hasSubmitted) {
    return (
      <div className={`min-h-screen ${STAGE} flex flex-col`}>
        {header}

        <main className="flex-1 flex flex-col p-6">
          {questionCard}

          <div className="flex-1 flex flex-col items-center justify-center">
            <div className="show-card w-full max-w-sm px-6 py-8 text-center">
              {hasSkipped ? (
                <>
                  <h2 className="font-display uppercase text-2xl leading-tight text-slate-300">
                    Skipped
                  </h2>
                  <p className="text-slate-400 mt-2">No points at stake</p>
                </>
              ) : (
                <>
                  <h2 className="font-display uppercase text-2xl leading-tight text-[var(--jq-accent)]">
                    Locked in — eyes on the TV
                  </h2>
                  <p className="font-clue text-xl text-white mt-3">
                    {submittedAnswer ? <>&ldquo;{submittedAnswer}&rdquo;</> : "No answer recorded"}
                  </p>
                </>
              )}
            </div>

            <div className="mt-6">
              <StandByLine>Waiting for the host&hellip;</StandByLine>
            </div>
          </div>
        </main>
      </div>
    );
  }

  return (
    <div className={`min-h-screen ${STAGE} flex flex-col`}>
      {header}

      <main className="flex-1 flex flex-col p-6">
        {questionCard}

        <form onSubmit={handleSubmit} className="flex-1 flex flex-col">
          <div className="flex-1">
            <label htmlFor="answer" className={`${EYEBROW} block mb-2`}>
              Your answer
            </label>
            <textarea
              id="answer"
              value={answer}
              onChange={(e) => setAnswer(e.target.value)}
              placeholder="What is..."
              disabled={isPending}
              autoFocus
              rows={3}
              className={`w-full px-4 py-4 text-xl resize-none ${FIELD}`}
            />
          </div>

          {error && (
            <div className="mt-4">
              <ErrorBanner message={error} onDismiss={() => setError(null)} />
            </div>
          )}

          <div className="flex gap-3 mt-4">
            {canSkip && (
              <button
                type="button"
                onClick={handleSkip}
                disabled={isPending}
                className={`flex-1 ${QUIET_BTN}`}
              >
                {isPending ? "…" : "Skip"}
              </button>
            )}
            <button
              type="submit"
              disabled={isPending || !answer.trim()}
              className={`${canSkip ? "flex-[2]" : "w-full"} ${PRIMARY_BTN}`}
            >
              {isPending ? "Locking…" : "Lock it in"}
            </button>
          </div>
        </form>
      </main>
    </div>
  );
}
