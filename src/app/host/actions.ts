"use server";

import { getDb, GameError } from "@/lib/db";
import * as game from "@/lib/game";
import { requireHost } from "@/lib/server-auth";
import { rotateJoinCode } from "@/lib/auth-store";
import type { ActionResult, JudgeVerdict, RoundKey, Verdict } from "@/lib/types";

async function wrap<T extends object>(fn: (db: D1Database) => Promise<T | void>): Promise<ActionResult<T>> {
  try {
    await requireHost();
    const db = await getDb();
    const value = await fn(db);
    return { ok: true, ...((value ?? {}) as T) };
  } catch (err) {
    if (err instanceof GameError) return { ok: false, error: err.message };
    console.error("host action failed:", err);
    return { ok: false, error: "Something went wrong — try again" };
  }
}

export async function startRun(quizId: string, label?: string): Promise<ActionResult<{ runId: number }>> {
  return wrap(async (db) => ({ runId: await game.startRun(db, quizId, label) }));
}

export async function resumeRun(runId: number): Promise<ActionResult> {
  return wrap((db) => game.resumeRun(db, runId));
}

export async function endGame(runId: number): Promise<ActionResult> {
  return wrap((db) => game.endGame(db, runId));
}

export async function exitToLobby(): Promise<ActionResult> {
  return wrap((db) => game.exitToLobby(db));
}

export async function selectClue(runId: number, clueId: string): Promise<ActionResult> {
  return wrap((db) => game.selectClue(db, runId, clueId));
}

export async function startFinalJeopardy(runId: number): Promise<ActionResult> {
  return wrap((db) => game.startFinalJeopardy(db, runId));
}

export async function revealQuestion(runId: number): Promise<ActionResult> {
  return wrap((db) => game.revealQuestion(db, runId));
}

export async function lockSubmissions(runId: number): Promise<ActionResult> {
  return wrap((db) => game.lockSubmissions(db, runId));
}

export async function judgeSubmission(runId: number, submissionId: number, verdict: Verdict): Promise<ActionResult> {
  return wrap((db) => game.judgeSubmission(db, runId, submissionId, verdict));
}

/** Gives every not-yet-judged answer on the active clue the same verdict. */
export async function judgeRemaining(runId: number, verdict: "INCORRECT" | "NO_SCORE"): Promise<ActionResult<{ judged: number }>> {
  return wrap(async (db) => ({ judged: await game.judgeRemaining(db, runId, verdict) }));
}

export async function finalizeClue(runId: number): Promise<ActionResult> {
  return wrap((db) => game.finalizeClue(db, runId));
}

/** Corrects a verdict while the result is showing, and re-scores the clue. */
export async function fixVerdict(runId: number, submissionId: number, verdict: JudgeVerdict): Promise<ActionResult> {
  return wrap((db) => game.fixVerdict(db, runId, submissionId, verdict));
}

export async function returnToBoard(runId: number): Promise<ActionResult> {
  return wrap((db) => game.returnToBoard(db, runId));
}

export async function advanceRound(runId: number, force = false): Promise<ActionResult<{ newRound: RoundKey }>> {
  return wrap(async (db) => ({ newRound: await game.advanceRound(db, runId, force) }));
}

export async function adjustScore(runId: number, playerId: number, delta: number): Promise<ActionResult> {
  return wrap((db) => game.adjustScore(db, runId, playerId, delta));
}

export async function setDailyDoubles(quizId: string, enabled: boolean): Promise<ActionResult> {
  return wrap((db) => game.setDailyDoubles(db, quizId, enabled));
}

export async function setFirstCorrectWins(quizId: string, enabled: boolean): Promise<ActionResult> {
  return wrap((db) => game.setFirstCorrectWins(db, quizId, enabled));
}

export async function setAnswerSeconds(quizId: string, seconds: number): Promise<ActionResult> {
  return wrap((db) => game.setAnswerSeconds(db, quizId, seconds));
}

/** New phone join code (the TV's QR updates on its next poll). Phones already in stay signed in. */
export async function newJoinCode(): Promise<ActionResult<{ joinCode: string }>> {
  return wrap(async (db) => ({ joinCode: await rotateJoinCode(db) }));
}

/** Show/hide the full-screen join QR on the TV. */
export async function setJoinOverlay(show: boolean): Promise<ActionResult> {
  return wrap((db) => game.setJoinOverlay(db, show));
}
