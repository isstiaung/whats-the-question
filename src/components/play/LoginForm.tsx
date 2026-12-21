"use client";

import { useState, useTransition } from "react";
import { joinRun } from "@/app/play/actions";
import { sendAction } from "@/lib/client-net";
import type { QuizTheme } from "@/lib/types";
import { useSettings } from "@/providers/SettingsProvider";
import { ErrorBanner, EYEBROW, FIELD, PRIMARY_BTN, STAGE } from "./ui";

type LoginFormProps = {
  /** The running quiz's theme, or null before a game starts (falls back to the app name). */
  theme: QuizTheme | null;
  onLogin: (playerId: number, runId: number) => void;
  /** Set when this phone was signed out because its name joined on another phone. */
  playingElsewhere?: boolean;
};

export function LoginForm({ theme, onLogin, playingElsewhere = false }: LoginFormProps) {
  const { appName } = useSettings();
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const trimmed = name.trim();
    if (!trimmed) {
      setError("Please enter your name");
      return;
    }

    startTransition(async () => {
      const result = await sendAction(() => joinRun(trimmed));
      if (result.ok) {
        onLogin(result.playerId, result.runId);
      } else {
        setError(result.error);
      }
    });
  };

  return (
    <div className={`min-h-screen ${STAGE} flex flex-col items-center justify-center p-6`}>
      <div className="w-full max-w-sm">
        {/* The ticket booth: one show-card holds the marquee heading + join form. */}
        <div className="show-card px-6 py-8">
          <div className="text-center mb-8">
            <p className={`${EYEBROW} mb-3`}>Tonight&apos;s show</p>
            <h1 className="font-display uppercase text-4xl leading-tight text-[var(--wtq-accent)]">
              {theme ? theme.loginHeading : appName}
            </h1>
            {theme && <h2 className="font-clue text-xl text-slate-200 mt-2">{theme.loginSubheading}</h2>}
          </div>

          {playingElsewhere && (
            <p role="status" className="mb-5 rounded-xl border border-line bg-black/30 p-3 text-sm text-slate-300">
              You&apos;re now playing on another phone. Enter your name to play on this one instead.
            </p>
          )}

          <form onSubmit={handleSubmit} className="space-y-5">
            <div>
              <label htmlFor="name" className={`${EYEBROW} block mb-2`}>
                Your name
              </label>
              <input
                id="name"
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Your name..."
                disabled={isPending}
                autoFocus
                autoComplete="off"
                className={`w-full px-4 py-4 text-xl ${FIELD}`}
              />
              <p className="text-slate-400 text-sm mt-2">
                Played already? Use the same name to rejoin as the same player (your other phone gets signed out).
              </p>
            </div>

            {error && <ErrorBanner message={error} onDismiss={() => setError(null)} />}

            <button
              type="submit"
              disabled={isPending || !name.trim()}
              className={`w-full ${PRIMARY_BTN}`}
            >
              {isPending ? "Joining…" : "Join the game"}
            </button>
          </form>
        </div>

        <p className="text-slate-500 text-center mt-6 text-sm">Look at the TV after joining.</p>
      </div>
    </div>
  );
}
