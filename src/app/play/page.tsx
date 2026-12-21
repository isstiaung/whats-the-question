"use client";

import type { CSSProperties } from "react";
import { usePlayerData } from "@/hooks/usePlayerData";
import { ConnectionBadge } from "@/components/ConnectionBadge";
import { useWakeLock } from "@/hooks/useWakeLock";
import { playScreen } from "@/lib/machines";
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
    activeRound,
    isGameOver,
    // Latest poll + loading
    payload,
    isLoading,
    connection,
    receivedAt,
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

  // The phone's whole flow is one pure function of identity + poll (src/lib/machines.ts),
  // so the e2e test can assert what every phone shows at every step.
  const screen = playScreen({ hydrated: isHydrated, storedPlayerId: playerId, payload, loading: isLoading });

  const renderContent = () => {
    if (screen === "LOADING") return <LoadingScreen />;
    if (screen === "JOIN") {
      return <LoginForm theme={quiz ? theme : null} onLogin={login} playingElsewhere={payload?.playingElsewhere ?? false} />;
    }
    if (screen === "NEW_RUN") return <NewRunView onJoinNew={logout} />;
    if (screen === "GAME_OVER") return <GameOverView playerName={name} finalScore={score} theme={theme} />;

    // The clue screens need a confirmed player, a run and a clue; playScreen
    // guarantees them, these checks let TypeScript see it.
    // Act as the player the server confirmed (from the signed jq_player cookie),
    // not the localStorage hint.
    const actingId = payload?.me?.player.id ?? null;
    if (screen === "WAITING" || actingId === null || !activeClue || runId === null) {
      return <WaitingView playerName={name} score={score} roundLabel={roundLabel} />;
    }

    if (screen === "WAGER") {
      return (
        <WagerForm
          key={activeClue.id}
          runId={runId}
          playerId={actingId}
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

    if (screen === "ANSWER") {
      return (
        <AnswerForm
          key={activeClue.id}
          runId={runId}
          playerId={actingId}
          clueId={activeClue.id}
          question={activeClue.question ?? ""}
          imageUrl={activeClue.imageUrl}
          categoryName={activeClue.categoryName}
          value={activeClue.value}
          isDailyDouble={activeClue.isDailyDouble}
          isFinal={activeClue.isFinal}
          currentWager={currentWager}
          hasSubmitted={hasSubmitted}
          hasSkipped={hasSkipped}
          submittedAnswer={currentSubmission?.answerText ?? null}
          timeLeftMs={payload?.timeLeftMs ?? null}
          receivedAt={receivedAt}
          onSaved={refetch}
        />
      );
    }

    if (screen === "JUDGING") {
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

    if (screen === "RESULT") {
      return (
        <ResultView
          playerName={name}
          score={score}
          verdict={currentSubmission?.verdict ?? null}
          scoreChange={scoreChange}
          submittedAnswer={currentSubmission?.answerText ?? null}
          hasSkipped={hasSkipped}
          beatenBy={currentSubmission?.beatenBy ?? null}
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
      <ConnectionBadge connection={connection} strip />
      {renderContent()}
    </div>
  );
}
