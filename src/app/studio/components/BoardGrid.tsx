"use client";

import { useRouter } from "next/navigation";
import { useSettings } from "@/providers/SettingsProvider";
import { useState, useTransition } from "react";
import { updateCategory } from "@/app/studio/actions";
import type { StudioCategory, StudioClue, StudioQuiz } from "@/lib/studio";

type Round = StudioCategory["round"];

/**
 * Mirrors the TV board as an editing surface, rendered in this quiz's own
 * theme colors so editing doubles as a live theme preview.
 */
export function BoardGrid({
  quiz,
  round,
  onOpenClue,
}: {
  quiz: StudioQuiz;
  round: Round;
  onOpenClue: (clueId: string) => void;
}) {
  const { terms } = useSettings();
  const cats = quiz.categories.filter((c) => c.round === round).sort((a, b) => a.ord - b.ord);
  const headerColor =
    round === "JEOPARDY" ? quiz.theme.board1 : round === "DOUBLE_JEOPARDY" ? quiz.theme.board2 : quiz.theme.boardFinal;
  const accent = quiz.theme.accent;

  if (cats.length === 0) {
    return (
      <p className="font-clue rounded-xl border border-dashed border-line p-8 text-center text-sm text-slate-500">
        No categories in this round yet. If generation failed, retry it from the banner above.
      </p>
    );
  }

  if (round === "FINAL_JEOPARDY") {
    const cat = cats[0];
    const clue = [...cat.clues].sort((a, b) => a.ord - b.ord)[0];
    return (
      <div className="mx-auto max-w-xl space-y-3 py-2">
        <CategoryCell category={cat} color={headerColor} large />
        {clue ? (
          <FinalClueCard clue={clue} accent={accent} onClick={() => onOpenClue(clue.id)} />
        ) : (
          <p className="font-clue rounded-xl border border-dashed border-line p-6 text-center text-sm text-slate-500">
            No {terms.finalRound} clue yet.
          </p>
        )}
      </div>
    );
  }

  return (
    <div className="overflow-x-auto pb-2">
      <div className="grid min-w-[880px] grid-cols-6 gap-2">
        {cats.map((cat) => (
          <div key={cat.id} className="flex flex-col gap-2">
            <CategoryCell category={cat} color={headerColor} />
            {[0, 1, 2, 3, 4].map((ord) => {
              const clue = cat.clues.find((cl) => cl.ord === ord);
              return clue ? (
                <ClueCell key={clue.id} clue={clue} accent={accent} onClick={() => onOpenClue(clue.id)} />
              ) : (
                <div
                  key={ord}
                  className="flex min-h-[76px] items-center justify-center rounded-lg border border-dashed border-line text-xs text-slate-600"
                >
                  empty
                </div>
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
}

function ClueCell({ clue, accent, onClick }: { clue: StudioClue; accent: string; onClick: () => void }) {
  const snippet = clue.question.length > 42 ? `${clue.question.slice(0, 40).trimEnd()}…` : clue.question;
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex min-h-[76px] flex-col gap-1 rounded-lg border border-line bg-panel p-2 text-left transition-colors hover:border-[var(--jq-accent)]/70 hover:brightness-125"
    >
      <span className="flex w-full items-center justify-between gap-1">
        <span className="font-display text-base leading-none" style={{ color: accent }}>
          {clue.value != null ? `$${clue.value}` : "—"}
        </span>
        {clue.imageAt !== null && <span title="Has a picture">🖼️</span>}
        {clue.isDailyDouble && (
          <span className="rounded bg-[var(--jq-accent)] px-1 text-[10px] font-black text-black">DD</span>
        )}
      </span>
      <span className="font-clue line-clamp-2 text-xs leading-4 text-slate-300">{snippet}</span>
    </button>
  );
}

function FinalClueCard({ clue, accent, onClick }: { clue: StudioClue; accent: string; onClick: () => void }) {
  const { terms } = useSettings();
  return (
    <button
      type="button"
      onClick={onClick}
      className="w-full rounded-xl border border-line bg-panel p-4 text-left transition-colors hover:border-[var(--jq-accent)]/70 hover:brightness-125"
    >
      <span className="font-mono text-[11px] uppercase tracking-[0.25em]" style={{ color: accent }}>
        {terms.finalRound} — players wager
      </span>
      <p className="font-clue mt-2 line-clamp-3 text-sm text-slate-300">{clue.question}</p>
      <p className="mt-2 text-xs text-slate-500">
        Answer: <span className="text-slate-300">{clue.answer}</span>
      </p>
    </button>
  );
}

function CategoryCell({
  category,
  color,
  large = false,
}: {
  category: StudioCategory;
  color: string;
  large?: boolean;
}) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(category.name);
  const [desc, setDesc] = useState(category.description ?? "");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function open() {
    setName(category.name);
    setDesc(category.description ?? "");
    setError(null);
    setEditing(true);
  }

  function save() {
    if (pending || !name.trim()) return;
    startTransition(async () => {
      const res = await updateCategory(category.id, { name, description: desc.trim() || null });
      if (res.ok) {
        setEditing(false);
        router.refresh();
      } else {
        setError(res.error);
      }
    });
  }

  if (editing) {
    return (
      <div className="space-y-2 rounded-lg border border-[var(--jq-accent)]/60 bg-panel p-2">
        <input
          autoFocus
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Category name"
          aria-label="Category name"
          disabled={pending}
          className="w-full rounded border border-line bg-black/40 px-2 py-1 text-xs font-bold text-white focus:border-[var(--jq-accent)] focus:outline-none"
        />
        <textarea
          value={desc}
          onChange={(e) => setDesc(e.target.value)}
          placeholder="Description (optional hint)"
          aria-label="Category description"
          rows={2}
          disabled={pending}
          className="w-full resize-none rounded border border-line bg-black/40 px-2 py-1 text-xs text-white focus:border-[var(--jq-accent)] focus:outline-none"
        />
        {error && <p className="text-[11px] text-red-400">{error}</p>}
        <div className="flex gap-1">
          <button
            type="button"
            onClick={save}
            disabled={pending || !name.trim()}
            className="flex-1 rounded bg-[var(--jq-accent)] px-2 py-1 text-[11px] font-bold text-black transition hover:brightness-110 disabled:opacity-50"
          >
            {pending ? "Saving…" : "Save"}
          </button>
          <button
            type="button"
            onClick={() => setEditing(false)}
            disabled={pending}
            className="flex-1 rounded bg-white/10 px-2 py-1 text-[11px] font-semibold text-white transition-colors hover:bg-white/20 disabled:opacity-50"
          >
            Cancel
          </button>
        </div>
      </div>
    );
  }

  return (
    <button
      type="button"
      onClick={open}
      title="Edit category"
      style={{ backgroundColor: color }}
      className={`rounded-lg p-2 text-left transition hover:ring-2 hover:ring-[var(--jq-accent)]/70 ${large ? "min-h-[80px] p-4" : "min-h-[64px]"}`}
    >
      <span
        className={`font-display block uppercase leading-tight tracking-wide text-white ${large ? "text-base" : "text-xs"}`}
      >
        {category.name}
      </span>
      {category.description && (
        <span className={`mt-1 block text-white/70 ${large ? "text-xs" : "line-clamp-2 text-[10px] leading-3"}`}>
          {category.description}
        </span>
      )}
    </button>
  );
}
