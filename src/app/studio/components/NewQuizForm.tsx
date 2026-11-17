"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import type { FormEvent } from "react";
import { createQuiz } from "@/app/studio/actions";

export function NewQuizForm({ canGenerate }: { canGenerate: boolean }) {
  const router = useRouter();
  const [title, setTitle] = useState("");
  const [prompt, setPrompt] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!canGenerate || pending || !prompt.trim()) return;
    setError(null);
    startTransition(async () => {
      const res = await createQuiz({ title: title.trim() || undefined, prompt: prompt.trim() });
      if (res.ok) router.push(`/studio/${res.quizId}`);
      else setError(res.error);
    });
  }

  return (
    <form onSubmit={handleSubmit} className="show-card px-6 py-8 sm:px-8">
      <h2 className="font-display text-2xl uppercase tracking-wide text-[var(--wtq-accent)]">
        Pitch tonight&apos;s show
      </h2>
      <p className="font-clue mt-1 text-sm text-slate-400">
        Describe the quiz you want — theme, audience, difficulty. Claude writes all 61 clues.
      </p>
      <fieldset disabled={!canGenerate || pending} className="mt-4 space-y-3 disabled:opacity-60">
        <input
          type="text"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="Title (optional — Claude will name it)"
          aria-label="Quiz title"
          className="w-full rounded-lg border border-line bg-black/40 px-3 py-2 text-white placeholder:text-slate-500 focus:border-[var(--wtq-accent)] focus:outline-none"
        />
        <textarea
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          required
          rows={3}
          placeholder="e.g. 90s Tamil movies trivia for my parents — mix songs, actors, directors; keep round 1 easy"
          aria-label="Quiz prompt"
          className="w-full resize-y rounded-lg border border-line bg-black/40 px-3 py-2 text-white placeholder:text-slate-500 focus:border-[var(--wtq-accent)] focus:outline-none"
        />
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="submit"
            disabled={!prompt.trim()}
            className="rounded-xl bg-[var(--wtq-accent)] px-5 py-2 font-bold text-black transition hover:brightness-110 active:translate-y-0.5 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {pending ? "Creating…" : "Create with Claude"}
          </button>
          {pending && <span className="text-sm text-slate-400">Setting up the quiz…</span>}
        </div>
      </fieldset>
      {!canGenerate && (
        <p className="mt-3 text-sm text-slate-400">
          AI generation runs on the dev machine — run{" "}
          <code className="rounded bg-black/40 px-1.5 py-0.5 font-mono text-xs text-[var(--wtq-accent)]">
            npm run dev
          </code>{" "}
          locally to create quizzes.
        </p>
      )}
      {error && <p className="mt-3 text-sm text-red-400">{error}</p>}
    </form>
  );
}
