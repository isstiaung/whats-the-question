import Link from "next/link";
import { LogoMark } from "@/components/LogoMark";
import { getDb } from "@/lib/db";
import { getSettings } from "@/lib/settings-store";

const SEATS = [
  {
    href: "/board",
    emoji: "📺",
    title: "The Stage",
    description: "Put the board on the TV",
  },
  {
    href: "/play",
    emoji: "📱",
    title: "Contestant",
    description: "Answer from your phone",
  },
  {
    href: "/host",
    emoji: "🎛️",
    title: "Control Room",
    description: "Run the show",
  },
  {
    href: "/leaderboard",
    emoji: "🏆",
    title: "Hall of Fame",
    description: "Wins and totals from every game",
  },
  {
    href: "/settings",
    emoji: "🎨",
    title: "Dressing Room",
    description: "Name, colors, music and rules",
  },
  {
    href: "/studio",
    emoji: "✍️",
    title: "Writers' Room",
    description: "Have Claude write your next quiz",
  },
];

export default async function Home() {
  const { appName } = await getSettings(await getDb());
  // The Writers' Room only exists on the dev machine (middleware enforces it too).
  const seats = process.env.NODE_ENV === "development" ? SEATS : SEATS.filter((seat) => seat.href !== "/studio");
  return (
    <div className="spotlight relative min-h-screen overflow-hidden text-white">
      <main className="mx-auto flex min-h-screen w-full max-w-4xl flex-col items-center justify-center gap-10 px-6 py-16">
        <header className="show-card w-full px-6 py-12 text-center sm:px-12">
          <div className="mb-4 flex justify-center">
            <LogoMark size={72} />
          </div>
          <p className="font-mono text-[11px] uppercase tracking-[0.25em] text-slate-400">
            Family game night
          </p>
          <h1 className="font-display mt-3 text-6xl uppercase leading-none text-[var(--wtq-accent)] [overflow-wrap:anywhere] sm:text-8xl">
            {appName}
          </h1>
          <p className="font-clue mt-4 text-lg italic text-slate-300 sm:text-xl">
            One board. Every phone. No mercy.
          </p>
        </header>

        <section className="w-full">
          <p className="mb-3 text-center font-mono text-[11px] uppercase tracking-[0.25em] text-slate-400">
            Take your seat
          </p>
          <nav className="grid gap-4 sm:grid-cols-2">
            {seats.map((seat, i) => (
              <Link
                key={seat.href}
                href={seat.href}
                className="group relative rounded-xl border border-line bg-panel p-5 transition hover:-translate-y-0.5 hover:border-[var(--wtq-accent)]/60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--wtq-accent)]"
              >
                <span className="absolute right-4 top-4 font-mono text-[11px] uppercase tracking-[0.25em] text-slate-500">
                  Seat {String(i + 1).padStart(2, "0")}
                </span>
                <span className="text-3xl" aria-hidden>
                  {seat.emoji}
                </span>
                <h2 className="font-display mt-3 text-xl uppercase tracking-wide text-white transition-colors group-hover:text-[var(--wtq-accent)]">
                  {seat.title}
                </h2>
                <p className="font-clue mt-1 text-sm text-slate-400">{seat.description}</p>
              </Link>
            ))}
          </nav>
        </section>
      </main>
    </div>
  );
}
