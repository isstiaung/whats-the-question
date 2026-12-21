import type { Highlight } from "@/lib/types";

const KINDS: Record<Highlight["kind"], { emoji: string; title: string; detail: (value: number) => string }> = {
  MOST_RIGHT: { emoji: "🎯", title: "Most right answers", detail: (n) => `${n} right` },
  BIGGEST_WAGER: { emoji: "🎲", title: "Biggest wager won", detail: (n) => `$${n.toLocaleString()}` },
  COMEBACK: { emoji: "🚀", title: "Best comeback", detail: (n) => `climbed $${n.toLocaleString()}` },
};

/** The game's best moments, under or beside the final standings. */
export function Highlights({ highlights, large = false }: { highlights: Highlight[]; large?: boolean }) {
  return (
    <ul className={large ? "space-y-4" : "grid gap-2 sm:grid-cols-3"}>
      {highlights.map((h) => {
        const kind = KINDS[h.kind];
        return (
          <li key={h.kind} className={`rounded-lg border border-white/10 bg-black/30 text-left ${large ? "px-6 py-4" : "px-3 py-2"}`}>
            <p className={`text-slate-400 ${large ? "text-lg" : "text-xs"}`}>
              <span aria-hidden>{kind.emoji}</span> {kind.title}
            </p>
            <p className={`font-semibold text-white [overflow-wrap:anywhere] ${large ? "text-2xl" : "text-sm"}`}>
              {h.names.join(" & ")} <span className="font-normal text-[var(--wtq-accent)]">{kind.detail(h.value)}</span>
            </p>
          </li>
        );
      })}
    </ul>
  );
}
