// The code field on /unlock: the TV's join code, the optional player password,
// or a one-time TV pairing code. (Hosts use Google: /auth/google.) Failed
// attempts are rate limited per IP.
import { NextRequest, NextResponse } from "next/server";
import { authenticate, clearFailures, clientIp, recordFailure, retryAfterMs } from "@/lib/auth-store";
import { getDb } from "@/lib/db";
import { setSessionCookie } from "@/lib/session-cookie";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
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
    return NextResponse.json({ ok: false, error: "That code didn't work" }, { status: 401 });
  }
  await clearFailures(db, ip);
  const response = NextResponse.json({ ok: true, role });
  await setSessionCookie(db, request, response, role);
  return response;
}
