import { cookies, headers } from "next/headers";
import type { NextRequest, NextResponse } from "next/server";
import { AUTH_COOKIE, AUTH_MAX_AGE, PLAYER_COOKIE, issuePlayerToken, issueToken, type Role } from "@/lib/auth";
import { getSigningKey } from "@/lib/auth-store";

export function isHttps(request: NextRequest): boolean {
  return request.nextUrl.protocol === "https:" || request.headers.get("x-forwarded-proto")?.includes("https") === true;
}

/** Sets a fresh signed session cookie for `role` (hosts: plus their email) on the response. */
export async function setSessionCookie(
  db: D1Database,
  request: NextRequest,
  response: NextResponse,
  role: Role,
  email: string | null = null
): Promise<void> {
  // Fresh key: a cookie issued from a cached key just after "Sign out all devices"
  // would be dead on arrival.
  response.cookies.set(AUTH_COOKIE, await issueToken(await getSigningKey(db, Date.now(), true), role, email), {
    httpOnly: true,
    sameSite: "lax",
    secure: isHttps(request), // phones join over plain http://<LAN-IP> in local dev
    path: "/",
    maxAge: AUTH_MAX_AGE,
  });
}

/** HTTPS as seen from a server action (POSTs always carry Origin; x-forwarded-proto covers proxies). */
async function actionIsHttps(): Promise<boolean> {
  const h = await headers();
  return (h.get("origin") ?? "").startsWith("https:") || (h.get("x-forwarded-proto") ?? "").includes("https");
}

/** From a server action: records which player this browser now is (see PLAYER_COOKIE). */
export async function setPlayerCookie(db: D1Database, runId: number, playerId: number, deviceNonce: string): Promise<void> {
  const token = await issuePlayerToken(await getSigningKey(db, Date.now(), true), runId, playerId, deviceNonce);
  (await cookies()).set(PLAYER_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: await actionIsHttps(),
    path: "/",
    maxAge: AUTH_MAX_AGE,
  });
}
