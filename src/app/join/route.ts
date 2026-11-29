// QR target: /join?code=XXXXXX (the TV shows it). A valid join code signs the
// phone in as a player and lands it on /play. Deliberately outside the failed-
// attempt limit: every phone at a party shares one IP, so ten scans of a stale
// QR would otherwise lock the whole household out — correct codes included.
// Guessing is hopeless anyway (31^6 codes, new every game) and only yields the
// player role the TV hands out. /api/unlock keeps the limit for passwords and
// TV pairing codes.
import { NextRequest, NextResponse } from "next/server";
import { AUTH_COOKIE } from "@/lib/auth";
import { matchJoinCode, resolveRole } from "@/lib/auth-store";
import { getDb } from "@/lib/db";
import { setSessionCookie } from "@/lib/session-cookie";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const db = await getDb();
  const play = new URL("/play", request.url);
  // Already signed in as host or player (e.g. the host scanning to play along): keep that session.
  const current = await resolveRole(db, request.cookies.get(AUTH_COOKIE)?.value);
  if (current === "host" || current === "player") return NextResponse.redirect(play);

  const fail = (reason: string) => {
    const url = new URL("/unlock", request.url);
    url.searchParams.set("from", "/play");
    url.searchParams.set("notice", reason);
    return NextResponse.redirect(url);
  };
  const code = request.nextUrl.searchParams.get("code") ?? "";
  // Only join codes are accepted here — never passwords or TV pairing codes in a URL.
  if (!(await matchJoinCode(db, code))) return fail("bad-code");
  const response = NextResponse.redirect(play);
  await setSessionCookie(db, request, response, "player");
  return response;
}
