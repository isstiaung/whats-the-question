import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { reapOrphanedGenerations } from "@/lib/generation";

export const dynamic = "force-dynamic";

/** Poll target while a quiz is GENERATING: returns the latest FULL job + quiz status. */
export async function GET(request: NextRequest) {
  const quizId = request.nextUrl.searchParams.get("quizId");
  if (!quizId) return NextResponse.json({ error: "quizId required" }, { status: 400 });
  const db = await getDb();
  await reapOrphanedGenerations(db, quizId);
  const [jobRes, quizRes] = await db.batch([
    db
      .prepare("SELECT id, scope, status, error, createdAt, finishedAt FROM GenerationJob WHERE quizId = ? AND scope = 'FULL' ORDER BY id DESC LIMIT 1")
      .bind(quizId),
    db.prepare("SELECT status FROM Quiz WHERE id = ?").bind(quizId),
  ]);
  return NextResponse.json({
    job: jobRes.results[0] ?? null,
    quizStatus: (quizRes.results[0] as { status: string } | undefined)?.status ?? null,
  });
}
