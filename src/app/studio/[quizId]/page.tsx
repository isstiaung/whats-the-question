import { notFound } from "next/navigation";
import { getDb } from "@/lib/db";
import { generationAvailable, reapOrphanedGenerations } from "@/lib/generation";
import { getStudioQuiz } from "@/lib/studio";
import { StudioEditor } from "../components/StudioEditor";

export const dynamic = "force-dynamic";

export default async function StudioQuizPage({ params }: { params: Promise<{ quizId: string }> }) {
  const { quizId } = await params;
  const db = await getDb();
  await reapOrphanedGenerations(db, quizId);
  const quiz = await getStudioQuiz(db, quizId);
  if (!quiz) notFound();
  return <StudioEditor quiz={quiz} canGenerate={generationAvailable()} />;
}
