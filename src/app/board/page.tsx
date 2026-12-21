"use client";

import { useState } from "react";
import type { CSSProperties } from "react";
import { useSettings, useThemeVars } from "@/providers/SettingsProvider";
import { roundLabel } from "@/lib/settings";
import { useBoardData } from "@/hooks/useBoardData";
import { Countdown } from "@/components/Countdown";
import { Highlights } from "@/components/Highlights";
import { ClueImage } from "@/components/ClueImage";
import { ConnectionBadge } from "@/components/ConnectionBadge";
import { JoinQr, TVBoardGrid } from "@/components/board";
import type { ActiveCluePublic, Highlight, PlayerPublic, ResultRow } from "@/lib/types";

function formatScore(n: number): string {
  return n < 0 ? `−$${Math.abs(n).toLocaleString()}` : `$${n.toLocaleString()}`;
}

function formatDelta(delta: number | null): string {
  if (delta === null || delta === 0) return "$0";
  return delta > 0 ? `+$${delta.toLocaleString()}` : `−$${Math.abs(delta).toLocaleString()}`;
}

export default function BoardPage() {
  const {
    theme,
    quiz,
    joinCode,
    joinOverlay,
    hasRun,
    activeRound,
    phase,
    categories,
    players,
    activeClue,
    revealAnswer,
    results,
    answeredCount,
    isBoardPhase,
    isWageringPhase,
    isQuestionPhase,
    isJudgingPhase,
    isResultPhase,
    isFinalRound,
    isGameOver,
    isLoading,
    connection,
    receivedAt,
    data,
  } = useBoardData();

  const [showScoreOverlay, setShowScoreOverlay] = useState(false);
  // Click the small QR on the TV (if it has a pointer) to enlarge it locally.
  const [joinExpanded, setJoinExpanded] = useState(false);

  // The current round's board color, resolved from the theme vars below.
  const roundColor =
    activeRound === "ROUND_TWO"
      ? "var(--wtq-board2)"
      : activeRound === "FINAL_ROUND" || activeRound === "GAME_OVER"
        ? "var(--wtq-final)"
        : "var(--wtq-board)";

  const { appName, terms } = useSettings();
  const themeVars = { ...useThemeVars(quiz ? theme : null), "--wtq-round": roundColor } as CSSProperties;

  if (isLoading && !hasRun) {
    return (
      <div className="min-h-screen bg-stage flex items-center justify-center" style={themeVars}>
        <ConnectionBadge connection={connection} />
        <div className="animate-spin rounded-full h-16 w-16 border-b-2 border-[var(--wtq-accent)]" />
      </div>
    );
  }

  // No followable run yet: idle screen in the app theme.
  if (!hasRun) {
    return (
      <div
        className="min-h-screen bg-stage flex flex-col items-center justify-center p-8 text-center"
        style={themeVars}
      >
        <ConnectionBadge connection={connection} />
        <h1 className="text-7xl font-bold text-[var(--wtq-accent)] mb-6">{appName}</h1>
        <p className="text-2xl text-slate-400">Waiting for the host to start a game…</p>
      </div>
    );
  }

  const roundName = activeRound ? roundLabel(terms, activeRound) : "";
  const activeCategoryDescription = activeClue
    ? (categories.find((c) => c.id === activeClue.categoryId)?.description ?? null)
    : null;

  return (
    <div
      className="h-screen flex flex-col bg-[color-mix(in_srgb,var(--wtq-round)_45%,black)] text-white overflow-hidden"
      style={themeVars}
    >
      <ConnectionBadge connection={connection} />
      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-h-0">
        {isGameOver ? (
          <PodiumView players={players} quizTitle={theme.title} highlights={data?.highlights ?? []} />
        ) : isBoardPhase ? (
          isFinalRound ? (
            <FinalSplashView categoryName={activeClue?.categoryName ?? null} />
          ) : (
            <>
              <BoardHeader quizTitle={theme.title} roundName={roundName} />
              <div className="flex-1 min-h-0">
                {joinCode && players.length === 0 ? (
                  // Nobody's in yet: the board is the lobby.
                  <div className="h-full flex items-center justify-center p-6">
                    <JoinQr code={joinCode} size={300} />
                  </div>
                ) : (
                  <TVBoardGrid categories={categories} />
                )}
              </div>
            </>
          )
        ) : isWageringPhase && activeClue ? (
          <WageringView activeClue={activeClue} categoryDescription={activeCategoryDescription} />
        ) : isQuestionPhase && activeClue ? (
          <QuestionView
            activeClue={activeClue}
            answeredCount={answeredCount}
            timeLeftMs={data?.timeLeftMs ?? null}
            receivedAt={receivedAt}
          />
        ) : isJudgingPhase && activeClue ? (
          <JudgingView activeClue={activeClue} />
        ) : isResultPhase ? (
          <ResultBoardView
            activeClue={activeClue}
            revealAnswer={revealAnswer}
            results={results ?? []}
          />
        ) : null}
      </div>

      {/* Full-screen join QR: host toggle (BOARD phase only, so it never covers a question) or a local click. */}
      {joinCode && ((joinOverlay && isBoardPhase) || joinExpanded) && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-stage/95 p-8"
          onClick={() => setJoinExpanded(false)}
        >
          <JoinQr code={joinCode} size={360} />
        </div>
      )}

      {/* Score Overlay */}
      {showScoreOverlay && (
        <ScoreOverlay players={players} onClose={() => setShowScoreOverlay(false)} />
      )}

      {/* Score Bar */}
      <ScoreBar
        players={players}
        roundName={roundName}
        phase={phase}
        joinCode={players.length > 0 ? joinCode : null}
        onExpandJoin={() => setJoinExpanded(true)}
        onToggle={() => setShowScoreOverlay((v) => !v)}
      />
    </div>
  );
}

