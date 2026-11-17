// The one unlock field: host password, player password, the TV's join code, or a
// one-time TV pairing code. Failed attempts are rate limited per IP.
import { NextRequest, NextResponse } from "next/server";
import { getHostPassword, getPlayerPassword } from "@/lib/auth";
import { authenticate, clearFailures, clientIp, recordFailure, retryAfterMs } from "@/lib/auth-store";
import { getDb } from "@/lib/db";
import { setSessionCookie } from "@/lib/session-cookie";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  const hostPassword = getHostPassword();
  const playerPassword = getPlayerPassword();
  if (!hostPassword) {
    return NextResponse.json(
      { ok: false, error: "HOST_PASSWORD is not configured — set it with `wrangler secret put HOST_PASSWORD` (or .env locally)" },
      { status: 500 }
    );
  }
  if (playerPassword !== null && playerPassword === hostPassword) {
    return NextResponse.json({ ok: false, error: "HOST_PASSWORD and PLAYER_PASSWORD must differ — fix the secrets" }, { status: 500 });
  }

  const db = await getDb();
  const ip = clientIp(request.headers);
  const wait = await retryAfterMs(db, ip);
  if (wait > 0) {
    const minutes = Math.ceil(wait / 60_000);
    return NextResponse.json(
      { ok: false, error: `Too many wrong tries — wait ${minutes} minute${minutes === 1 ? "" : "s"} and try again` },
      { status: 429, headers: { "Retry-After": String(Math.ceil(wait / 1000)) } }
    );
  }

  let attempt = "";
  try {
    const body = (await request.json()) as { password?: string };
    attempt = typeof body.password === "string" ? body.password : "";
  } catch {
    // fall through to the mismatch response
  }
  const role = await authenticate(db, attempt);
  if (!role) {
    await recordFailure(db, ip);
    return NextResponse.json({ ok: false, error: "That password or code didn't work" }, { status: 401 });
  }
  await clearFailures(db, ip);
  const response = NextResponse.json({ ok: true, role });
  await setSessionCookie(db, request, response, role);
  return response;
}
