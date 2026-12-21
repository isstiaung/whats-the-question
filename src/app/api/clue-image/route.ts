// A clue's picture for the TV, phones and host. Fetched once per clue and cached, never
// polled. The poll payloads hand out the URL only when the question is visible, and this
// route checks the same rule again, so guessing a clue id shows nothing early.
import { NextRequest, NextResponse } from "next/server";
import { PLAYER_COOKIE } from "@/lib/auth";
import { resolvePlayer } from "@/lib/auth-store";
import { canSeeClueImage, getClueImage } from "@/lib/clue-image";
import { getDb } from "@/lib/db";
import { currentRole } from "@/lib/server-auth";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const role = await currentRole();
  if (!role) return new NextResponse(null, { status: 401 });
  const db = await getDb();
  const clueId = request.nextUrl.searchParams.get("clue") ?? "";
  const self = role === "player" ? await resolvePlayer(db, request.cookies.get(PLAYER_COOKIE)?.value) : null;
  const runId = self && !self.replaced ? self.runId : null;
  const image = (await canSeeClueImage(db, clueId, { isHost: role === "host", runId })) ? await getClueImage(db, clueId) : null;
  if (!image) return new NextResponse(null, { status: 404 });
  return new NextResponse(image.bytes, {
    headers: {
      "Content-Type": image.mime,
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "private, max-age=31536000, immutable",
    },
  });
}
