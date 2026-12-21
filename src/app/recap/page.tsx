import type { Metadata } from "next";
import { cookies } from "next/headers";
import Link from "next/link";
import { ClueImage } from "@/components/ClueImage";
import { Highlights } from "@/components/Highlights";
import { PLAYER_COOKIE } from "@/lib/auth";
import { resolvePlayer } from "@/lib/auth-store";
import { getDb } from "@/lib/db";
import { getRecap, latestFinishedRunId, type Recap, type RecapAnswer, type RecapClue } from "@/lib/recap";
import { currentRole } from "@/lib/server-auth";
import { roundLabel } from "@/lib/settings";
import { getSettings } from "@/lib/settings-store";

export const metadata: Metadata = { title: "Recap" };

/** Hosts may open any finished game (?run=); a phone only ever gets the game it played in. */
async function loadRecap(isHost: boolean, runParam: string | undefined): Promise<Recap | null> {
  const db = await getDb();
  if (isHost) {
    const runId = runParam === undefined ? await latestFinishedRunId(db) : Number(runParam);
    return runId !== null && Number.isInteger(runId) ? getRecap(db, runId) : null;
  }
  const self = await resolvePlayer(db, (await cookies()).get(PLAYER_COOKIE)?.value);
  return self && !self.replaced ? getRecap(db, self.runId) : null;
}

export default async function RecapPage({ searchParams }: { searchParams: Promise<{ run?: string }> }) {
  const isHost = (await currentRole()) === "host";
  const recap = await loadRecap(isHost, (await searchParams).run);
  const { terms } = await getSettings(await getDb());
  const back = isHost ? { href: "/host", label: "Control Room" } : { href: "/play", label: "Back" };
  return (
    <div className="spotlight min-h-screen text-white">
      <main className="mx-auto w-full max-w-3xl px-4 py-8 sm:px-6">
        <Link href={back.href} className="font-mono text-[11px] uppercase tracking-[0.25em] text-slate-400 hover:text-[var(--wtq-accent)]">
          ← {back.label}
        </Link>
        {recap ? (
          <>
            <h1 className="font-display mt-3 text-4xl uppercase text-[var(--wtq-accent)]">{recap.quizTitle}</h1>
            <p className="mt-1 text-sm text-slate-400">
              {recap.label && `${recap.label} · `}
              {recap.players.map((p) => `${p.name} ${money(p.score)}`).join(" · ") || "Nobody joined this game"}
            </p>
            {recap.highlights.length > 0 && (
              <div className="mt-5">
                <Highlights highlights={recap.highlights} />
              </div>
            )}
            <ol className="mt-6 space-y-3">
              {recap.clues.map((clue) => (
                <ClueCard key={clue.id} clue={clue} round={roundLabel(terms, clue.round)} />
              ))}
            </ol>
            {recap.clues.length === 0 && <p className="mt-6 text-slate-400">No clues were played in this game.</p>}
            {recap.missingClues > 0 && (
              <p className="mt-4 text-sm text-slate-500">
                {recap.missingClues} played clue{recap.missingClues === 1 ? " isn't" : "s aren't"} shown: the quiz has been rewritten since.
              </p>
            )}
          </>
        ) : (
          <p className="mt-6 text-slate-300">There&apos;s no finished game to look back on here yet.</p>
        )}
      </main>
    </div>
  );
}

function money(n: number): string {
  return n < 0 ? `−$${Math.abs(n).toLocaleString()}` : `$${n.toLocaleString()}`;
}

function ClueCard({ clue, round }: { clue: RecapClue; round: string }) {
  return (
    <li className="rounded-xl border border-line bg-panel p-4">
      <p className="text-xs text-slate-400">
        {round} · {clue.categoryName}
        {clue.value !== null && ` · ${money(clue.value)}`}
      </p>
      <p className="font-clue mt-2 text-white">{clue.question}</p>
      <ClueImage url={clue.imageUrl} className="my-3 max-h-64" />
      <p className="mt-1 font-bold text-green-400">{clue.answer}</p>
      {clue.answers.length > 0 && (
        <ul className="mt-3 space-y-1 border-t border-line pt-3 text-sm">
          {clue.answers.map((a) => (
            <AnswerRow key={a.playerName} answer={a} />
          ))}
        </ul>
      )}
    </li>
  );
}

function AnswerRow({ answer: a }: { answer: RecapAnswer }) {
  const delta = a.scoreDelta ?? 0;
  const mark = a.verdict === "CORRECT" ? "✓" : a.verdict === "INCORRECT" ? "✗" : "—";
  return (
    <li className="flex items-baseline gap-2">
      <span className={a.verdict === "CORRECT" ? "text-green-400" : a.verdict === "INCORRECT" ? "text-red-400" : "text-slate-500"}>
        {mark}
      </span>
      <span className="shrink-0 font-semibold text-white">{a.playerName}</span>
      <span className="min-w-0 flex-1 text-slate-300 [overflow-wrap:anywhere]">
        {a.status === "SKIPPED" ? "skipped" : a.status === "NO_ANSWER" ? "no answer" : `“${a.answerText}”`}
        {a.wager !== null && <span className="text-slate-500"> wagered {money(a.wager)}</span>}
      </span>
      <span className={`shrink-0 ${delta > 0 ? "text-green-400" : delta < 0 ? "text-red-400" : "text-slate-500"}`}>
        {delta > 0 ? "+" : ""}
        {money(delta)}
      </span>
    </li>
  );
}
