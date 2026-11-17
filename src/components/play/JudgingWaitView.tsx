"use client";

import { EYEBROW, PhoneHeader, STAGE, StandByLine } from "./ui";

type JudgingWaitViewProps = {
  playerName: string;
  score: number;
  categoryName: string;
  submittedAnswer: string | null;
  hasSkipped: boolean;
};

export function JudgingWaitView({
  playerName,
  score,
  categoryName,
  submittedAnswer,
  hasSkipped,
}: JudgingWaitViewProps) {
  return (
    <div className={`min-h-screen ${STAGE} flex flex-col`}>
      <PhoneHeader left={playerName} leftSub={categoryName} score={score} scoreLabel="Score" />

      <main className="flex-1 flex flex-col items-center justify-center p-6">
        <div className="show-card w-full max-w-sm px-6 py-8 text-center">
          <p className={`${EYEBROW} mb-4`}>Stand by</p>

          <StandByLine>
            <span className="font-clue text-lg text-slate-200">
              Judges are checking answers&hellip;
            </span>
          </StandByLine>

          <div className="mt-6 bg-black/30 border border-line rounded-xl p-4">
            {hasSkipped ? (
              <p className="text-slate-400">You skipped this question</p>
            ) : submittedAnswer ? (
              <>
                <p className={`${EYEBROW} mb-2`}>Your answer</p>
                <p className="font-clue text-white text-xl">&ldquo;{submittedAnswer}&rdquo;</p>
              </>
            ) : (
              <p className="text-slate-400">No answer submitted</p>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}
