"use client";

import { useSettings } from "@/providers/SettingsProvider";
// Shared plumbing for the /host control panel: a transition-wrapped server
// action runner with inline error state, a two-click confirm button, and
// small chip/formatting helpers. Kept in one file so phase panels stay lean.

import { useCallback, useEffect, useState, useTransition, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { sendAction } from "@/lib/client-net";
import type { ActionResult, ActiveCluePublic, JudgeVerdict } from "@/lib/types";

/** The host's view of the active clue — the answer stays null until submissions are locked. */
export type HostClue = ActiveCluePublic & { answer: string | null };

/** Holds a phase's main button: pinned to the bottom of a phone, in the flow on bigger screens. */
export const ACTION_BAR =
  "sticky bottom-0 z-10 -mx-3 flex flex-col items-center gap-2 border-t border-line bg-stage px-3 py-3 md:static md:mx-0 md:border-0 md:bg-transparent md:p-0";

export const MEDALS = ["🥇", "🥈", "🥉"];

/**
 * Runs a server action inside a transition, surfaces `{ok:false}` errors for
 * inline display, and refetches the host poll immediately on success so the
 * panel doesn't wait out the polling interval. No optimistic UI — the server
 * stays the source of truth.
 */
export function useHostAction() {
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const queryClient = useQueryClient();

  const exec = useCallback(
    (action: () => Promise<ActionResult>) => {
      setError(null);
      startTransition(async () => {
        const result = await sendAction(action);
        if (!result.ok) {
          setError(result.error);
          return;
        }
        await queryClient.invalidateQueries({ queryKey: ["poll", "host"] });
      });
    },
    [queryClient]
  );

  return { isPending, error, exec };
}

/** Small inline error line, rendered near the button that failed. */
export function ErrorText({ error, className = "" }: { error: string | null; className?: string }) {
  if (!error) return null;
  return (
    <p role="alert" className={`text-xs font-medium text-red-400 ${className}`}>
      {error}
    </p>
  );
}

type ConfirmButtonProps = {
  label: ReactNode;
  confirmLabel: ReactNode;
  onConfirm: () => void;
  disabled?: boolean;
  className?: string;
  /** Styling while armed (falls back to `className`). */
  armedClassName?: string;
  title?: string;
};

/** Two-click confirm: first click arms the button ("Sure? …"), second fires.
 *  Disarms itself after a few seconds if the host doesn't follow through. */
export function ConfirmButton({
  label,
  confirmLabel,
  onConfirm,
  disabled = false,
  className = "",
  armedClassName,
  title,
}: ConfirmButtonProps) {
  const [armed, setArmed] = useState(false);

  useEffect(() => {
    if (!armed) return;
    const timer = setTimeout(() => setArmed(false), 4000);
    return () => clearTimeout(timer);
  }, [armed]);

  return (
    <button
      type="button"
      title={title}
      disabled={disabled}
      onClick={() => {
        if (!armed) {
          setArmed(true);
          return;
        }
        setArmed(false);
        onConfirm();
      }}
      className={armed && armedClassName ? armedClassName : className}
    >
      {armed ? confirmLabel : label}
    </button>
  );
}

/** The three verdict buttons, as judging and "Fix" on the result both show them. */
export const VERDICTS: { verdict: JudgeVerdict; label: string; idle: string; active: string }[] = [
  {
    verdict: "CORRECT",
    label: "✓ Correct",
    idle: "border-green-700/60 text-green-300 hover:bg-green-900/40",
    active: "border-green-500 bg-green-700 text-white",
  },
  {
    verdict: "INCORRECT",
    label: "✗ Incorrect",
    idle: "border-red-700/60 text-red-300 hover:bg-red-900/40",
    active: "border-red-500 bg-red-700 text-white",
  },
  {
    verdict: "NO_SCORE",
    label: "Skip",
    idle: "border-line text-slate-300 hover:bg-white/10",
    active: "border-slate-300 bg-slate-600 text-white",
  },
];

const CHIP_TONES = {
  slate: "bg-white/5 text-slate-300 ring-1 ring-inset ring-line",
  amber: "bg-amber-500/15 text-amber-300 ring-1 ring-inset ring-amber-500/40",
  green: "bg-green-500/15 text-green-300 ring-1 ring-inset ring-green-500/40",
  red: "bg-red-500/15 text-red-300 ring-1 ring-inset ring-red-500/40",
  purple: "bg-purple-500/15 text-purple-300 ring-1 ring-inset ring-purple-500/40",
  sky: "bg-sky-500/15 text-sky-300 ring-1 ring-inset ring-sky-500/40",
} as const;

export type ChipTone = keyof typeof CHIP_TONES;

export function Chip({
  tone = "slate",
  className = "",
  children,
}: {
  tone?: ChipTone;
  className?: string;
  children: ReactNode;
}) {
  return (
    <span
      className={`inline-flex items-center whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-semibold ${CHIP_TONES[tone]} ${className}`}
    >
      {children}
    </span>
  );
}

/** "$1,200" (negative values render as "−$1,200"). */
export function fmtMoney(n: number): string {
  return n < 0 ? `−$${Math.abs(n).toLocaleString()}` : `$${n.toLocaleString()}`;
}

/** "+$400" / "−$400" / "$0" — for score deltas. */
export function fmtDelta(n: number | null | undefined): string {
  if (!n) return "$0";
  return n > 0 ? `+$${n.toLocaleString()}` : `−$${Math.abs(n).toLocaleString()}`;
}

/** e.g. "16 May 2026" (timestamps are Date.now() milliseconds). */
export function fmtDate(ms: number): string {
  return new Date(ms).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}

export function fmtTime(ms: number): string {
  return new Date(ms).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
}

/** Category / value / clue-type context line shown above phase panels. */
export function ClueMeta({ clue }: { clue: HostClue }) {
  const { terms } = useSettings();
  return (
    <div className="flex flex-wrap items-center justify-center gap-2 text-sm text-slate-300">
      <span className="font-semibold text-white">{clue.categoryName}</span>
      {clue.value != null && (
        <span className="font-display text-lg tracking-wide text-[var(--jq-accent)]">{fmtMoney(clue.value)}</span>
      )}
      {clue.isDailyDouble && <Chip tone="amber">{terms.wagerClue}</Chip>}
      {clue.isFinal && <Chip tone="purple">{terms.finalRound}</Chip>}
    </div>
  );
}

/** Green host-only answer box — locked until submissions are locked, so the host can play too. */
export function AnswerBox({ answer, compact = false }: { answer: string | null; compact?: boolean }) {
  if (answer === null) {
    return (
      <div className="rounded-xl border-2 border-dashed border-line bg-panel px-4 py-3">
        <p className="font-mono text-[11px] uppercase tracking-[0.25em] text-slate-500">Correct answer</p>
        <p className={`font-clue font-bold text-slate-400 ${compact ? "text-lg" : "text-2xl"}`}>
          🔒 Revealed when you lock answers
        </p>
      </div>
    );
  }
  return (
    <div className="rounded-xl border-2 border-green-600 bg-panel px-4 py-3">
      <p className="font-mono text-[11px] uppercase tracking-[0.25em] text-green-500/80">Correct answer — host only</p>
      <p className={`font-clue font-bold text-green-400 ${compact ? "text-lg" : "text-2xl"}`}>{answer}</p>
    </div>
  );
}
