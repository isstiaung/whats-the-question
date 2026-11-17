// Host sign-in, step 1: GET /auth/google?from=/host → Google's account picker.
// In local development without Google credentials, signs straight in as the
// first ADMIN_EMAIL instead (localhost only) so contributors needn't set up OAuth.
import { NextRequest, NextResponse } from "next/server";
import { getAdminEmails, getGoogleConfig } from "@/lib/auth";
import { getSigningKey } from "@/lib/auth-store";
import { getDb } from "@/lib/db";
import { beginSignIn, OAUTH_COOKIE, OAUTH_COOKIE_PATH, OAUTH_MAX_AGE } from "@/lib/google";
import { sameOriginPath } from "@/lib/redirect";
import { isHttps, setSessionCookie } from "@/lib/session-cookie";

export const dynamic = "force-dynamic";

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

export async function GET(request: NextRequest) {
  const from = sameOriginPath(request.nextUrl.searchParams.get("from"));
  const config = getGoogleConfig();
  const db = await getDb();

  if (!config) {
    const admin = getAdminEmails()[0];
    // The Host header, not nextUrl: next dev reports "localhost" in nextUrl even for LAN requests.
    const hostname = (request.headers.get("host") ?? "").replace(/:\d+$/, "");
    if (process.env.NODE_ENV === "development" && admin && LOCAL_HOSTS.has(hostname)) {
      const response = NextResponse.redirect(new URL(from, request.url));
      await setSessionCookie(db, request, response, "host", admin);
      return response;
    }
    return NextResponse.redirect(new URL("/unlock?notice=google-not-configured", request.url));
  }

  const { url, cookie } = await beginSignIn(await getSigningKey(db), config.clientId, request.nextUrl.origin, from);
  const response = NextResponse.redirect(url);
  response.cookies.set(OAUTH_COOKIE, cookie, {
    httpOnly: true,
    sameSite: "lax", // Google's redirect back is a top-level GET, which Lax allows
    secure: isHttps(request),
    path: OAUTH_COOKIE_PATH,
    maxAge: OAUTH_MAX_AGE,
  });
  return response;
}
