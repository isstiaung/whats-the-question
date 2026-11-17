"use client";

import { useEffect } from "react";

type CategoryDescriptionModalProps = {
  categoryName: string;
  description: string | null;
  onClose: () => void;
};

export function CategoryDescriptionModal({
  categoryName,
  description,
  onClose,
}: CategoryDescriptionModalProps) {
  // Close on escape key
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-2xl border border-[var(--wtq-accent)]/50 bg-panel p-6 shadow-2xl shadow-black/60"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="mb-4 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="font-mono text-[11px] uppercase tracking-[0.25em] text-slate-400">Category</p>
            <h2 className="mt-1 font-display text-2xl tracking-wide text-[var(--wtq-accent)]">{categoryName}</h2>
          </div>
          <button
            onClick={onClose}
            className="rounded text-2xl leading-none text-slate-400 transition-colors hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--wtq-accent)]"
            aria-label="Close"
          >
            &times;
          </button>
        </div>

        {/* Description */}
        <div className="text-white">
          {description ? (
            <p className="font-clue text-lg leading-relaxed">{description}</p>
          ) : (
            <p className="italic text-slate-400">No description available</p>
          )}
        </div>

        {/* Close button */}
        <div className="mt-6 text-center">
          <button
            onClick={onClose}
            className="rounded-xl bg-[var(--wtq-accent)] px-6 py-2 font-bold text-black transition hover:brightness-110 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white active:translate-y-0.5"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
