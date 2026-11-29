"use server";

import { cookies } from "next/headers";
import { PLAYER_COOKIE } from "@/lib/auth";
import { resolvePlayer } from "@/lib/auth-store";
import { getDb, GameError } from "@/lib/db";
import * as game from "@/lib/game";
import { requirePlayer } from "@/lib/server-auth";
import { setPlayerCookie } from "@/lib/session-cookie";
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
    return { ok: false, error: "Something went wrong — try again" };
  }
}

/**
 * The player this browser IS (its signed wtq_player cookie), which must match the
 * one the request names: a phone can only ever answer, skip or wager as itself.
 */
async function requireSelf(db: D1Database, runId: unknown, playerId: unknown): Promise<void> {
  const self = await resolvePlayer(db, (await cookies()).get(PLAYER_COOKIE)?.value);
  if (!self) throw new GameError("This phone isn't in the game yet — enter your name to join");
  if (self.replaced) throw new GameError("You're now playing on another phone — enter your name to play here instead");
  if (self.playerId !== playerId || self.runId !== runId) {
    throw new GameError("This phone is playing as someone else — reload to continue as yourself");
  }
}

/** Joins the currently followed run (rejoins by name within the same run) and remembers who this browser is. */
export async function joinRun(name: string): Promise<ActionResult<{ playerId: number; runId: number }>> {
  return wrap(async (db) => {
    const { playerId, runId, deviceNonce } = await game.joinRun(db, name);
    // The nonce lives only in the httpOnly cookie — never in the response body.
    await setPlayerCookie(db, runId, playerId, deviceNonce);
    return { playerId, runId };
  });
}

export async function submitWager(runId: number, playerId: number, clueId: string, amount: number): Promise<ActionResult> {
  return wrap(async (db) => {
    await requireSelf(db, runId, playerId);
    await game.submitWager(db, runId, playerId, clueId, amount);
  });
}

export async function submitAnswer(runId: number, playerId: number, clueId: string, answerText: string): Promise<ActionResult> {
  return wrap(async (db) => {
    await requireSelf(db, runId, playerId);
    await game.submitAnswer(db, runId, playerId, clueId, answerText);
  });
}

export async function skipClue(runId: number, playerId: number, clueId: string): Promise<ActionResult> {
  return wrap(async (db) => {
    await requireSelf(db, runId, playerId);
    await game.skipClue(db, runId, playerId, clueId);
  });
}