function BoardHeader({ quizTitle, roundName }: { quizTitle: string; roundName: string }) {
  return (
    <div className="px-6 pt-4 flex items-baseline justify-between shrink-0">
      <span className="text-sm text-white/50 uppercase tracking-widest">{quizTitle}</span>
      <span className="text-lg font-bold text-[var(--wtq-accent)] uppercase tracking-widest">
        {roundName}
      </span>
    </div>
  );
}

function FinalSplashView({ categoryName }: { categoryName: string | null }) {
  const { terms } = useSettings();
  return (
    <div className="flex-1 flex flex-col items-center justify-center p-8 text-center">
      <p className="text-3xl text-[var(--wtq-accent)] mb-8 tracking-widest uppercase">
        {terms.finalRound}
      </p>
      {categoryName ? (
        <>
          <p className="text-xl text-slate-400 uppercase tracking-widest mb-4">The category is</p>
          <h2 className="text-6xl font-bold text-white leading-tight max-w-5xl">{categoryName}</h2>
        </>
      ) : (
        <h2 className="text-5xl font-bold text-white leading-tight">{terms.finalRound} is next…</h2>
      )}
    </div>
  );
}

function WageringView({
  activeClue,
  categoryDescription,
}: {
  activeClue: ActiveCluePublic;
  categoryDescription: string | null;
}) {
  const { terms } = useSettings();
  return (
    <div className="flex-1 flex flex-col items-center justify-center p-8 text-center">
      {activeClue.isFinal ? (
        <p className="text-2xl text-[var(--wtq-accent)] mb-6 tracking-widest uppercase">
          {terms.finalRound}
        </p>
      ) : (
        <div className="mb-8">
          <span className="text-6xl font-bold text-[var(--wtq-accent)] animate-pulse">
            {terms.wagerClue.toUpperCase()}!
          </span>
        </div>
      )}

      <h2 className="text-5xl font-bold text-white mb-6 max-w-5xl leading-tight">
        {activeClue.categoryName}
      </h2>

      {activeClue.isFinal && categoryDescription && (
        <p className="text-2xl text-slate-300 mb-8 max-w-4xl leading-relaxed">
          {categoryDescription}
        </p>
      )}

      <p className="text-2xl text-slate-400">Place your wagers on your phones</p>
    </div>
  );
}

function ClueHeader({ activeClue }: { activeClue: ActiveCluePublic }) {
  const { terms } = useSettings();
  return (
    <div className="mb-6 shrink-0 text-center">
      <span className="text-xl text-[var(--wtq-accent)] uppercase tracking-wide">
        {activeClue.categoryName}
      </span>
      {activeClue.isWagerClue ? (
        <span className="text-xl text-[var(--wtq-accent)] ml-4">{terms.wagerClue}</span>
      ) : activeClue.isFinal ? (
        <span className="text-xl text-[var(--wtq-accent)] ml-4">{terms.finalRound}</span>
      ) : activeClue.value !== null ? (
        <span className="text-xl text-[var(--wtq-accent)] ml-4">
          ${activeClue.value.toLocaleString()}
        </span>
      ) : null}
    </div>
  );
}

