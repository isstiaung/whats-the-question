import type { NextRequest, NextResponse } from "next/server";
import { AUTH_COOKIE, AUTH_MAX_AGE, issueToken, type Role } from "@/lib/auth";
import { getSigningKey } from "@/lib/auth-store";

/** Sets a fresh signed session cookie for `role` on the response. */
export async function setSessionCookie(db: D1Database, request: NextRequest, response: NextResponse, role: Role): Promise<void> {
  const https =
    request.nextUrl.protocol === "https:" || request.headers.get("x-forwarded-proto")?.includes("https") === true;
  response.cookies.set(AUTH_COOKIE, await issueToken(await getSigningKey(db), role), {
    httpOnly: true,
    sameSite: "lax",
    secure: https, // phones join over plain http://<LAN-IP> in local dev
    path: "/",
    maxAge: AUTH_MAX_AGE,
  });
}
