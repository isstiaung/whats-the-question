import type { Metadata } from "next";
import Link from "next/link";
import { getDb } from "@/lib/db";
import { getLeaderboard } from "@/lib/recap";
import { requireHost } from "@/lib/server-auth";

export const metadata: Metadata = { title: "Leaderboard" };

const money = (n: number) => (n < 0 ? `−$${Math.abs(n).toLocaleString()}` : `$${n.toLocaleString()}`);

export default async function LeaderboardPage() {
  await requireHost();
  const rows = await getLeaderboard(await getDb());
  return (
    <div className="spotlight min-h-screen text-white">
      <main className="mx-auto w-full max-w-3xl px-4 py-10 sm:px-6">
        <Link href="/" className="font-mono text-[11px] uppercase tracking-[0.25em] text-slate-400 hover:text-[var(--wtq-accent)]">
          ← Home
        </Link>
        <h1 className="font-display mt-3 text-5xl uppercase text-[var(--wtq-accent)]">Leaderboard</h1>
        <p className="font-clue mt-2 text-slate-300">Every finished game, added up by name. Use the same name each time to keep your record.</p>
        {rows.length === 0 ? (
          <p className="mt-8 text-slate-400">No finished games yet.</p>
        ) : (
          <div className="mt-6 overflow-x-auto rounded-xl border border-line bg-panel">
            <table className="w-full text-left text-sm">
              <thead className="text-xs text-slate-400">
                <tr>
                  <th className="px-4 py-3">Player</th>
                  <th className="px-3 py-3 text-right">Wins</th>
                  <th className="px-3 py-3 text-right">Games</th>
                  <th className="px-3 py-3 text-right">Total</th>
                  <th className="px-4 py-3 text-right">Best game</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.name} className="border-t border-line tabular-nums">
                    <td className="px-4 py-3 font-semibold text-white [overflow-wrap:anywhere]">{r.name}</td>
                    <td className="px-3 py-3 text-right font-bold text-[var(--wtq-accent)]">{r.wins}</td>
                    <td className="px-3 py-3 text-right text-slate-300">{r.games}</td>
                    <td className={`px-3 py-3 text-right ${r.total < 0 ? "text-red-400" : "text-slate-300"}`}>{money(r.total)}</td>
                    <td className="px-4 py-3 text-right text-slate-300">{money(r.best)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </main>
    </div>
  );
}
