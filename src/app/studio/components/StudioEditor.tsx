"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState, useTransition } from "react";
import type { CSSProperties } from "react";
import { archiveQuiz, deleteQuiz, publishQuiz, regenerateQuiz, updateQuizMeta } from "@/app/studio/actions";
import { canQuiz } from "@/lib/machines";
import type { StudioCategory, StudioClue, StudioQuiz } from "@/lib/studio";
import { BoardGrid } from "./BoardGrid";
import { ClueDrawer } from "./ClueDrawer";
import { StatusChip } from "./StatusChip";
import { ThemePanel } from "./ThemePanel";

type Round = StudioCategory["round"];
type Tab = Round | "THEME";
type BusyKind = "publish" | "regen" | "archive" | "delete" | "title" | null;
type FlatEntry = { clue: StudioClue; category: StudioCategory };

const ROUND_SEQ: Record<Round, number> = { ROUND_ONE: 0, ROUND_TWO: 1, FINAL_ROUND: 2 };

const TABS: { key: Tab; label: string; dot?: string }[] = [
  { key: "ROUND_ONE", label: "Round 1", dot: "bg-blue-500" },
  { key: "ROUND_TWO", label: "Round 2", dot: "bg-red-500" },
  { key: "FINAL_ROUND", label: "Final", dot: "bg-purple-500" },
  { key: "THEME", label: "Theme & Rules" },
];

