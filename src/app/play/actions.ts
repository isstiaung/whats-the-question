"use server";

import { getDb, GameError } from "@/lib/db";
import * as game from "@/lib/game";
import { requirePlayer } from "@/lib/server-auth";
import type { ActionResult } from "@/lib/types";

async function wrap<T extends object>(fn: (db: D1Database) => Promise<T | void>): Promise<ActionResult<T>> {
  try {
    await requirePlayer();
    const db = await getDb();
    const value = await fn(db);
    return { ok: true, ...((value ?? {}) as T) };
  } catch (err) {
    if (err instanceof GameError) return { ok: false, error: err.message };
    console.error("play action failed:", err);
    return { ok: false, error: err instanceof Error ? err.message : "Unexpected error" };
  }
}

/** Joins the currently followed run (rejoins by name within the same run). */
export async function joinRun(name: string): Promise<ActionResult<{ playerId: number; runId: number }>> {
  return wrap((db) => game.joinRun(db, name));
}

export async function submitWager(runId: number, playerId: number, clueId: string, amount: number): Promise<ActionResult> {
  return wrap((db) => game.submitWager(db, runId, playerId, clueId, amount));
}

export async function submitAnswer(runId: number, playerId: number, clueId: string, answerText: string): Promise<ActionResult> {
  return wrap((db) => game.submitAnswer(db, runId, playerId, clueId, answerText));
}

export async function skipClue(runId: number, playerId: number, clueId: string): Promise<ActionResult> {
  return wrap((db) => game.skipClue(db, runId, playerId, clueId));
}
