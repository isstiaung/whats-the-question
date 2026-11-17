// Host sign-in, step 2: Google redirects here with ?code&state. Exchange the
// code, then let the account in only if it's a super admin or on the host list.
import { NextRequest, NextResponse } from "next/server";
import { getGoogleConfig, safeEqual } from "@/lib/auth";
import { getSigningKey, isHost } from "@/lib/auth-store";
import { getDb } from "@/lib/db";
import { finishSignIn, OAUTH_COOKIE, OAUTH_COOKIE_PATH, openState } from "@/lib/google";
import { setSessionCookie } from "@/lib/session-cookie";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const fail = (notice: string, email?: string) => {
    const url = new URL("/unlock", request.url);
    url.searchParams.set("notice", notice);
    if (email) url.searchParams.set("email", email);
    const response = NextResponse.redirect(url);
    response.cookies.set(OAUTH_COOKIE, "", { path: OAUTH_COOKIE_PATH, maxAge: 0 });
    return response;
  };

  const config = getGoogleConfig();
  if (!config) return fail("google-not-configured");
  const params = request.nextUrl.searchParams;
  // The user pressed Cancel on Google's screen.
  if (params.get("error")) return fail("google-cancelled");

  const db = await getDb();
  const flow = await openState(await getSigningKey(db), request.cookies.get(OAUTH_COOKIE)?.value);
  const state = params.get("state") ?? "";
  const code = params.get("code") ?? "";
  if (!flow || !code || !safeEqual(state, flow.state)) return fail("google-failed");

  const result = await finishSignIn(config, request.nextUrl.origin, code, flow);
  if ("error" in result) {
    console.error("Google sign-in failed:", result.error);
    return fail("google-failed");
  }
  if (!(await isHost(db, result.email))) return fail("not-a-host", result.email);

  const response = NextResponse.redirect(new URL(flow.from, request.url));
  response.cookies.set(OAUTH_COOKIE, "", { path: OAUTH_COOKIE_PATH, maxAge: 0 });
  await setSessionCookie(db, request, response, "host", result.email);
  return response;
}