export function StudioEditor({ quiz, canGenerate }: { quiz: StudioQuiz; canGenerate: boolean }) {
  // The whole editor lives in this quiz's palette, like the board and phones do.
  const themeVars = {
    "--wtq-accent": quiz.theme.accent,
    "--wtq-board": quiz.theme.board1,
    "--wtq-board2": quiz.theme.board2,
    "--wtq-final": quiz.theme.boardFinal,
  } as CSSProperties;

  return (
    <div className="min-h-screen bg-stage text-white" style={themeVars}>
      <div className="mx-auto w-full max-w-6xl px-6 py-8">
        <Link href="/studio" className="text-sm text-slate-400 transition-colors hover:text-[var(--wtq-accent)]">
          ← Writers&apos; Room
        </Link>
        {quiz.status === "GENERATING" ? (
          <GeneratingPanel quiz={quiz} canGenerate={canGenerate} />
        ) : (
          <Editor quiz={quiz} canGenerate={canGenerate} />
        )}
        <p className="mt-12 text-center text-xs text-slate-600">
          How it works: your prompt → Claude writes all 61 clues → review and regenerate anything → Publish pushes it
          to the live site.
        </p>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- generating

type PolledJob = {
  id: number;
  scope: string;
  status: string;
  error: string | null;
  createdAt: number;
  finishedAt?: number | null;
};

function GeneratingPanel({ quiz, canGenerate }: { quiz: StudioQuiz; canGenerate: boolean }) {
  const router = useRouter();
  const [job, setJob] = useState<PolledJob | null>(quiz.latestJob);
  const [retryError, setRetryError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [pending, startTransition] = useTransition();

  useEffect(() => {
    let cancelled = false;
    async function tick() {
      try {
        const res = await fetch(`/api/studio/job?quizId=${encodeURIComponent(quiz.id)}`, { cache: "no-store" });
        if (!res.ok) return;
        const data = (await res.json()) as { job: PolledJob | null; quizStatus: string | null };
        if (cancelled) return;
        if (data.job) setJob(data.job);
        if (data.quizStatus === null) router.push("/studio");
        else if (data.quizStatus !== "GENERATING") router.refresh();
      } catch {
        // network hiccup — try again on the next tick
      }
    }
    const id = setInterval(tick, 3000);
    return () => {
      cancelled = true;
      clearInterval(id);
    };
  }, [quiz.id, router]);

  function retry() {
    if (pending) return;
    setRetryError(null);
    startTransition(async () => {
      const res = await regenerateQuiz(quiz.id);
      if (res.ok) router.refresh();
      else setRetryError(res.error);
    });
  }

  function remove() {
    if (pending) return;
    setRetryError(null);
    setDeleting(true);
    startTransition(async () => {
      const res = await deleteQuiz(quiz.id);
      if (res.ok) {
        router.push("/studio");
      } else {
        setDeleting(false);
        setRetryError(res.error);
      }
    });
  }

  const failed = job?.status === "ERROR";

  return (
    <>
      <header className="mt-2 flex flex-wrap items-center gap-3">
        <h1 className="font-display text-3xl uppercase tracking-wide text-[var(--wtq-accent)]">{quiz.title}</h1>
        <StatusChip status={quiz.status} />
        <div className="ml-auto">
          <ConfirmButton
            label="Delete"
            confirmLabel="Stop & delete forever?"
            busyLabel="Deleting…"
            busy={deleting}
            disabled={pending}
            tone="red"
            onConfirm={remove}
          />
        </div>
      </header>
      {retryError && !failed && <p className="mt-3 text-sm text-red-400">{retryError}</p>}
      <div className="mt-8 rounded-xl border border-line bg-panel p-8">
        {failed ? (
          <div>
            <h2 className="text-xl font-bold text-red-400">Generation failed</h2>
            <pre className="mt-3 max-h-64 overflow-auto whitespace-pre-wrap rounded-lg bg-black/40 p-3 font-mono text-xs text-red-300">
              {job?.error ?? "Unknown error"}
            </pre>
            {canGenerate ? (
              <button
                type="button"
                onClick={retry}
                disabled={pending}
                className="mt-4 rounded-xl bg-[var(--wtq-accent)] px-5 py-2 text-sm font-bold text-black transition hover:brightness-110 active:translate-y-0.5 disabled:opacity-50"
              >
                {pending ? "Restarting…" : "Retry generation"}
              </button>
            ) : (
              <p className="mt-4 text-sm text-slate-400">
                Retry from the dev machine — run{" "}
                <code className="rounded bg-black/40 px-1.5 py-0.5 font-mono text-xs text-[var(--wtq-accent)]">
                  npm run dev
                </code>{" "}
                locally.
              </p>
            )}
            {retryError && <p className="mt-2 text-sm text-red-400">{retryError}</p>}
          </div>
        ) : (
          <div className="flex flex-col items-center gap-4 text-center">
            <span className="pulse-dot inline-block h-3 w-3 rounded-full bg-[var(--wtq-accent)]" aria-hidden />
            <div>
              <h2 className="font-display text-2xl uppercase tracking-wide text-white">The writers are typing…</h2>
              <p className="mt-2 text-sm text-slate-400">
                Usually 2–5 minutes for the full board — 12 categories, 61 clues, and a theme. This page checks
                progress every few seconds.
              </p>
            </div>
          </div>
        )}
        {quiz.genPrompt && (
          <div className="mt-6 rounded-xl border border-line bg-black/30 p-4 text-left">
            <p className="font-mono text-[11px] uppercase tracking-[0.25em] text-slate-500">Your prompt</p>
            <p className="font-clue mt-2 whitespace-pre-wrap text-sm italic text-slate-300">{quiz.genPrompt}</p>
          </div>
        )}
      </div>
    </>
  );
}

// -------------------------------------------------------------------- editor

function Editor({ quiz, canGenerate }: { quiz: StudioQuiz; canGenerate: boolean }) {
  const router = useRouter();
  const [tab, setTab] = useState<Tab>("ROUND_ONE");
  const [openClueId, setOpenClueId] = useState<string | null>(null);
  const [title, setTitle] = useState(quiz.title);
  const [flash, setFlash] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState<BusyKind>(null);
  const [genErrorDismissed, setGenErrorDismissed] = useState(false);
  const [isPending, startTransition] = useTransition();

  // Re-seed the editable title when the server value changes (adjust-during-render pattern).
  const [seededTitle, setSeededTitle] = useState(quiz.title);
  if (seededTitle !== quiz.title) {
    setSeededTitle(quiz.title);
    setTitle(quiz.title);
  }

  useEffect(() => {
    if (!flash?.ok) return;
    const t = setTimeout(() => setFlash(null), 5000);
    return () => clearTimeout(t);
  }, [flash]);

  const flat = useMemo<FlatEntry[]>(() => {
    const cats = [...quiz.categories].sort(
      (a, b) => ROUND_SEQ[a.round] - ROUND_SEQ[b.round] || a.ord - b.ord
    );
    const out: FlatEntry[] = [];
    for (const category of cats) {
      for (const clue of [...category.clues].sort((a, b) => a.ord - b.ord)) {
        out.push({ clue, category });
      }
    }
    return out;
  }, [quiz.categories]);

  const openIndex = openClueId ? flat.findIndex((e) => e.clue.id === openClueId) : -1;
  const openEntry = openIndex >= 0 ? flat[openIndex] : null;

  function navigate(dir: 1 | -1) {
    if (openIndex < 0 || flat.length === 0) return;
    const next = flat[(openIndex + dir + flat.length) % flat.length];
    setOpenClueId(next.clue.id);
    setTab(next.category.round);
  }

  function run(kind: Exclude<BusyKind, null>, fn: () => Promise<void>) {
    if (isPending) return;
    setBusy(kind);
    setFlash(null);
    startTransition(async () => {
      try {
        await fn();
      } finally {
        setBusy(null);
      }
    });
  }

  function handlePublish() {
    run("publish", async () => {
      const res = await publishQuiz(quiz.id);
      if (res.ok) {
        setFlash({ ok: true, text: res.pushedRemote ? "Published ✓ pushed to Cloudflare" : "Published ✓" });
        router.refresh();
      } else {
        setFlash({ ok: false, text: res.error });
      }
    });
  }

  function handleRegenerateAll() {
    run("regen", async () => {
      const res = await regenerateQuiz(quiz.id);
      if (res.ok) router.refresh();
      else setFlash({ ok: false, text: res.error });
    });
  }

  function handleArchive() {
    run("archive", async () => {
      const res = await archiveQuiz(quiz.id);
      if (res.ok) router.push("/studio");
      else setFlash({ ok: false, text: res.error });
    });
  }

  function handleDelete() {
    run("delete", async () => {
      const res = await deleteQuiz(quiz.id);
      if (res.ok) router.push("/studio");
      else setFlash({ ok: false, text: res.error });
    });
  }

  function commitTitle() {
    const next = title.trim();
    if (!next || next === quiz.title) {
      setTitle(quiz.title);
      return;
    }
    run("title", async () => {
      const res = await updateQuizMeta(quiz.id, {
        title: next,
        description: quiz.description,
        theme: quiz.theme,
        rules: quiz.rules,
      });
      if (res.ok) router.refresh();
      else setFlash({ ok: false, text: res.error });
    });
  }

  const genError = !genErrorDismissed && quiz.latestJob?.status === "ERROR" ? quiz.latestJob : null;

  return (
    <>
      <header className="mt-2">
        <div className="flex flex-wrap items-center gap-3">
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            onBlur={commitTitle}
            onKeyDown={(e) => {
              if (e.key === "Enter") e.currentTarget.blur();
            }}
            disabled={isPending && busy === "title"}
            aria-label="Quiz title"
            className="font-display min-w-0 flex-1 basis-64 rounded-lg border border-transparent bg-transparent px-1 py-0.5 text-3xl uppercase tracking-wide text-[var(--wtq-accent)] transition-colors hover:border-line focus:border-[var(--wtq-accent)]/60 focus:outline-none disabled:opacity-60"
          />
          <StatusChip status={quiz.status} />
          <span className="text-xs text-slate-500">
            {quiz.runCount > 0 ? `played ${quiz.runCount}×` : "not played yet"}
          </span>
        </div>
        {quiz.description && <p className="mt-1 text-sm text-slate-400">{quiz.description}</p>}

        <div className="mt-4 flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handlePublish}
            disabled={isPending}
            className="rounded-xl bg-[var(--wtq-accent)] px-5 py-2 text-sm font-bold text-black transition hover:brightness-110 active:translate-y-0.5 disabled:opacity-50"
          >
            {busy === "publish" ? "Publishing…" : quiz.status === "PUBLISHED" ? "Republish" : "Publish"}
          </button>
          {canGenerate && quiz.genPrompt && canQuiz("regenerate", quiz.status) && (
            <ConfirmButton
              label="Regenerate ALL with AI"
              confirmLabel="Replace every clue?"
              busyLabel="Starting…"
              busy={busy === "regen"}
              disabled={isPending}
              tone="amber"
              onConfirm={handleRegenerateAll}
            />
          )}
          {canQuiz("archive", quiz.status) && (
            <ConfirmButton
              label="Archive"
              confirmLabel="Archive this quiz?"
              busyLabel="Archiving…"
              busy={busy === "archive"}
              disabled={isPending}
              tone="slate"
              onConfirm={handleArchive}
            />
          )}
          {quiz.runCount === 0 && (
            <ConfirmButton
              label="Delete"
              confirmLabel="Delete forever?"
              busyLabel="Deleting…"
              busy={busy === "delete"}
              disabled={isPending}
              tone="red"
              onConfirm={handleDelete}
            />
          )}
        </div>
        {flash && (
          <p role="status" className={`mt-3 text-sm ${flash.ok ? "pop-in text-green-400" : "text-red-400"}`}>
            {flash.text}
          </p>
        )}
      </header>

      {genError && (
        <div className="mt-6 rounded-lg border border-red-500/40 bg-red-950/30 p-4">
          <div className="flex items-start justify-between gap-3">
            <h2 className="text-sm font-bold text-red-300">Last AI generation failed</h2>
            <button
              type="button"
              onClick={() => setGenErrorDismissed(true)}
              className="text-xs text-slate-400 transition-colors hover:text-white"
            >
              Dismiss
            </button>
          </div>
          <pre className="mt-2 max-h-48 overflow-auto whitespace-pre-wrap rounded-lg bg-black/40 p-3 font-mono text-xs text-red-300">
            {genError.error ?? "Unknown error"}
          </pre>
          {canGenerate && quiz.genPrompt && (
            <div className="mt-3">
              <ConfirmButton
                label="Retry generation"
                confirmLabel={flat.length > 0 ? "Replace every clue?" : "Start generation?"}
                busyLabel="Starting…"
                busy={busy === "regen"}
                disabled={isPending}
                tone="amber"
                onConfirm={handleRegenerateAll}
              />
            </div>
          )}
        </div>
      )}

      <div className="mt-6 flex flex-wrap items-end gap-1" role="tablist" aria-label="Editor sections">
        {TABS.map((t) => (
          <button
            key={t.key}
            type="button"
            role="tab"
            aria-selected={tab === t.key}
            onClick={() => setTab(t.key)}
            className={`flex items-center gap-2 rounded-t-lg border border-b-0 px-4 py-2 text-sm font-semibold transition-colors ${
              tab === t.key
                ? "border-line bg-panel text-[var(--wtq-accent)]"
                : "border-transparent text-slate-400 hover:text-slate-200"
            }`}
          >
            {t.dot && <span className={`h-2 w-2 rounded-full ${t.dot}`} aria-hidden />}
            {t.label}
          </button>
        ))}
      </div>
      <div className="rounded-b-xl rounded-tr-xl border border-line bg-panel/60 p-4">
        {tab === "THEME" ? (
          <ThemePanel quiz={quiz} />
        ) : (
          <BoardGrid quiz={quiz} round={tab} onOpenClue={setOpenClueId} />
        )}
      </div>

      {openEntry && (
        <ClueDrawer
          key={openEntry.clue.id}
          clue={openEntry.clue}
          category={openEntry.category}
          index={openIndex}
          total={flat.length}
          canGenerate={canGenerate}
          onClose={() => setOpenClueId(null)}
          onNavigate={navigate}
        />
      )}
    </>
  );
}

// ------------------------------------------------------------- confirm button

function ConfirmButton({
  label,
  confirmLabel,
  busyLabel,
  busy = false,
  disabled = false,
  tone,
  onConfirm,
}: {
  label: string;
  confirmLabel: string;
  busyLabel: string;
  busy?: boolean;
  disabled?: boolean;
  tone: "slate" | "red" | "amber";
  onConfirm: () => void;
}) {
  const [armed, setArmed] = useState(false);

  useEffect(() => {
    if (!armed) return;
    const t = setTimeout(() => setArmed(false), 4000);
    return () => clearTimeout(t);
  }, [armed]);

  const toneClass = {
    slate: "border-line text-slate-300 hover:border-slate-400 hover:text-white",
    red: "border-red-500/50 text-red-400 hover:border-red-400 hover:bg-red-500/10",
    amber:
      "border-[var(--wtq-accent)]/50 text-[var(--wtq-accent)] hover:bg-[color-mix(in_srgb,var(--wtq-accent)_10%,transparent)]",
  }[tone];

  return (
    <button
      type="button"
      disabled={disabled}
      onClick={() => {
        if (armed) {
          setArmed(false);
          onConfirm();
        } else {
          setArmed(true);
        }
      }}
      className={`rounded-xl border px-4 py-2 text-sm font-semibold transition-colors disabled:opacity-50 ${
        armed ? "border-red-400 bg-red-500/15 text-red-300" : toneClass
      }`}
    >
      {busy ? busyLabel : armed ? confirmLabel : label}
    </button>
  );
}
