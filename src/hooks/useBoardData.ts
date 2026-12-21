"use client";

import { useQuery } from "@tanstack/react-query";
import { connectionOf, fetchPoll } from "@/lib/client-net";
import { POLL_MS, type BoardPayload } from "@/lib/types";
import { DEFAULT_THEME } from "@/lib/theme";

const fetchBoard = () => fetchPoll<BoardPayload>("/api/poll/board");

/** Single poll for the TV view. */
export function useBoardData() {
  const query = useQuery({
    queryKey: ["poll", "board"],
    queryFn: fetchBoard,
    refetchInterval: POLL_MS,
    refetchIntervalInBackground: false,
    staleTime: POLL_MS - 200,
  });
  const data = query.data;
  const run = data?.run ?? null;
  const phase = run?.phase ?? null;
  const activeRound = run?.activeRound ?? null;
  return {
    data,
    run,
    quiz: data?.quiz ?? null,
    joinCode: data?.joinCode ?? null,
    joinOverlay: data?.joinOverlay ?? false,
    theme: data?.quiz?.theme ?? DEFAULT_THEME,
    categories: data?.categories ?? [],
    players: data?.players ?? [],
    activeClue: data?.activeClue ?? null,
    revealAnswer: data?.revealAnswer ?? null,
    results: data?.results ?? null,
    answeredCount: data?.answeredCount ?? 0,
    phase,
    activeRound,
    activeClueId: run?.activeClueId ?? null,
    hasRun: !!run,
    isBoardPhase: phase === "BOARD",
    isWageringPhase: phase === "WAGERING",
    isQuestionPhase: phase === "QUESTION",
    isJudgingPhase: phase === "JUDGING",
    isResultPhase: phase === "RESULT",
    isFinalRound: activeRound === "FINAL_JEOPARDY",
    isGameOver: activeRound === "GAME_OVER" || run?.status === "COMPLETED",
    isLoading: query.isLoading,
    connection: connectionOf(query),
    /** When the latest poll landed (the countdown runs from it). */
    receivedAt: query.dataUpdatedAt,
    refetch: query.refetch,
  };
}
