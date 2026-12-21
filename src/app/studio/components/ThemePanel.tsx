"use client";

import { AnswerSecondsSelect } from "@/components/AnswerSecondsSelect";
import { useRouter } from "next/navigation";
import { useSettings } from "@/providers/SettingsProvider";
import { useEffect, useState, useTransition } from "react";
import { updateQuizMeta } from "@/app/studio/actions";
import type { StudioQuiz } from "@/lib/studio";
import type { QuizTheme } from "@/lib/types";

type MsgRow = { min: string; message: string };

function seedMessages(theme: QuizTheme): MsgRow[] {
  const rows = theme.gameOverMessages.slice(0, 5).map((m) => ({ min: String(m.min), message: m.message }));
  while (rows.length < 5) rows.push({ min: "0", message: "" });
  return rows;
}

export function ThemePanel({ quiz }: { quiz: StudioQuiz }) {
  const router = useRouter();
  const { terms } = useSettings();
  const t = quiz.theme;
  const [text, setText] = useState({
    title: t.title,
    tagline: t.tagline,
    loginHeading: t.loginHeading,
    loginSubheading: t.loginSubheading,
  });
  const [colors, setColors] = useState({
    accent: t.accent,
    board1: t.board1,
    board2: t.board2,
    boardFinal: t.boardFinal,
  });
  const [messages, setMessages] = useState<MsgRow[]>(seedMessages(t));
  const [dailyDoubles, setDailyDoubles] = useState(quiz.rules.dailyDoubles);
  const [firstCorrectWins, setFirstCorrectWins] = useState(quiz.rules.firstCorrectWins);
  const [answerSeconds, setAnswerSeconds] = useState(quiz.rules.answerSeconds);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [pending, startTransition] = useTransition();

  useEffect(() => {
    if (!saved) return;
    const timer = setTimeout(() => setSaved(false), 3000);
    return () => clearTimeout(timer);
  }, [saved]);

  function setTextField(key: keyof typeof text, value: string) {
    setText((prev) => ({ ...prev, [key]: value }));
  }

  function setColor(key: keyof typeof colors, value: string) {
    setColors((prev) => ({ ...prev, [key]: value }));
  }

  function setRow(i: number, patch: Partial<MsgRow>) {
    setMessages((rows) => rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  }

  function save() {
    if (pending) return;
    setError(null);
    setSaved(false);
    const gameOverMessages = messages
      .filter((m) => m.message.trim())
      .map((m) => ({ min: Number(m.min), message: m.message.trim() }));
    if (gameOverMessages.some((m) => !Number.isFinite(m.min))) {
      setError("Every game-over message needs a numeric minimum score");
      return;
    }
    gameOverMessages.sort((a, b) => b.min - a.min);
    const theme: QuizTheme = {
      title: text.title.trim() || quiz.theme.title,
      tagline: text.tagline.trim(),
      loginHeading: text.loginHeading.trim(),
      loginSubheading: text.loginSubheading.trim(),
      accent: colors.accent,
      board1: colors.board1,
      board2: colors.board2,
      boardFinal: colors.boardFinal,
      gameOverMessages: gameOverMessages.length ? gameOverMessages : quiz.theme.gameOverMessages,
    };
    startTransition(async () => {
      const res = await updateQuizMeta(quiz.id, {
        title: quiz.title,
        description: quiz.description,
        theme,
        rules: { dailyDoubles, firstCorrectWins, answerSeconds },
      });
      if (res.ok) {
        setSaved(true);
        router.refresh();
      } else {
        setError(res.error);
      }
    });
  }

  const input =
    "w-full rounded-lg border border-line bg-black/40 px-3 py-2 text-sm text-white placeholder:text-slate-500 focus:border-[var(--jq-accent)] focus:outline-none";

  return (
    <div className="mx-auto max-w-3xl">
      <fieldset disabled={pending} className="space-y-8 disabled:opacity-70">
        <section>
          <h3 className="mb-3 font-mono text-[11px] uppercase tracking-[0.25em] text-slate-400">Display text</h3>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block">
              <span className="mb-1 block text-xs font-semibold text-slate-400">Theme title (shown on the board)</span>
              <input value={text.title} onChange={(e) => setTextField("title", e.target.value)} className={input} />
            </label>
            <label className="block">
              <span className="mb-1 block text-xs font-semibold text-slate-400">Tagline</span>
              <input value={text.tagline} onChange={(e) => setTextField("tagline", e.target.value)} className={input} />
            </label>
            <label className="block">
              <span className="mb-1 block text-xs font-semibold text-slate-400">Login heading (phone screen)</span>
              <input
                value={text.loginHeading}
                onChange={(e) => setTextField("loginHeading", e.target.value)}
                className={input}
              />
            </label>
            <label className="block">
              <span className="mb-1 block text-xs font-semibold text-slate-400">Login subheading</span>
              <input
                value={text.loginSubheading}
                onChange={(e) => setTextField("loginSubheading", e.target.value)}
                className={input}
              />
            </label>
          </div>
        </section>

        <section>
          <h3 className="mb-3 font-mono text-[11px] uppercase tracking-[0.25em] text-slate-400">Colors</h3>
          <div className="grid gap-2 sm:grid-cols-2">
            <ColorField label="Accent (headings, values)" value={colors.accent} onChange={(v) => setColor("accent", v)} />
            <ColorField label="Round 1 board" value={colors.board1} onChange={(v) => setColor("board1", v)} />
            <ColorField label="Round 2 board" value={colors.board2} onChange={(v) => setColor("board2", v)} />
            <ColorField label={`${terms.finalRound} board`} value={colors.boardFinal} onChange={(v) => setColor("boardFinal", v)} />
          </div>
          <div className="mt-3 flex flex-wrap items-start gap-3 rounded-xl border border-line bg-black/30 p-3">
            {[
              { label: "Round 1", bg: colors.board1, sample: "$400" },
              { label: "Round 2", bg: colors.board2, sample: "$800" },
              { label: "Final", bg: colors.boardFinal, sample: "FINAL" },
            ].map((tile) => (
              <div key={tile.label} className="text-center">
                <div
                  className="font-display flex h-14 w-24 items-center justify-center rounded-lg text-base"
                  style={{ backgroundColor: tile.bg, color: colors.accent }}
                >
                  {tile.sample}
                </div>
                <p className="mt-1 text-[10px] text-slate-500">{tile.label}</p>
              </div>
            ))}
            <div className="text-center">
              <div
                className="font-display flex h-14 w-32 items-center justify-center rounded-lg border border-line bg-panel px-2 text-xs uppercase leading-tight tracking-wide"
                style={{ color: colors.accent }}
              >
                <span className="line-clamp-2">{text.title || "Title"}</span>
              </div>
              <p className="mt-1 text-[10px] text-slate-500">Accent</p>
            </div>
          </div>
        </section>

        <section>
          <h3 className="mb-1 font-mono text-[11px] uppercase tracking-[0.25em] text-slate-400">Game over messages</h3>
          <p className="mb-3 text-xs text-slate-500">
            Shown on the final scoreboard — the first row whose minimum score the player reaches wins. Rows are sorted
            automatically; leave a message blank to drop it.
          </p>
          <div className="space-y-2">
            {messages.map((row, i) => (
              <div key={i} className="flex gap-2">
                <input
                  type="number"
                  value={row.min}
                  onChange={(e) => setRow(i, { min: e.target.value })}
                  aria-label={`Minimum score for message ${i + 1}`}
                  className="w-28 rounded-lg border border-line bg-black/40 px-2 py-1.5 text-sm text-white focus:border-[var(--jq-accent)] focus:outline-none"
                />
                <input
                  type="text"
                  value={row.message}
                  onChange={(e) => setRow(i, { message: e.target.value })}
                  placeholder="Message"
                  aria-label={`Message ${i + 1}`}
                  className="flex-1 rounded-lg border border-line bg-black/40 px-3 py-1.5 text-sm text-white placeholder:text-slate-600 focus:border-[var(--jq-accent)] focus:outline-none"
                />
              </div>
            ))}
          </div>
        </section>

        <section>
          <h3 className="mb-3 font-mono text-[11px] uppercase tracking-[0.25em] text-slate-400">Rules</h3>
          <label className="flex items-start gap-3 text-sm text-slate-300">
            <input
              type="checkbox"
              checked={dailyDoubles}
              onChange={(e) => setDailyDoubles(e.target.checked)}
              className="mt-0.5 h-4 w-4 accent-[var(--jq-accent)]"
            />
            <span>
              {terms.wagerClue} clues
              <span className="block text-xs text-slate-500">
                When off, {terms.wagerClue} clues play as regular clues — no wagering, face value. The host can also toggle
                this from the control panel during a game.
              </span>
            </span>
          </label>
          <label className="mt-3 flex items-start gap-3 text-sm text-slate-300">
            <input
              type="checkbox"
              checked={firstCorrectWins}
              onChange={(e) => setFirstCorrectWins(e.target.checked)}
              className="mt-0.5 h-4 w-4 accent-[var(--jq-accent)]"
            />
            <span>
              One winner per clue
              <span className="block text-xs text-slate-500">
                Only the first answer marked Correct scores; a later right answer scores $0. Wrong answers still lose the
                points. When off, every right answer scores. The {terms.finalRound} always pays everyone who&apos;s right.
                The host can also toggle this during a game.
              </span>
            </span>
          </label>
          <div className="mt-3">
            <AnswerSecondsSelect value={answerSeconds} onChange={setAnswerSeconds} />
          </div>
        </section>

        <div className="flex items-center gap-3 border-t border-line pt-4">
          <button
            type="button"
            onClick={save}
            className="rounded-xl bg-[var(--jq-accent)] px-5 py-2 text-sm font-bold text-black transition hover:brightness-110 active:translate-y-0.5 disabled:opacity-50"
          >
            {pending ? "Saving…" : "Save theme & rules"}
          </button>
          {saved && <span className="pop-in text-sm text-green-400" role="status">Saved ✓</span>}
        </div>
      </fieldset>
      {error && <p className="mt-3 text-sm text-red-400">{error}</p>}
    </div>
  );
}

function ColorField({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  return (
    <label className="flex items-center gap-3 rounded-lg border border-line bg-black/30 px-3 py-2">
      <input
        type="color"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        aria-label={label}
        className="h-8 w-10 shrink-0 rounded border-0 bg-transparent p-0"
      />
      <span className="flex-1 text-sm text-slate-300">{label}</span>
      <code className="font-mono text-xs text-slate-500">{value}</code>
    </label>
  );
}
