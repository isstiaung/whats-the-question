import { NextRequest, NextResponse } from "next/server";
import { AUTH_COOKIE, type Role } from "@/lib/auth";
import { resolveRole } from "@/lib/auth-store";
import { getDb } from "@/lib/db";

const IS_DEV = process.env.NODE_ENV === "development";

// What each limited role may reach. Server actions POST to the page they were
// called from, so a page path here also admits its actions — which re-check
// roles themselves (src/lib/server-auth.ts).
const ALLOWED: Record<Exclude<Role, "host">, { home: string; paths: Set<string> }> = {
  player: { home: "/play", paths: new Set(["/play", "/api/poll/play", "/recap", "/api/clue-image"]) },
  screen: { home: "/board", paths: new Set(["/board", "/api/poll/board", "/api/clue-image"]) },
};

export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;

  // The Writers' Room only exists on the dev machine.
  if (!IS_DEV && (pathname.startsWith("/studio") || pathname.startsWith("/api/studio"))) {
    if (pathname.startsWith("/api")) {
      return NextResponse.json({ error: "Studio only runs on the dev machine" }, { status: 404 });
    }
    return NextResponse.redirect(new URL("/", request.url));
  }

  const role = await resolveRole(await getDb(), request.cookies.get(AUTH_COOKIE)?.value);
  if (role === "host") {
    return NextResponse.next();
  }
  if (role) {
    const { home, paths } = ALLOWED[role];
    if (paths.has(pathname)) return NextResponse.next();
    if (pathname.startsWith("/api")) {
      return NextResponse.json({ error: "Hosts only" }, { status: 403 });
    }
    return NextResponse.redirect(new URL(home, request.url));
  }
  if (pathname.startsWith("/api")) {
    return NextResponse.json({ error: "Unauthorized — sign in first" }, { status: 401 });
  }
  const url = request.nextUrl.clone();
  url.pathname = "/unlock";
  url.search = `?from=${encodeURIComponent(pathname + request.nextUrl.search)}`;
  return NextResponse.redirect(url);
}

export const config = {
  // Everything except the unlock, QR-join and Google sign-in flows, Next internals, and the exact
  // public media files. List files by name: a pattern like `.*\.svg` would also
  // match `/studio/x.svg` and skip auth for any page path containing it.
  // The public flows are anchored to a whole path segment, so `/joinx` or
  // `/unlock-admin` can never inherit their exemption.
  matcher: [
    "/((?!(?:unlock|api/unlock|join|auth/google)(?:/|$)|_next/static|_next/image|favicon\\.ico$|apple-icon\\.png$|icon\\.svg$).*)",
  ],
};
