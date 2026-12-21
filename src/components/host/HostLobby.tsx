"use client";

import { useState } from "react";
import Link from "next/link";
import { isPlayable } from "@/lib/machines";
import type { HostLobby as HostLobbyData, PastRun, QuizListItem } from "@/lib/types";
import { resumeRun, startRun } from "@/app/host/actions";
import { Chip, ErrorText, fmtDate, fmtMoney, MEDALS, useHostAction } from "./shared";

const PAST_PREVIEW_COUNT = 4;

type HostLobbyProps = {
  lobby: HostLobbyData;
  /** Rendered under the game-over standings (skips the standalone page chrome). */
  embedded?: boolean;
};

export function HostLobby({ lobby, embedded = false }: HostLobbyProps) {
  const [label, setLabel] = useState("");
  const [showAllPast, setShowAllPast] = useState(false);
  const visiblePast = showAllPast ? lobby.pastRuns : lobby.pastRuns.slice(0, PAST_PREVIEW_COUNT);

  return (
    <div className={embedded ? "space-y-8" : "mx-auto max-w-5xl space-y-8 px-6 py-8"}>
      {embedded ? (
        <hr className="border-line" />
      ) : (
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="font-mono text-[11px] uppercase tracking-[0.25em] text-slate-400">Host desk</p>
            <h1 className="mt-1 font-display text-3xl tracking-wide text-[var(--wtq-accent)]">Control Room</h1>
            <p className="mt-1 text-sm text-slate-400">Start a show, resume one in progress, or browse past scores.</p>
          </div>
          <LobbyNav />
        </div>
      )}

      {/* The one marquee moment on this screen — quiet panel when embedded
          under the game-over show-card so the bulbs stay a hero treatment. */}
      <section className={embedded ? "rounded-2xl border border-line bg-panel px-6 py-6" : "show-card px-6 py-8"}>
        <p className="font-mono text-[11px] uppercase tracking-[0.25em] text-slate-400">Start a new game</p>
        <h2 className="mt-1 font-display text-2xl tracking-wide text-white">Tonight&apos;s lineup</h2>
        <div className="mt-3 max-w-sm">
          <label htmlFor="run-label" className="text-xs font-semibold text-slate-400">
            Game label (optional)
          </label>
          <input
            id="run-label"
            type="text"
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            placeholder="e.g. Diwali night"
            maxLength={60}
            className="mt-1 w-full rounded-lg border border-line bg-stage px-3 py-2 text-sm text-white placeholder:text-slate-500 focus:border-[var(--wtq-accent)] focus:outline-none"
          />
        </div>

        {lobby.quizzes.length === 0 ? (
          <p className="mt-3 text-sm text-slate-400">
            No quizzes yet —{" "}
            <Link href="/studio" className="font-semibold text-[var(--wtq-accent)] hover:underline">
              create one in Studio
            </Link>
            .
          </p>
        ) : (
          <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {lobby.quizzes.map((quiz) => (
              <QuizCard key={quiz.id} quiz={quiz} label={label} />
            ))}
          </div>
        )}
      </section>

      {lobby.activeRuns.length > 0 && (
        <section>
          <h2 className="font-mono text-[11px] uppercase tracking-[0.25em] text-slate-400">Resume a game</h2>
          <div className="mt-3 space-y-2">
            {lobby.activeRuns.map((entry) => (
              <ResumeRow key={entry.run.id} entry={entry} />
            ))}
          </div>
        </section>
      )}

      <section>
        <h2 className="font-mono text-[11px] uppercase tracking-[0.25em] text-slate-400">
          Past shows <span className="normal-case tracking-normal text-slate-500">— saved scores</span>
        </h2>
        {lobby.pastRuns.length === 0 ? (
          <p className="mt-3 text-sm text-slate-400">No finished shows yet. Final scores are saved here.</p>
        ) : (
          <>
            <div className="mt-3 space-y-2">
              {visiblePast.map((entry) => (
                <PastRunCard key={entry.run.id} entry={entry} />
              ))}
            </div>
            {lobby.pastRuns.length > PAST_PREVIEW_COUNT && (
              <button
                type="button"
                onClick={() => setShowAllPast((v) => !v)}
                className="mt-3 rounded text-sm font-semibold text-[var(--wtq-accent)] hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--wtq-accent)]"
              >
                {showAllPast ? "Show fewer" : `Show all ${lobby.pastRuns.length} shows`}
              </button>
            )}
          </>
        )}
      </section>

      {embedded && <LobbyNav />}
    </div>
  );
}

