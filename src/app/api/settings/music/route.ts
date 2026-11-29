// Theme music: GET streams the uploaded track (the host screen plays it),
// POST uploads/replaces it (multipart field "file"), DELETE removes it.
// Host-only: middleware already 403s player cookies on /api/*, and every
// handler re-checks so the rule doesn't hinge on path matching alone.
// A route handler (not a server action) because actions cap bodies at 1MB.
import { NextRequest, NextResponse } from "next/server";
import { GameError, getDb } from "@/lib/db";
import { deleteThemeMusic, getThemeMusic, putThemeMusic } from "@/lib/settings-store";
import { currentRole } from "@/lib/server-auth";

export const dynamic = "force-dynamic";

async function hostOnly(): Promise<NextResponse | null> {
  return (await currentRole()) === "host" ? null : NextResponse.json({ ok: false, error: "Hosts only" }, { status: 403 });
}

function fail(err: unknown): NextResponse {
  if (err instanceof GameError) return NextResponse.json({ ok: false, error: err.message }, { status: 400 });
  console.error("theme music route failed:", err);
  return NextResponse.json({ ok: false, error: "Unexpected error" }, { status: 500 });
}

export async function GET(request: NextRequest) {
  const denied = await hostOnly();
  if (denied) return denied;
  const track = await getThemeMusic(await getDb());
  if (!track) return new NextResponse(null, { status: 404 });
  const etag = `"${track.updatedAt}"`;
  if (request.headers.get("if-none-match") === etag) return new NextResponse(null, { status: 304 });
  return new NextResponse(track.bytes, {
    headers: {
      "Content-Type": track.mime,
      "X-Content-Type-Options": "nosniff",
      "Content-Length": String(track.size),
      ETag: etag,
      // The client requests ?v=<updatedAt>, so a new upload is a new URL.
      "Cache-Control": "private, max-age=31536000, immutable",
    },
  });
}

export async function POST(request: NextRequest) {
  const denied = await hostOnly();
  if (denied) return denied;
  try {
    const form = await request.formData();
    const file = form.get("file");
    if (!(file instanceof File)) throw new GameError("Choose an audio file to upload");
    const meta = await putThemeMusic(await getDb(), {
      name: file.name,
      mime: file.type,
      bytes: new Uint8Array(await file.arrayBuffer()),
    });
    return NextResponse.json({ ok: true, musicFile: meta });
  } catch (err) {
    return fail(err);
  }
}

export async function DELETE() {
  const denied = await hostOnly();
  if (denied) return denied;
  try {
    await deleteThemeMusic(await getDb());
    return NextResponse.json({ ok: true });
  } catch (err) {
    return fail(err);
  }
}
