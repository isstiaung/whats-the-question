"use client";

import { useRouter } from "next/navigation";
import { useSettings } from "@/providers/SettingsProvider";
import { useEffect, useState, useTransition } from "react";
import { regenerateClue, updateClue } from "@/app/studio/actions";
import { CluePicture } from "./CluePicture";
import type { StudioCategory, StudioClue } from "@/lib/studio";
import { roundLabel } from "@/lib/settings";

/**
 * Right-side drawer for reviewing one clue. Mount with key={clue.id} so field
 * state resets when Prev/Next moves to another clue.
 */
export function ClueDrawer({
  clue,
  category,
  index,
  total,
  canGenerate,
  onClose,
  onNavigate,
}: {
  clue: StudioClue;
  category: StudioCategory;
  index: number;
  total: number;
  canGenerate: boolean;
  onClose: () => void;
  onNavigate: (dir: 1 | -1) => void;
}) {
  const router = useRouter();
  const { terms } = useSettings();
  const isFinal = category.round === "FINAL_ROUND";
  const [question, setQuestion] = useState(clue.question);
  const [answer, setAnswer] = useState(clue.answer);
  const [isWager, setIsWager] = useState(clue.isWagerClue);
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [savePending, startSave] = useTransition();
  const [regenPending, startRegen] = useTransition();
  const busy = savePending || regenPending;
  const dirty = question !== clue.question || answer !== clue.answer || isWager !== clue.isWagerClue;

  useEffect(() => {
    if (!saved) return;
    const t = setTimeout(() => setSaved(false), 2500);
    return () => clearTimeout(t);
  }, [saved]);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (busy) return;
      const target = e.target as HTMLElement | null;
      const inField =
        !!target &&
        (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement || target.isContentEditable);
      if (e.key === "Escape") {
        if (inField) target.blur();
        else onClose();
        return;
      }
      if (inField) return;
      if (e.key === "ArrowLeft") {
        e.preventDefault();
        onNavigate(-1);
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        onNavigate(1);
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [busy, onClose, onNavigate]);

  function handleSave() {
    if (busy || !question.trim() || !answer.trim()) return;
    setError(null);
    startSave(async () => {
      const res = await updateClue(clue.id, isFinal ? { question, answer } : { question, answer, isWagerClue: isWager });
      if (res.ok) {
        setSaved(true);
        router.refresh();
      } else {
        setError(res.error);
      }
    });
  }

  function handleRegenerate() {
    if (busy) return;
    setError(null);
    startRegen(async () => {
      const res = await regenerateClue(clue.id, note.trim());
      if (res.ok) {
        setQuestion(res.question);
        setAnswer(res.answer);
        setNote("");
        router.refresh();
      } else {
        setError(res.error);
      }
    });
  }

  const navButton =
    "rounded-lg border border-line px-3 py-1.5 text-sm font-semibold text-slate-300 transition-colors hover:border-[var(--wtq-accent)]/60 hover:text-white disabled:opacity-40";

  return (
    <>
      <div className="fixed inset-0 z-40 bg-black/60" onClick={busy ? undefined : onClose} aria-hidden />
      <aside
        role="dialog"
        aria-modal="true"
        aria-label="Edit clue"
        className="fixed inset-y-0 right-0 z-50 flex w-full max-w-lg flex-col border-l border-line bg-panel shadow-2xl"
      >
        <div className="flex items-center justify-between gap-2 border-b border-line px-5 py-3">
          <div className="flex items-center gap-2">
            <button type="button" onClick={() => onNavigate(-1)} disabled={busy} className={navButton} aria-label="Previous clue">
              ← Prev
            </button>
            <span className="text-xs tabular-nums text-slate-500">
              Clue {index + 1} of {total}
            </span>
            <button type="button" onClick={() => onNavigate(1)} disabled={busy} className={navButton} aria-label="Next clue">
              Next →
            </button>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            aria-label="Close"
            className="rounded-lg px-2 py-1 text-lg leading-none text-slate-400 transition-colors hover:text-white disabled:opacity-40"
          >
            ✕
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
          <div>
            <p className="font-mono text-[11px] uppercase tracking-[0.25em] text-slate-500">
              {roundLabel(terms, category.round)}
            </p>
            <p className="font-display mt-0.5 uppercase tracking-wide text-white">{category.name}</p>
            <p className="font-display text-lg text-[var(--wtq-accent)]">
              {isFinal ? "No value — players wager" : clue.value != null ? `$${clue.value}` : "—"}
            </p>
          </div>

          <label className="block">
            <span className="mb-1 block text-xs font-semibold text-slate-400">Clue (read aloud)</span>
            <textarea
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              rows={5}
              disabled={busy}
              className="font-clue w-full resize-y rounded-lg border border-line bg-black/40 px-3 py-2 text-sm text-white focus:border-[var(--wtq-accent)] focus:outline-none disabled:opacity-60"
            />
          </label>

          <label className="block">
            <span className="mb-1 block text-xs font-semibold text-slate-400">Correct answer</span>
            <input
              value={answer}
              onChange={(e) => setAnswer(e.target.value)}
              disabled={busy}
              className="w-full rounded-lg border border-line bg-black/40 px-3 py-2 text-sm text-white focus:border-[var(--wtq-accent)] focus:outline-none disabled:opacity-60"
            />
          </label>

          <CluePicture clueId={clue.id} imageAt={clue.imageAt} />

          {!isFinal && (
            <label className="flex items-center gap-2 text-sm text-slate-300">
              <input
                type="checkbox"
                checked={isWager}
                onChange={(e) => setIsWager(e.target.checked)}
                disabled={busy}
                className="h-4 w-4 accent-[var(--wtq-accent)]"
              />
              {terms.wagerClue}
            </label>
          )}

          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={handleSave}
              disabled={busy || !question.trim() || !answer.trim()}
              className="rounded-xl bg-[var(--wtq-accent)] px-5 py-2 text-sm font-bold text-black transition hover:brightness-110 active:translate-y-0.5 disabled:opacity-50"
            >
              {savePending ? "Saving…" : "Save"}
            </button>
            {saved && <span className="pop-in text-sm text-green-400">Saved ✓</span>}
            {dirty && !saved && !busy && <span className="text-xs text-[var(--wtq-accent)]">Unsaved changes</span>}
          </div>

          {error && <p className="whitespace-pre-wrap text-sm text-red-400">{error}</p>}

          {canGenerate && (
            <div className="rounded-xl border border-line bg-black/30 p-4">
              <h3 className="font-mono text-[11px] uppercase tracking-[0.25em] text-slate-400">Ask the writers</h3>
              {regenPending ? (
                <div className="mt-3 flex items-center gap-3 text-sm text-slate-300">
                  <div
                    className="h-5 w-5 shrink-0 animate-spin rounded-full border-b-2 border-[var(--wtq-accent)]"
                    aria-hidden
                  />
                  Claude is rewriting this clue… usually 15–60 seconds.
                </div>
              ) : (
                <>
                  <textarea
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    rows={2}
                    disabled={busy}
                    placeholder="What should change? e.g. 'easier', 'about AR Rahman instead'"
                    aria-label="Regeneration note"
                    className="mt-2 w-full resize-y rounded-lg border border-line bg-black/40 px-3 py-2 text-sm text-white placeholder:text-slate-500 focus:border-[var(--wtq-accent)] focus:outline-none disabled:opacity-60"
                  />
                  <button
                    type="button"
                    onClick={handleRegenerate}
                    disabled={busy}
                    className="mt-2 rounded-xl border border-[var(--wtq-accent)]/60 px-4 py-2 text-sm font-bold text-[var(--wtq-accent)] transition-colors hover:bg-[color-mix(in_srgb,var(--wtq-accent)_10%,transparent)] disabled:opacity-50"
                  >
                    Regenerate with Claude
                  </button>
                </>
              )}
            </div>
          )}

          <p className="text-[11px] text-slate-600">Tip: ← and → move between clues, Esc closes.</p>
        </div>
      </aside>
    </>
  );
}
