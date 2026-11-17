import { NextRequest, NextResponse } from "next/server";
import { AUTH_COOKIE, getHostPassword, resolveRole } from "@/lib/auth";

const IS_DEV = process.env.NODE_ENV === "development";

// The only paths a player-role cookie may reach: the play page (whose server
// actions also POST to /play) and its poll endpoint.
const PLAYER_PATHS = new Set(["/play", "/api/poll/play"]);

export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;

  // The Writers' Room only exists on the dev machine.
  if (!IS_DEV && (pathname.startsWith("/studio") || pathname.startsWith("/api/studio"))) {
    if (pathname.startsWith("/api")) {
      return NextResponse.json({ error: "Studio only runs on the dev machine" }, { status: 404 });
    }
    return NextResponse.redirect(new URL("/", request.url));
  }

  const role = await resolveRole(request.cookies.get(AUTH_COOKIE)?.value);
  if (role === "host") {
    return NextResponse.next();
  }
  if (role === "player") {
    if (PLAYER_PATHS.has(pathname)) return NextResponse.next();
    if (pathname.startsWith("/api")) {
      return NextResponse.json({ error: "Host password required" }, { status: 403 });
    }
    // Players only ever see /play — board, host, and home all bounce there.
    return NextResponse.redirect(new URL("/play", request.url));
  }
  if (pathname.startsWith("/api")) {
    const configured = getHostPassword() !== null;
    return NextResponse.json(
      { error: configured ? "Unauthorized — unlock the app first" : "HOST_PASSWORD is not configured" },
      { status: 401 }
    );
  }
  const url = request.nextUrl.clone();
  url.pathname = "/unlock";
  url.search = `?from=${encodeURIComponent(pathname + request.nextUrl.search)}`;
  return NextResponse.redirect(url);
}

export const config = {
  // Everything except the unlock flow, Next internals, and the exact public media
  // files. List files by name: a pattern like `.*\.svg` would also match
  // `/studio/x.svg` and skip auth for any page path containing it.
  matcher: ["/((?!unlock|api/unlock|_next/static|_next/image|favicon\\.ico$|apple-icon\\.png$|icon\\.svg$).*)"],
};
