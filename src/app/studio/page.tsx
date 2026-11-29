import Link from "next/link";
import type { Metadata } from "next";
import { getDb } from "@/lib/db";
import { generationAvailable, reapOrphanedGenerations } from "@/lib/generation";
import { listQuizzes } from "@/lib/studio";
import { getSettings } from "@/lib/settings-store";
import { NewQuizForm } from "./components/NewQuizForm";
import { StatusChip } from "./components/StatusChip";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Writers' Room",
  description: "Build, review, and publish AI-written quizzes.",
};

function formatDate(ms: number): string {
  return new Date(ms).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}

export default async function StudioPage() {
  const db = await getDb();
  await reapOrphanedGenerations(db);
  const quizzes = await listQuizzes(db);
  const { appName } = await getSettings(db);
  const canGenerate = generationAvailable();

  return (
    <div className="min-h-screen bg-stage text-white">
      <div className="mx-auto w-full max-w-5xl px-6 py-10">
        <header className="mb-8">
          <Link href="/" className="text-sm text-slate-400 transition-colors hover:text-[var(--wtq-accent)]">
            ← {appName}
          </Link>
          <p className="mt-4 font-mono text-[11px] uppercase tracking-[0.25em] text-slate-400">Backstage</p>
          <h1 className="font-display mt-1 text-4xl uppercase text-[var(--wtq-accent)]">Writers&apos; Room</h1>
          <p className="font-clue mt-2 text-sm text-slate-400">
            Describe a quiz, let Claude write the board, review every clue, publish it for game night.
          </p>
        </header>

        <section className="mb-10">
          <NewQuizForm canGenerate={canGenerate} />
        </section>

        <section>
          <h2 className="mb-4 font-mono text-[11px] uppercase tracking-[0.25em] text-slate-400">Your quizzes</h2>
          {quizzes.length === 0 ? (
            <p className="font-clue rounded-xl border border-dashed border-line p-8 text-center text-slate-500">
              No quizzes yet — describe one above and Claude will write the whole board.
            </p>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {quizzes.map((q) => (
                <Link
                  key={q.id}
                  href={`/studio/${q.id}`}
                  className="group rounded-xl border border-line bg-panel p-5 transition hover:-translate-y-0.5 hover:border-[var(--wtq-accent)]/60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--wtq-accent)]"
                >
                  <div className="flex items-start justify-between gap-3">
                    <h3 className="font-display text-lg uppercase leading-snug tracking-wide text-white transition-colors group-hover:text-[var(--wtq-accent)]">
                      {q.title}
                    </h3>
                    <StatusChip status={q.status} />
                  </div>
                  <p className="mt-3 font-mono text-[11px] uppercase tracking-[0.25em] text-slate-400">
                    {q.clueCount} clue{q.clueCount === 1 ? "" : "s"}
                    {q.runCount > 0 && <> · played {q.runCount}×</>}
                  </p>
                  <p className="mt-1 text-xs text-slate-500">Updated {formatDate(q.updatedAt)}</p>
                </Link>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
