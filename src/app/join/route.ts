// QR target: /join?code=XXXXXX (the TV shows it). A valid join code signs the
// phone in as a player and lands it on /play. Same rate limit as /api/unlock.
import { NextRequest, NextResponse } from "next/server";
import { AUTH_COOKIE } from "@/lib/auth";
import { clearFailures, clientIp, matchJoinCode, recordFailure, resolveRole, retryAfterMs } from "@/lib/auth-store";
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
  const ip = clientIp(request.headers);
  if ((await retryAfterMs(db, ip)) > 0) return fail("too-many");

  const code = request.nextUrl.searchParams.get("code") ?? "";
  // Only join codes are accepted here — never passwords or TV pairing codes in a URL.
  if (!(await matchJoinCode(db, code))) {
    await recordFailure(db, ip);
    return fail("bad-code");
  }
  await clearFailures(db, ip);
  const response = NextResponse.redirect(play);
  await setSessionCookie(db, request, response, "player");
  return response;
}
