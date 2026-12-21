// The Studio's side of clue pictures (dev machine only: middleware 404s /api/studio in
// production). GET previews, POST uploads or replaces, DELETE removes. A route handler
// because server actions cap bodies at 1MB and can't serve an <img>.
import { NextRequest, NextResponse } from "next/server";
import { deleteClueImage, getClueImage, putClueImage } from "@/lib/clue-image";
import { GameError, getDb } from "@/lib/db";
import { currentRole } from "@/lib/server-auth";

export const dynamic = "force-dynamic";

async function hostOnly(): Promise<NextResponse | null> {
  return (await currentRole()) === "host" ? null : NextResponse.json({ ok: false, error: "Hosts only" }, { status: 403 });
}

const clueOf = (request: NextRequest) => request.nextUrl.searchParams.get("clue") ?? "";

export async function GET(request: NextRequest) {
  const denied = await hostOnly();
  if (denied) return denied;
  const image = await getClueImage(await getDb(), clueOf(request));
  if (!image) return new NextResponse(null, { status: 404 });
  return new NextResponse(image.bytes, { headers: { "Content-Type": image.mime, "X-Content-Type-Options": "nosniff", "Cache-Control": "no-store" } });
}

export async function POST(request: NextRequest) {
  const denied = await hostOnly();
  if (denied) return denied;
  try {
    const file = (await request.formData()).get("file");
    if (!(file instanceof File)) throw new GameError("Choose a picture to upload");
    await putClueImage(await getDb(), clueOf(request), new Uint8Array(await file.arrayBuffer()));
    return NextResponse.json({ ok: true });
  } catch (err) {
    if (err instanceof GameError) return NextResponse.json({ ok: false, error: err.message }, { status: 400 });
    console.error("clue picture upload failed:", err);
    return NextResponse.json({ ok: false, error: "Something went wrong — try again" }, { status: 500 });
  }
}

export async function DELETE(request: NextRequest) {
  const denied = await hostOnly();
  if (denied) return denied;
  await deleteClueImage(await getDb(), clueOf(request));
  return NextResponse.json({ ok: true });
}
