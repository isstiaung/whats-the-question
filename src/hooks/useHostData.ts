"use client";

import { useQuery } from "@tanstack/react-query";
import { POLL_MS, type HostPayload } from "@/lib/types";
import { DEFAULT_RULES, DEFAULT_THEME } from "@/lib/theme";

async function fetchHost(): Promise<HostPayload> {
  const res = await fetch("/api/poll/host");
  if (!res.ok) throw new Error(`Host poll failed: ${res.status}`);
  return res.json();
}

/** Single poll for the host control panel. */
export function useHostData() {
  const query = useQuery({
    queryKey: ["poll", "host"],
    queryFn: fetchHost,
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
    runId: run?.id ?? null,
    quiz: data?.quiz ?? null,
    theme: data?.quiz?.theme ?? DEFAULT_THEME,
    rules: data?.quiz?.rules ?? DEFAULT_RULES,
    categories: data?.categories ?? [],
    players: data?.players ?? [],
    submissions: data?.submissions ?? [],
    results: data?.results ?? null,
    activeClue: data?.activeClueFull ?? null,
    wagerCount: data?.wagerCount ?? 0,
    answeredCount: data?.answeredCount ?? 0,
    unplayedCount: data?.unplayedCount ?? 0,
    lobby: data?.lobby ?? null,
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
    refetch: query.refetch,
  };
}
