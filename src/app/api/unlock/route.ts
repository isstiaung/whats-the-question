import { NextRequest, NextResponse } from "next/server";
import { AUTH_COOKIE, AUTH_MAX_AGE, computeAuthToken, getHostPassword, getPlayerPassword, type Role } from "@/lib/auth";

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
    return NextResponse.json(
      { ok: false, error: "HOST_PASSWORD and PLAYER_PASSWORD must differ — fix the secrets" },
      { status: 500 }
    );
  }
  let attempt = "";
  try {
    const body = (await request.json()) as { password?: string };
    attempt = typeof body.password === "string" ? body.password.trim() : "";
  } catch {
    // fall through to the mismatch response
  }
  const role: Role | null =
    attempt === hostPassword ? "host" : playerPassword !== null && attempt === playerPassword ? "player" : null;
  if (!role) {
    return NextResponse.json({ ok: false, error: "Wrong password" }, { status: 401 });
  }
  const response = NextResponse.json({ ok: true, role });
  const https =
    request.nextUrl.protocol === "https:" || request.headers.get("x-forwarded-proto")?.includes("https") === true;
  response.cookies.set(AUTH_COOKIE, await computeAuthToken(attempt), {
    httpOnly: true,
    sameSite: "lax",
    secure: https, // phones join over plain http://<LAN-IP> in local dev
    path: "/",
    maxAge: AUTH_MAX_AGE,
  });
  return response;
}
