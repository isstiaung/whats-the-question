"use client";

import { useCallback, useEffect, useSyncExternalStore } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { connectionOf, fetchPoll } from "@/lib/client-net";
import { POLL_MS, type PlayPayload } from "@/lib/types";
import { DEFAULT_THEME } from "@/lib/theme";

const PLAYER_KEY = "jeopardy_player_v2";
const IDENTITY_EVENT = "jeopardy-identity-changed";

type StoredPlayer = { playerId: number; runId: number };

// localStorage identity as an external store (SSR-safe, no setState-in-effect).
let cachedRaw: string | null = null;
let cachedValue: StoredPlayer | null = null;

function getSnapshot(): StoredPlayer | null {
  const raw = localStorage.getItem(PLAYER_KEY);
  if (raw === cachedRaw) return cachedValue;
  cachedRaw = raw;
  if (!raw) {
    cachedValue = null;
    return null;
  }
  try {
    const parsed = JSON.parse(raw) as StoredPlayer;
    cachedValue = typeof parsed.playerId === "number" && typeof parsed.runId === "number" ? parsed : null;
  } catch {
    cachedValue = null;
  }
  return cachedValue;
}

function subscribe(callback: () => void): () => void {
  window.addEventListener("storage", callback);
  window.addEventListener(IDENTITY_EVENT, callback);
  return () => {
    window.removeEventListener("storage", callback);
    window.removeEventListener(IDENTITY_EVENT, callback);
  };
}

// Who the player is comes from the signed jq_player cookie, not the URL.
const fetchPlay = () => fetchPoll<PlayPayload>("/api/poll/play");

/** Single poll for the phone controller, plus localStorage identity. */
export function usePlayerData() {
  const queryClient = useQueryClient();
  const stored = useSyncExternalStore(subscribe, getSnapshot, () => null);
  const isHydrated = useSyncExternalStore(
    subscribe,
    () => true,
    () => false
  );

  const login = useCallback((playerId: number, runId: number) => {
    localStorage.setItem(PLAYER_KEY, JSON.stringify({ playerId, runId }));
    window.dispatchEvent(new Event(IDENTITY_EVENT));
  }, []);

  const logout = useCallback(() => {
    localStorage.removeItem(PLAYER_KEY);
    window.dispatchEvent(new Event(IDENTITY_EVENT));
    queryClient.removeQueries({ queryKey: ["poll", "play"] });
  }, [queryClient]);

  const playerId = stored?.playerId ?? null;
  const query = useQuery({
    queryKey: ["poll", "play", playerId],
    queryFn: fetchPlay,
    enabled: isHydrated,
    refetchInterval: POLL_MS,
    refetchIntervalInBackground: false,
    staleTime: POLL_MS - 200,
  });
  const data = query.data;

  // Stale identity (db reset, other environment): drop it so LoginForm shows.
  // logout() only touches localStorage/query cache — no React state is set here.
  useEffect(() => {
    if (data?.playerNotFound && stored) logout();
  }, [data?.playerNotFound, stored, logout]);

  const run = data?.run ?? null;
  const phase = run?.phase ?? null;
  const activeRound = run?.activeRound ?? null;
  const me = data?.me ?? null;

  return {
    playerId,
    isLoggedIn: !!stored && !!me,
    /** True when a stored identity exists but the first poll hasn't landed yet — show a spinner, not the login form. */
    isIdentityPending: !!stored && !data,
    hasStoredIdentity: !!stored,
    isHydrated,
    login,
    logout,
    run,
    runId: run?.id ?? null,
    quiz: data?.quiz ?? null,
    theme: data?.quiz?.theme ?? DEFAULT_THEME,
    player: me?.player ?? null,
    playerName: me?.player.name ?? null,
    score: me?.player.score ?? 0,
    currentSubmission: me?.submission ?? null,
    currentWager: me?.wager ?? null,
    maxWager: me?.maxWager ?? null,
    scoreChange: me?.submission?.scoreDelta ?? null,
    hasSubmitted: !!me?.submission,
    hasSkipped: me?.submission?.status === "SKIPPED",
    hasWagered: me?.wager !== null && me?.wager !== undefined,
    activeClue: data?.activeClue ?? null,
    activeClueId: run?.activeClueId ?? null,
    newRunAvailable: data?.newRunAvailable ?? false,
    phase,
    activeRound,
    isBoardPhase: phase === "BOARD",
    isWageringPhase: phase === "WAGERING",
    isQuestionPhase: phase === "QUESTION",
    isJudgingPhase: phase === "JUDGING",
    isResultPhase: phase === "RESULT",
    isFinalRound: activeRound === "FINAL_JEOPARDY",
    isGameOver: activeRound === "GAME_OVER" || run?.status === "COMPLETED",
    /** The latest poll, for playScreen(). */
    payload: data ?? null,
    isLoading: query.isLoading,
    connection: connectionOf(query),
    /** When the latest poll landed (the countdown runs from it). */
    receivedAt: query.dataUpdatedAt,
    refetch: query.refetch,
  };
}
