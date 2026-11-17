"use client";

import { useState } from "react";

/** Where each role lands. Only the host honours ?from= (other roles can't reach other pages). */
const HOME = { player: "/play", screen: "/board" } as const;

export function UnlockForm({ target, initialError }: { target: string; initialError: string | null }) {
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(initialError);
  const [pending, setPending] = useState(false);
  const [reveal, setReveal] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!password.trim() || pending) return;
    setPending(true);
    setError(null);
    try {
      const res = await fetch("/api/unlock", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password: password.trim() }),
      });
      const data = (await res.json()) as { ok: boolean; role?: "host" | "player" | "screen"; error?: string };
      if (data.ok && data.role) {
        // Full navigation so middleware sees the fresh cookie everywhere.
        window.location.replace(data.role === "host" ? target : HOME[data.role]);
        return;
      }
      setError(data.error ?? "Wrong password");
      setPending(false);
    } catch {
      setError("Could not reach the server — try again");
      setPending(false);
    }
  };

  return (
    <form onSubmit={submit} className="space-y-4">
      <div className="relative">
        <input
          type={reveal ? "text" : "password"}
          inputMode="text"
          autoFocus
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          placeholder="Password or code"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          autoComplete="off"
          className="w-full rounded-xl border border-line bg-black/40 px-12 py-3 text-center text-lg text-white placeholder:text-slate-500 focus:border-[var(--wtq-accent)] focus:outline-none"
        />
        <button
          type="button"
          onClick={() => setReveal((r) => !r)}
          aria-label={reveal ? "Hide what you typed" : "Show what you typed"}
          className="absolute inset-y-0 right-2 my-auto h-9 rounded-lg px-2 text-xs font-semibold text-slate-400 hover:text-white focus-visible:outline-2 focus-visible:outline-[var(--wtq-accent)]"
        >
          {reveal ? "Hide" : "Show"}
        </button>
      </div>
      {error && <p className="text-sm text-red-400">{error}</p>}
      <button
        type="submit"
        disabled={pending || !password.trim()}
        className="w-full rounded-xl bg-[var(--wtq-accent)] py-3 text-lg font-bold text-black transition hover:brightness-110 active:translate-y-0.5 disabled:opacity-50"
      >
        {pending ? "Unlocking…" : "Let me in"}
      </button>
    </form>
  );
}