function QuestionView({
  activeClue,
  answeredCount,
  timeLeftMs,
  receivedAt,
}: {
  activeClue: ActiveCluePublic;
  answeredCount: number;
  timeLeftMs: number | null;
  receivedAt: number;
}) {
  return (
    <div className={`flex-1 min-h-0 flex flex-col items-center justify-center ${activeClue.imageUrl ? "p-6" : "p-12"}`}>
      <ClueHeader activeClue={activeClue} />
      <ClueImage url={activeClue.imageUrl} className="mb-6 min-h-0 max-h-[45vh] shrink" />
      <h2
        className={`shrink-0 font-bold text-white text-center max-w-5xl ${activeClue.imageUrl ? "text-4xl leading-snug" : "text-5xl leading-relaxed"}`}
      >
        {activeClue.question}
      </h2>
      {timeLeftMs !== null && (
        <Countdown timeLeftMs={timeLeftMs} receivedAt={receivedAt} className={`shrink-0 font-display ${activeClue.imageUrl ? "mt-4 text-5xl" : "mt-10 text-6xl"}`} />
      )}
      <p className={`shrink-0 text-lg text-white/40 ${activeClue.imageUrl ? "mt-3" : "mt-10"}`}>
        {answeredCount === 1 ? "1 answer in" : `${answeredCount} answers in`}
      </p>
    </div>
  );
}

function JudgingView({ activeClue }: { activeClue: ActiveCluePublic }) {
  return (
    <div className={`flex-1 min-h-0 flex flex-col items-center justify-center ${activeClue.imageUrl ? "p-6" : "p-12"}`}>
      <ClueHeader activeClue={activeClue} />
      <ClueImage url={activeClue.imageUrl} className="mb-6 min-h-0 max-h-[45vh] shrink" />
      <h2 className="shrink-0 text-4xl font-bold text-white text-center leading-relaxed max-w-5xl mb-10">
        {activeClue.question}
      </h2>
      <div className="flex shrink-0 items-center gap-3">
        <div className="h-3 w-3 rounded-full bg-[var(--wtq-accent)] animate-pulse" />
        <p className="text-2xl text-[var(--wtq-accent)]">Judging…</p>
      </div>
    </div>
  );
}