function LobbyNav() {
  return (
    <nav className="flex gap-5 text-sm">
      <Link href="/studio" className="font-semibold text-[var(--wtq-accent)] hover:underline">
        Create a quiz with AI →
      </Link>
      <Link href="/leaderboard" className="text-slate-300 hover:underline">
        Leaderboard
      </Link>
      <Link href="/" className="text-slate-300 hover:underline">
        Home
      </Link>
    </nav>
  );
}

function QuizCard({ quiz, label }: { quiz: QuizListItem; label: string }) {
  const start = useHostAction();
  const playable = isPlayable(quiz.status);

  return (
    <div
      className={`flex flex-col rounded-xl border p-3.5 ${
        playable
          ? "border-line bg-panel transition-[transform,border-color] duration-150 hover:-translate-y-0.5 hover:border-[var(--wtq-accent)]"
          : "border-line/60 bg-panel/50 opacity-70"
      }`}
    >
      <div className="flex items-start justify-between gap-2">
        <h3 className={`font-bold ${playable ? "text-white" : "text-slate-400"}`}>{quiz.title}</h3>
        {!playable && <Chip tone="slate">{quiz.status === "GENERATING" ? "Generating…" : "Draft"}</Chip>}
      </div>
      <p className="mt-0.5 text-xs text-slate-400">
        {quiz.clueCount} clue{quiz.clueCount === 1 ? "" : "s"}
      </p>

      <div className="mt-auto pt-3">
        {playable ? (
          <>
            <button
              type="button"
              onClick={() => start.exec(() => startRun(quiz.id, label.trim() || undefined))}
              disabled={start.isPending}
              className="w-full rounded-xl bg-[var(--wtq-accent)] px-3 py-1.5 text-sm font-bold text-black transition hover:brightness-110 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white active:translate-y-0.5 disabled:opacity-50"
            >
              {start.isPending ? "Starting…" : "Start game"}
            </button>
            <ErrorText error={start.error} className="mt-1" />
          </>
        ) : (
          <p className="text-xs text-slate-400">
            Not published yet —{" "}
            <Link href="/studio" className="font-semibold text-[var(--wtq-accent)] hover:underline">
              finish it in Studio
            </Link>
          </p>
        )}
      </div>
    </div>
  );
}

function ResumeRow({ entry }: { entry: PastRun }) {
  const resume = useHostAction();
  const { run, quizTitle, players } = entry;

  return (
    <div className="rounded-xl border border-line bg-panel p-3.5">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <div className="min-w-0">
          <p className="truncate font-bold text-white">
            {quizTitle}
            {run.label && <span className="ml-2 text-sm font-normal text-[var(--wtq-accent)]">{run.label}</span>}
          </p>
          <p className="text-xs text-slate-400">Started {fmtDate(run.createdAt)}</p>
        </div>
        <button
          type="button"
          onClick={() => resume.exec(() => resumeRun(run.id))}
          disabled={resume.isPending}
          className="ml-auto rounded-xl bg-[var(--wtq-accent)] px-4 py-1.5 text-sm font-bold text-black transition hover:brightness-110 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white active:translate-y-0.5 disabled:opacity-50"
        >
          {resume.isPending ? "Resuming…" : "Resume"}
        </button>
      </div>
      {players.length > 0 && (
        <p className="mt-2 truncate text-xs text-slate-300">
          {players.map((p) => `${p.name} ${fmtMoney(p.score)}`).join(" · ")}
        </p>
      )}
      <ErrorText error={resume.error} className="mt-1" />
    </div>
  );
}

function PastRunCard({ entry }: { entry: PastRun }) {
  const { run, quizTitle, players } = entry;

  return (
    <div className="rounded-xl border border-line bg-panel/60 p-3.5">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <p className="font-bold text-white">{quizTitle}</p>
        {run.label && <span className="text-sm text-[var(--wtq-accent)]">{run.label}</span>}
        <span className="ml-auto text-xs text-slate-400">
          {fmtDate(run.endedAt ?? run.createdAt)} ·{" "}
          <Link href={`/recap?run=${run.id}`} className="font-semibold text-[var(--wtq-accent)] hover:underline">
            Recap
          </Link>
        </span>
      </div>
      {players.length === 0 ? (
        <p className="mt-2 text-xs text-slate-500">No players joined.</p>
      ) : (
        <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1">
          {players.map((p, i) => (
            <li key={p.id} className={`text-sm ${i === 0 ? "font-bold text-white" : "text-slate-300"}`}>
              {i < MEDALS.length && <span className="mr-1">{MEDALS[i]}</span>}
              {p.name}{" "}
              <span className={p.score >= 0 ? "text-green-400" : "text-red-400"}>{fmtMoney(p.score)}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
