"use client";

import { useState } from "react";

export function UnlockForm({ target }: { target: string }) {
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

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
      const data = (await res.json()) as { ok: boolean; role?: "host" | "player"; error?: string };
      if (data.ok) {
        // Full navigation so middleware sees the fresh cookie everywhere.
        // Players go straight to their phone screen no matter where they came from.
        window.location.replace(data.role === "player" ? "/play" : target);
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
      <input
        type="password"
        inputMode="text"
        autoFocus
        value={password}
        onChange={(e) => setPassword(e.target.value)}
        placeholder="Password"
        className="w-full rounded-xl border border-line bg-black/40 px-4 py-3 text-center text-lg text-white placeholder:text-slate-500 focus:border-[var(--wtq-accent)] focus:outline-none"
      />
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
