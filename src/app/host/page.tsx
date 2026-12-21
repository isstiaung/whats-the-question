"use client";

import { useState } from "react";
import { useHostData } from "@/hooks/useHostData";
import { useWakeLock } from "@/hooks/useWakeLock";
import { useAudioPlayback } from "@/hooks/useAudioPlayback";
import { ConnectionBadge } from "@/components/ConnectionBadge";
import { useThemeVars } from "@/providers/SettingsProvider";
import { oneWinner } from "@/lib/scoring";
import {
  GameHeader,
  GameOverPanel,
  HostBoardGrid,
  HostLobby,
  JudgingPhaseView,
  QuestionPhaseView,
  ResultPhaseView,
  Scoreboard,
  WageringPhaseView,
} from "@/components/host";

/** The app theme's stage color (set on <html> by the root layout). */
const STAGE = "var(--jq-stage)";

export default function HostPage() {
  const {
    data,
    run,
    quiz,
    theme,
    rules,
    categories,
    players,
    submissions,
    activeClue,
    wagerCount,
    answeredCount,
    unplayedCount,
    lobby,
    phase,
    isBoardPhase,
    isWageringPhase,
    isQuestionPhase,
    isJudgingPhase,
    isResultPhase,
    isGameOver,
    connection,
    receivedAt,
  } = useHostData();

  // The host may be playing too: wager clues stay unmarked unless they ask. Kept
  // here because the grid unmounts for every clue.
  const [showWagerClues, setShowWagerClues] = useState(false);

  // Theme music (if the host uploaded one in Settings) while players are answering.
  useAudioPlayback(isQuestionPhase);
  // Hosting from a phone: don't let it fall asleep between clues.
  useWakeLock(!!run && !isGameOver);

  const cssVars = useThemeVars(quiz ? theme : null);

  // Round-tinted page background derived from the quiz theme; the plain stage
  // for chrome (lobby, game over). Matches the old blue/red/purple tinting.
  const background =
    !run || isGameOver
      ? STAGE
      : run.activeRound === "JEOPARDY"
        ? `color-mix(in srgb, var(--jq-board) 25%, ${STAGE})`
        : run.activeRound === "DOUBLE_JEOPARDY"
          ? `color-mix(in srgb, var(--jq-board2) 25%, ${STAGE})`
          : `color-mix(in srgb, var(--jq-final) 25%, ${STAGE})`;

  return (
    <div className="min-h-screen text-white" style={{ ...cssVars, backgroundColor: background }}>
      <ConnectionBadge connection={connection} />
      {!data ? (
        <div className="flex h-screen items-center justify-center">
          <div className="text-center">
            <div className="mx-auto mb-4 h-12 w-12 animate-spin rounded-full border-b-2 border-[var(--jq-accent)]" />
            <p className="font-mono text-[11px] uppercase tracking-[0.25em] text-slate-400">Cueing the control room…</p>
          </div>
        </div>
      ) : run ? (
        // A phone scrolls the page as one column; from md up the panels scroll on their own.
        <div className="flex min-h-dvh flex-col md:h-screen">
          <GameHeader
            title={theme.title}
            label={run.label}
            activeRound={run.activeRound}
            phase={run.phase}
            runId={run.id}
            isGameOver={isGameOver}
            joinCode={data.joinCode}
            joinOverlay={data.joinOverlay}
          />

          <div className="flex flex-1 flex-col md:min-h-0 md:flex-row">
            <main className="min-w-0 flex-1 p-3 md:overflow-y-auto md:p-6">
              {isGameOver ? (
                <div className="mx-auto max-w-5xl space-y-10">
                  <GameOverPanel players={players} theme={theme} highlights={data.highlights} />
                  {lobby && <HostLobby lobby={lobby} embedded />}
                </div>
              ) : (
                <>
                  {isBoardPhase && (
                    <HostBoardGrid
                      runId={run.id}
                      quizId={run.quizId}
                      categories={categories}
                      activeRound={run.activeRound}
                      unplayedCount={unplayedCount}
                      dailyDoubles={rules.dailyDoubles}
                      firstCorrectWins={rules.firstCorrectWins}
                      answerSeconds={rules.answerSeconds}
                      showWagerClues={showWagerClues}
                      onShowWagerClues={setShowWagerClues}
                    />
                  )}
                  {isWageringPhase && activeClue && (
                    <WageringPhaseView
                      runId={run.id}
                      activeClue={activeClue}
                      wagerCount={wagerCount}
                      playerCount={players.length}
                    />
                  )}
                  {isQuestionPhase && activeClue && (
                    <QuestionPhaseView
                      runId={run.id}
                      activeClue={activeClue}
                      submissions={submissions}
                      answeredCount={answeredCount}
                      playerCount={players.length}
                      timeLeftMs={data.timeLeftMs}
                      receivedAt={receivedAt}
                    />
                  )}
                  {isJudgingPhase && activeClue && (
                    <JudgingPhaseView
                      runId={run.id}
                      activeClue={activeClue}
                      submissions={submissions}
                      oneWinner={oneWinner(rules, activeClue.isFinal)}
                    />
                  )}
                  {isResultPhase && (
                    <ResultPhaseView
                      runId={run.id}
                      activeClue={activeClue}
                      revealAnswer={data.revealAnswer}
                      submissions={submissions}
                    />
                  )}
                  {(isWageringPhase || isQuestionPhase || isJudgingPhase) && !activeClue && (
                    <p className="text-center font-semibold text-red-400">
                      Invariant broken: {phase} phase with no active clue.
                    </p>
                  )}
                </>
              )}
            </main>

            {!isGameOver && (
              <aside className="shrink-0 border-t border-line bg-panel p-4 md:w-72 md:overflow-y-auto md:border-l md:border-t-0">
                <Scoreboard runId={run.id} players={players} activeClueValue={activeClue?.value ?? null} />
              </aside>
            )}
          </div>
        </div>
      ) : lobby ? (
        <HostLobby lobby={lobby} />
      ) : (
        <div className="flex h-screen items-center justify-center">
          <p className="font-semibold text-red-400">Invariant broken: no run and no lobby data.</p>
        </div>
      )}
    </div>
  );
}