function ResultBoardView({
  activeClue,
  revealAnswer,
  results,
}: {
  activeClue: ActiveCluePublic | null;
  revealAnswer: string | null;
  results: ResultRow[];
}) {
  return (
    <div className="flex-1 flex flex-col items-center justify-center p-12 min-h-0 overflow-y-auto">
      <ClueImage url={activeClue?.imageUrl ?? null} className="mb-6 max-h-[25vh]" />
      {activeClue?.question && (
        <p className="text-2xl text-white/70 text-center max-w-4xl leading-relaxed mb-8">
          {activeClue.question}
        </p>
      )}

      <p className="text-xl text-slate-400 mb-4 uppercase tracking-widest">
        The correct answer is
      </p>
      <h2 className="text-6xl font-bold text-emerald-400 text-center leading-tight max-w-5xl mb-10">
        {revealAnswer ?? ""}
      </h2>

      {results.length > 0 && (
        <div className="flex flex-wrap items-center justify-center gap-3 max-w-6xl">
          {results.map((row) => (
            <div
              key={row.playerId}
              className="flex items-center gap-3 bg-black/30 border border-white/10 rounded-lg px-5 py-3"
            >
              <span
                className={`text-2xl font-bold ${
                  row.verdict === "CORRECT"
                    ? "text-emerald-400"
                    : row.verdict === "INCORRECT"
                      ? "text-red-400"
                      : "text-slate-500"
                }`}
              >
                {row.verdict === "CORRECT" ? "✓" : row.verdict === "INCORRECT" ? "✗" : "—"}
              </span>
              <span className="text-xl font-semibold text-white">{row.playerName}</span>
              {row.beatenBy && <span className="text-base text-slate-400">{row.beatenBy} was faster</span>}
              <span
                className={`text-xl font-bold ${
                  row.scoreDelta !== null && row.scoreDelta > 0
                    ? "text-emerald-400"
                    : row.scoreDelta !== null && row.scoreDelta < 0
                      ? "text-red-400"
                      : "text-slate-400"
                }`}
              >
                {formatDelta(row.scoreDelta)}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function PodiumView({
  players,
  quizTitle,
  highlights,
}: {
  players: PlayerPublic[];
  quizTitle: string;
  highlights: Highlight[];
}) {
  const sorted = [...players].sort((a, b) => b.score - a.score);

  const medal = (index: number) =>
    index === 0
      ? {
          label: "1st",
          box: "bg-yellow-500/15 border-2 border-yellow-400",
          rank: "text-yellow-400",
        }
      : index === 1
        ? {
            label: "2nd",
            box: "bg-slate-300/10 border-2 border-slate-300",
            rank: "text-slate-300",
          }
        : index === 2
          ? {
              label: "3rd",
              box: "bg-amber-700/20 border-2 border-amber-600",
              rank: "text-amber-600",
            }
          : {
              label: `#${index + 1}`,
              box: "bg-white/5 border border-white/10",
              rank: "text-slate-400",
            };

  return (
    <div className="flex-1 flex flex-col items-center justify-center p-8 overflow-y-auto">
      <p className="text-xl text-slate-400 uppercase tracking-widest mb-2">{quizTitle}</p>
      <h2 className="text-6xl font-bold text-[var(--wtq-accent)] mb-12">Game Over!</h2>
      <div className="flex w-full items-center justify-center gap-12">
        <div className="space-y-4 w-full max-w-2xl">
          {sorted.map((player, index) => {
            const m = medal(index);
            return (
              <div
                key={player.id}
                className={`flex items-center justify-between px-8 py-4 rounded-lg ${m.box}`}
              >
                <div className="flex items-center gap-4">
                  <span className={`text-3xl font-bold w-16 ${m.rank}`}>{m.label}</span>
                  <span className="text-2xl font-semibold text-white">{player.name}</span>
                </div>
                <span
                  className={`text-3xl font-bold ${
                    player.score >= 0 ? "text-emerald-400" : "text-red-400"
                  }`}
                >
                  {formatScore(player.score)}
                </span>
              </div>
            );
          })}
        </div>
        {highlights.length > 0 && (
          <div className="w-full max-w-sm">
            <Highlights highlights={highlights} large />
          </div>
        )}
      </div>
    </div>
  );
}

function ScoreOverlay({
  players,
  onClose,
}: {
  players: PlayerPublic[];
  onClose: () => void;
}) {
  const sorted = [...players].sort((a, b) => b.score - a.score);

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 bg-black/80 flex flex-col items-center justify-center p-8"
    >
      <div onClick={(e) => e.stopPropagation()} className="w-full max-w-2xl">
        <h2 className="text-4xl font-bold text-[var(--wtq-accent)] mb-8 text-center">Scores</h2>
        <div className="space-y-4">
          {sorted.map((player, index) => (
            <div
              key={player.id}
              className={`flex items-center justify-between px-8 py-4 rounded-lg ${
                index === 0
                  ? "bg-[color-mix(in_srgb,var(--wtq-accent)_20%,transparent)] border-2 border-[var(--wtq-accent)]"
                  : "bg-white/5 border border-white/10"
              }`}
            >
              <div className="flex items-center gap-4">
                <span
                  className={`text-3xl font-bold ${
                    index === 0 ? "text-[var(--wtq-accent)]" : "text-slate-400"
                  }`}
                >
                  #{index + 1}
                </span>
                <span className="text-2xl font-semibold text-white">{player.name}</span>
              </div>
              <span
                className={`text-3xl font-bold ${
                  player.score >= 0 ? "text-emerald-400" : "text-red-400"
                }`}
              >
                {formatScore(player.score)}
              </span>
            </div>
          ))}
        </div>
        <p className="text-center text-slate-500 mt-6 text-sm">Tap anywhere to close</p>
      </div>
    </div>
  );
}

function ScoreBar({
  players,
  roundName,
  phase,
  joinCode,
  onExpandJoin,
  onToggle,
}: {
  players: PlayerPublic[];
  roundName: string;
  phase: string | null;
  /** Late joiners: small QR + code while the game is live. */
  joinCode: string | null;
  onExpandJoin: () => void;
  onToggle: () => void;
}) {
  return (
    <div
      onClick={onToggle}
      className="bg-black/60 border-t border-white/10 px-6 py-3 flex items-center justify-between cursor-pointer hover:bg-black/70 transition-colors"
    >
      {joinCode && (
        <button
          type="button"
          title="Show the join QR full screen"
          onClick={(e) => {
            e.stopPropagation(); // the bar itself toggles the score overlay
            onExpandJoin();
          }}
          className="mr-6 shrink-0 border-r border-white/10 pr-6 text-left"
        >
          <JoinQr code={joinCode} size={64} compact />
        </button>
      )}
      <div className="flex items-center gap-6 flex-1 overflow-x-auto">
        {players.map((player) => (
          <div key={player.id} className="flex items-center gap-2 shrink-0">
            <span className="text-sm text-slate-300 font-medium">{player.name}</span>
            <span
              className={`text-sm font-bold ${
                player.score >= 0 ? "text-emerald-400" : "text-red-400"
              }`}
            >
              {formatScore(player.score)}
            </span>
          </div>
        ))}
      </div>
      <div className="text-right shrink-0 ml-4">
        <span className="text-xs text-slate-500">{roundName}</span>
        {phase && <span className="text-xs text-slate-600 ml-2">({phase})</span>}
      </div>
    </div>
  );
}
