import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { pollPlay } from "@/lib/queries";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const raw = request.nextUrl.searchParams.get("playerId");
  const playerId = raw ? Number.parseInt(raw, 10) : null;
  const db = await getDb();
  const payload = await pollPlay(db, Number.isNaN(playerId) ? null : playerId);
  return NextResponse.json(payload);
}
