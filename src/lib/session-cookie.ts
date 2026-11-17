import type { NextRequest, NextResponse } from "next/server";
import { AUTH_COOKIE, AUTH_MAX_AGE, issueToken, type Role } from "@/lib/auth";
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
  response.cookies.set(AUTH_COOKIE, await issueToken(await getSigningKey(db), role, email), {
    httpOnly: true,
    sameSite: "lax",
    secure: isHttps(request), // phones join over plain http://<LAN-IP> in local dev
    path: "/",
    maxAge: AUTH_MAX_AGE,
  });
}
