"use client";

// Shared "Broadcast Night" styling atoms for the /play phone views. All colors
// flow from the CSS variables set on the page root wrapper in
// src/app/play/page.tsx: --wtq-accent, --wtq-board, --wtq-board2, --wtq-final,
// plus the derived --wtq-round (the current round's board color).

/** Full-screen stage background: violet-black with quiz-colored light washes. */
export const STAGE = "bg-stage spotlight";

/** Micro eyebrow label — mono, tracked-out, uppercase. */
export const EYEBROW = "font-mono text-[11px] uppercase tracking-[0.25em] text-slate-400";

/** Big mobile primary button, colored by the quiz accent. */
export const PRIMARY_BTN =
  "py-3 text-lg font-bold rounded-xl bg-[var(--wtq-accent)] text-black hover:brightness-110 active:translate-y-0.5 disabled:opacity-50 transition focus:outline-none focus-visible:ring-2 focus-visible:ring-white/80 focus-visible:ring-offset-2 focus-visible:ring-offset-stage";

/** Quiet secondary button (e.g. Skip) — stays out of the primary's way. */
export const QUIET_BTN =
  "py-3 text-lg font-semibold rounded-xl bg-white/5 border border-line text-slate-300 hover:bg-white/10 active:translate-y-0.5 disabled:opacity-50 transition focus:outline-none focus-visible:ring-2 focus-visible:ring-white/60";

/** Text field / textarea base — dark well with an accent focus ring. */
export const FIELD =
  "rounded-xl bg-black/40 border border-line text-white placeholder-slate-600 focus:outline-none focus:border-[var(--wtq-accent)] focus:ring-2 focus:ring-[var(--wtq-accent)]/40 disabled:opacity-50";

export function formatMoney(n: number): string {
  return n < 0 ? `−$${Math.abs(n).toLocaleString()}` : `$${n.toLocaleString()}`;
}

type PhoneHeaderProps = {
  left: string;
  leftSub?: string | null;
  score: number;
  scoreLabel?: string | null;
};

/** Top bar with player context on the left and the live score on the right. */
export function PhoneHeader({ left, leftSub, score, scoreLabel }: PhoneHeaderProps) {
  return (
    <header className="bg-black/40 px-4 py-3 border-b border-line">
      <div className="flex justify-between items-center">
        <div className="min-w-0">
          <p className="text-white font-semibold text-lg truncate">{left}</p>
          {leftSub ? <p className={`${EYEBROW} truncate mt-0.5`}>{leftSub}</p> : null}
        </div>
        <div className="text-right shrink-0 ml-3">
          <p
            className={`font-display text-2xl tracking-wide ${
              score >= 0 ? "text-[var(--wtq-accent)]" : "text-red-400"
            }`}
          >
            {formatMoney(score)}
          </p>
          {scoreLabel ? <p className={`${EYEBROW} mt-0.5`}>{scoreLabel}</p> : null}
        </div>
      </div>
    </header>
  );
}

type ErrorBannerProps = {
  message: string;
  onDismiss: () => void;
};

/** Small dismissible inline error line (no alert()s). */
export function ErrorBanner({ message, onDismiss }: ErrorBannerProps) {
  return (
    <div className="flex items-center gap-3 bg-red-950/60 border border-red-500/60 rounded-xl px-3 py-2 text-red-200">
      <span className="flex-1 text-left text-sm">{message}</span>
      <button
        type="button"
        onClick={onDismiss}
        aria-label="Dismiss error"
        className="text-red-300 hover:text-white text-xl leading-none px-1 rounded focus:outline-none focus-visible:ring-2 focus-visible:ring-red-300"
      >
        &times;
      </button>
    </div>
  );
}

/** Pulsing stand-by dot next to a quiet status line. */
export function StandByLine({ children }: { children: React.ReactNode }) {
  return (
    <p className="flex items-center justify-center gap-2 text-slate-400">
      <span
        aria-hidden
        className="pulse-dot inline-block w-2 h-2 rounded-full bg-[var(--wtq-accent)] shrink-0"
      />
      <span>{children}</span>
    </p>
  );
}

/** Full-screen loading state (hydration / first poll). */
export function LoadingScreen() {
  return (
    <div className={`min-h-screen ${STAGE} flex items-center justify-center p-6`}>
      <div className="text-center">
        <p className={`${EYEBROW} mb-3`}>Stand by</p>
        <StandByLine>Loading&hellip;</StandByLine>
      </div>
    </div>
  );
}
