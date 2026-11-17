"use client";

import type { CSSProperties } from "react";
import { usePlayerData } from "@/hooks/usePlayerData";
import { useWakeLock } from "@/hooks/useWakeLock";
import { roundLabel as labelFor } from "@/lib/settings";
import { useSettings, useThemeVars } from "@/providers/SettingsProvider";
import {
  AnswerForm,
  GameOverView,
  JudgingWaitView,
  LoadingScreen,
  LoginForm,
  NewRunView,
  ResultView,
  WagerForm,
  WaitingView,
} from "@/components/play";

export default function PlayPage() {
  const {
    // Player identity
    playerId,
    isLoggedIn,
    isHydrated,
    login,
    logout,
    // Run + quiz
    runId,
    theme,
    quiz,
    // Player data
    playerName,
    score,
    // Current clue state
    currentSubmission,
    currentWager,
    maxWager,
    hasSubmitted,
    hasSkipped,
    scoreChange,
    activeClue,
    newRunAvailable,
    // Phase / round helpers
    activeRound,
    isBoardPhase,
    isWageringPhase,
    isQuestionPhase,
    isJudgingPhase,
    isResultPhase,
    isGameOver,
    // Loading
    isLoading,
    refetch,
  } = usePlayerData();

  // Keep the phone screen awake for the whole game (released once it's over).
  useWakeLock(isLoggedIn && !isGameOver);

  // The current round's board color, resolved from the theme vars below.
  const roundColor =
    activeRound === "JEOPARDY"
      ? "var(--jq-board)"
      : activeRound === "DOUBLE_JEOPARDY"
        ? "var(--jq-board2)"
        : activeRound === "FINAL_JEOPARDY" || activeRound === "GAME_OVER"
          ? "var(--jq-final)"
          : "var(--jq-accent)";

  const { terms } = useSettings();
  const themeVars = { ...useThemeVars(quiz ? theme : null), "--jq-round": roundColor } as CSSProperties;

  const roundLabel = activeRound ? labelFor(terms, activeRound) : "";
  const name = playerName ?? "Player";

  const renderContent = () => {
    // Hydrating identity from localStorage.
    if (!isHydrated) return <LoadingScreen />;

    // No stored identity → join screen.
    if (playerId === null) return <LoginForm theme={quiz ? theme : null} onLogin={login} />;

    // A different, joinable run is now the followed run: offer the jump
    // (instead of any game-over / waiting content).
    if (newRunAvailable) return <NewRunView onJoinNew={logout} />;

    // Stored identity, but the poll hasn't confirmed the player yet.
    if (!isLoggedIn) {
      return isLoading ? <LoadingScreen /> : <LoginForm theme={quiz ? theme : null} onLogin={login} />;
    }

    if (isGameOver) return <GameOverView playerName={name} finalScore={score} theme={theme} />;

    // Board phase (or no active clue): wait for the host to pick a clue.
    if (isBoardPhase || !activeClue || runId === null) {
      return <WaitingView playerName={name} score={score} roundLabel={roundLabel} />;
    }

    if (isWageringPhase) {
      return (
        <WagerForm
          key={activeClue.id}
          runId={runId}
          playerId={playerId}
          clueId={activeClue.id}
          categoryName={activeClue.categoryName}
          maxWager={maxWager}
          currentScore={score}
          currentWager={currentWager}
          isFinal={activeClue.isFinal}
          isDailyDouble={activeClue.isDailyDouble}
          onSaved={refetch}
        />
      );
    }

    if (isQuestionPhase) {
      return (
        <AnswerForm
          key={activeClue.id}
          runId={runId}
          playerId={playerId}
          clueId={activeClue.id}
          question={activeClue.question ?? ""}
          categoryName={activeClue.categoryName}
          value={activeClue.value}
          isDailyDouble={activeClue.isDailyDouble}
          isFinal={activeClue.isFinal}
          currentWager={currentWager}
          hasSubmitted={hasSubmitted}
          hasSkipped={hasSkipped}
          submittedAnswer={currentSubmission?.answerText ?? null}
          onSaved={refetch}
        />
      );
    }

    if (isJudgingPhase) {
      return (
        <JudgingWaitView
          playerName={name}
          score={score}
          categoryName={activeClue.categoryName}
          submittedAnswer={currentSubmission?.answerText ?? null}
          hasSkipped={hasSkipped}
        />
      );
    }

    if (isResultPhase) {
      return (
        <ResultView
          playerName={name}
          score={score}
          isCorrect={currentSubmission?.isCorrect ?? null}
          scoreChange={scoreChange}
          submittedAnswer={currentSubmission?.answerText ?? null}
          hasSkipped={hasSkipped}
        />
      );
    }

    // Fallback while phases transition.
    return <WaitingView playerName={name} score={score} roundLabel={roundLabel} />;
  };

  // The wrapper owns the --jq-* theme vars and the stage-black backdrop so
  // there is never a flash of unthemed background between screens.
  return (
    <div style={themeVars} className="min-h-screen bg-stage">
      {renderContent()}
    </div>
  );
}
