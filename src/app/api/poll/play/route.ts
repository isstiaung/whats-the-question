import { NextRequest, NextResponse } from "next/server";
import { PLAYER_COOKIE } from "@/lib/auth";
import { resolvePlayer } from "@/lib/auth-store";
import { getDb } from "@/lib/db";
import { pollPlay } from "@/lib/queries";

export const dynamic = "force-dynamic";

/**
 * The phone's single poll. WHICH player comes from the signed wtq_player cookie
 * set at join — never from the query string, so no phone can read another
 * player's answer or wager.
 */
export async function GET(request: NextRequest) {
  const db = await getDb();
  const self = await resolvePlayer(db, request.cookies.get(PLAYER_COOKIE)?.value);
  // A replaced device learns only that it's playing elsewhere — nothing of the player.
  const payload = self?.replaced
    ? await pollPlay(db, null, { playingElsewhere: true })
    : await pollPlay(db, self?.playerId ?? null);
  return NextResponse.json(payload);
}
