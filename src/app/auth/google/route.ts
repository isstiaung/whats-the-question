// Host sign-in, step 1: GET /auth/google?from=/host → Google's account picker.
// In local development without Google credentials, signs in as the first
// ADMIN_EMAIL through a one-time link printed to the dev server's terminal, so
// contributors needn't set up OAuth.
import { NextRequest, NextResponse } from "next/server";
import { getAdminEmails, getGoogleConfig, safeEqual } from "@/lib/auth";
import { getSigningKey } from "@/lib/auth-store";
import { getDb } from "@/lib/db";
import { beginSignIn, OAUTH_COOKIE, OAUTH_COOKIE_PATH, OAUTH_MAX_AGE } from "@/lib/google";
import { sameOriginPath } from "@/lib/redirect";
import { isHttps, setSessionCookie } from "@/lib/session-cookie";

export const dynamic = "force-dynamic";

/**
 * Per-process secret for the dev sign-in link. Where a request comes from can't
 * be checked here — the Host header is client-supplied, and next dev only fills
 * x-forwarded-for when the client didn't send one — so a guest on the LAN could
 * claim to be localhost. Proof is reading the dev server's terminal instead.
 */
const g = globalThis as { __wtqDevSignInToken?: string };
function devSignInToken(): string {
  if (!g.__wtqDevSignInToken) {
    const bytes = crypto.getRandomValues(new Uint8Array(24));
    g.__wtqDevSignInToken = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  }
  return g.__wtqDevSignInToken;
}

export async function GET(request: NextRequest) {
  const from = sameOriginPath(request.nextUrl.searchParams.get("from"));
  const config = getGoogleConfig();
  const db = await getDb();

  if (!config) {
    const admin = getAdminEmails()[0];
    if (process.env.NODE_ENV === "development" && admin) {
      const token = request.nextUrl.searchParams.get("dev") ?? "";
      if (token && safeEqual(token, devSignInToken())) {
        delete g.__wtqDevSignInToken; // single use: the next sign-in prints a new link
        const response = NextResponse.redirect(new URL(from, request.url));
        await setSessionCookie(db, request, response, "host", admin);
        return response;
      }
      const link = new URL("/auth/google", request.url);
      link.searchParams.set("from", from);
      link.searchParams.set("dev", devSignInToken());
      console.info(`\n  Dev sign-in (Google isn't configured) — open this on the dev machine:\n  ${link}\n`);
      const notice = new URL("/unlock", request.url);
      notice.searchParams.set("from", from);
      notice.searchParams.set("notice", "dev-sign-in");
      return NextResponse.redirect(notice);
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
