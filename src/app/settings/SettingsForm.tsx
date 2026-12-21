"use client";

import { useEffect, useRef, useState, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import {
  DEFAULT_SETTINGS,
  MUSIC_MAX_BYTES,
  MUSIC_MIME_TYPES,
  THEME_PRESETS,
  type AppSettings,
  type MusicFile,
  type PublicSettings,
  type UiTheme,
} from "@/lib/settings";
import type { HostEntry } from "@/lib/auth";
import { AnswerSecondsSelect } from "@/components/AnswerSecondsSelect";
import { addHost, createPairCode, removeHost, saveSettings, signOut, signOutAllDevices } from "./actions";

export type AccountInfo = { email: string; isAdmin: boolean; hosts: HostEntry[] };

const CARD = "rounded-xl border border-line bg-panel p-5 sm:p-6";
const EYEBROW = "font-mono text-[11px] uppercase tracking-[0.25em] text-slate-400";
const INPUT =
  "w-full rounded-lg border border-line bg-black/30 px-3 py-2 text-white placeholder:text-slate-500 focus-visible:border-[var(--wtq-accent)] focus-visible:outline-none";
const BUTTON =
  "rounded-lg border border-line bg-black/20 px-4 py-2 text-sm font-semibold text-slate-200 transition hover:bg-white/5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--wtq-accent)] disabled:opacity-50";

const COLOR_FIELDS: { key: keyof UiTheme; label: string; hint: string }[] = [
  { key: "accent", label: "Accent", hint: "Headings, money values, buttons, marquee bulbs" },
  { key: "board1", label: "Round 1 board", hint: "" },
  { key: "board2", label: "Round 2 board", hint: "" },
  { key: "boardFinal", label: "Final round", hint: "" },
  { key: "stage", label: "Background", hint: "Behind everything" },
  { key: "panel", label: "Panels", hint: "Cards and sidebars" },
  { key: "line", label: "Borders", hint: "" },
];

/** Maps a UiTheme key to the CSS var the root layout sets on <html>. */
const CSS_VAR: Record<keyof UiTheme, string> = {
  accent: "--wtq-accent",
  board1: "--wtq-board",
  board2: "--wtq-board2",
  boardFinal: "--wtq-final",
  stage: "--wtq-stage",
  panel: "--wtq-panel",
  line: "--wtq-line",
};

function stripMusicFile(settings: PublicSettings): AppSettings {
  const copy: Partial<PublicSettings> = { ...settings };
  delete copy.musicFile;
  return copy as AppSettings;
}

export function SettingsForm({ initial, account }: { initial: PublicSettings; account: AccountInfo }) {
  const router = useRouter();
  const [draft, setDraft] = useState<AppSettings>(() => stripMusicFile(initial));
  const [saved, setSaved] = useState<AppSettings>(() => stripMusicFile(initial));
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [isSaving, startSaving] = useTransition();
  const dirty = JSON.stringify(draft) !== JSON.stringify(saved);

  // Live preview: paint the draft colors onto <html> as they change; put the
  // saved ones back when leaving the page so an unsaved draft never sticks.
  useEffect(() => {
    const root = document.documentElement;
    for (const { key } of COLOR_FIELDS) root.style.setProperty(CSS_VAR[key], draft.theme[key]);
  }, [draft.theme]);
  useEffect(() => {
    const root = document.documentElement;
    return () => {
      for (const { key } of COLOR_FIELDS) root.style.setProperty(CSS_VAR[key], saved.theme[key]);
    };
  }, [saved.theme]);

  // Warn before navigating away with unsaved changes.
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const update = (patch: Partial<AppSettings>) => {
    setNotice(null);
    setDraft((d) => ({ ...d, ...patch }));
  };

  const save = () => {
    setError(null);
    setNotice(null);
    startSaving(async () => {
      const res = await saveSettings(draft);
      if (!res.ok) {
        setError(res.error);
        return;
      }
      setDraft(res.settings);
      setSaved(res.settings);
      setNotice("Saved. Open screens update on their next load.");
      router.refresh();
    });
  };

  return (
    <div className="mt-8 space-y-6 pb-28">
      <Section title="The show" description="Shown on the TV idle screen, the phone sign-in, the unlock page and the browser tab.">
        <Field label="App name">
          <input className={INPUT} value={draft.appName} maxLength={40} onChange={(e) => update({ appName: e.target.value })} />
        </Field>
      </Section>

      <Section title="Game terms" description="What the screens call each round and the hidden wager clues. Call them whatever your family calls them.">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          {(
            [
              ["round1", "Round 1"],
              ["round2", "Round 2 (double values)"],
              ["finalRound", "Final round"],
              ["wagerClue", "Hidden wager clue"],
            ] as const
          ).map(([key, label]) => (
            <Field key={key} label={label}>
              <input
                className={INPUT}
                value={draft.terms[key]}
                maxLength={40}
                placeholder={DEFAULT_SETTINGS.terms[key]}
                onChange={(e) => update({ terms: { ...draft.terms, [key]: e.target.value } })}
              />
            </Field>
          ))}
        </div>
      </Section>

      <Section title="Look" description="Colors preview live on this page; save to apply them everywhere.">
        <div className="flex flex-wrap gap-2">
          {THEME_PRESETS.map((preset) => (
            <button key={preset.name} type="button" className={BUTTON} onClick={() => update({ theme: preset.theme })}>
              <span className="mr-2 inline-flex -space-x-1 align-middle" aria-hidden>
                {[preset.theme.accent, preset.theme.board1, preset.theme.board2, preset.theme.stage].map((c) => (
                  <span key={c} className="inline-block h-3.5 w-3.5 rounded-full ring-1 ring-black/40" style={{ backgroundColor: c }} />
                ))}
              </span>
              {preset.name}
            </button>
          ))}
        </div>
        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
          {COLOR_FIELDS.map(({ key, label, hint }) => (
            <ColorField
              key={key}
              label={label}
              hint={hint}
              value={draft.theme[key]}
              onChange={(v) => update({ theme: { ...draft.theme, [key]: v } })}
            />
          ))}
        </div>
        <Toggle
          className="mt-4"
          checked={draft.overrideQuizColors}
          onChange={(v) => update({ overrideQuizColors: v })}
          label="Use these colors for every quiz"
          description="Each quiz comes with its own accent and board colors. Turn this on to always use the colors above instead."
        />
      </Section>

      <Section title="Rules for new quizzes" description="Where a new quiz starts. Each quiz can still change its own rules in the Studio.">
        <div className="space-y-3">
          <Toggle
            checked={draft.defaultRules.wagerClues}
            onChange={(v) => update({ defaultRules: { ...draft.defaultRules, wagerClues: v } })}
            label={`${draft.terms.wagerClue} clues`}
            description="When off, they play as regular clues at face value. The host can also flip this mid-game between clues."
          />
          <Toggle
            checked={draft.defaultRules.firstCorrectWins}
            onChange={(v) => update({ defaultRules: { ...draft.defaultRules, firstCorrectWins: v } })}
            label="One winner per clue"
            description="Only the first answer marked Correct scores; later right answers score $0. When off, every right answer scores. The final round always pays everyone who's right."
          />
          <AnswerSecondsSelect
            value={draft.defaultRules.answerSeconds}
            onChange={(v) => update({ defaultRules: { ...draft.defaultRules, answerSeconds: v } })}
          />
        </div>
      </Section>

      <MusicSection
        initialFile={initial.musicFile}
        enabled={draft.music.enabled}
        volume={draft.music.volume}
        onChange={(music) => update({ music: { ...draft.music, ...music } })}
      />

      <AccountSection email={account.email} isAdmin={account.isAdmin} />

      {account.isAdmin && <HostsSection initial={account.hosts} />}

      <DevicesSection />

      <div className="fixed inset-x-0 bottom-0 border-t border-line bg-stage/90 backdrop-blur">
        <div className="mx-auto flex max-w-3xl flex-wrap items-center gap-3 px-4 py-3 sm:px-6">
          <button
            type="button"
            onClick={save}
            disabled={!dirty || isSaving}
            className="rounded-xl bg-[var(--wtq-accent)] px-6 py-2.5 font-bold text-black transition hover:brightness-110 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white disabled:opacity-40"
          >
            {isSaving ? "Saving…" : "Save settings"}
          </button>
          <button type="button" className={BUTTON} disabled={!dirty || isSaving} onClick={() => setDraft(saved)}>
            Discard changes
          </button>
          <button
            type="button"
            className="ml-auto text-sm text-slate-400 underline-offset-4 hover:text-white hover:underline"
            onClick={() => update({ ...DEFAULT_SETTINGS, music: draft.music })}
          >
            Reset to defaults
          </button>
          <p role="status" className="w-full text-sm">
            {error ? <span className="text-red-400">{error}</span> : notice ? <span className="text-green-300">{notice}</span> : null}
          </p>
        </div>
      </div>
    </div>
  );
}

function MusicSection({
  initialFile,
  enabled,
  volume,
  onChange,
}: {
  initialFile: MusicFile | null;
  enabled: boolean;
  volume: number;
  onChange: (music: { enabled?: boolean; volume?: number }) => void;
}) {
  const router = useRouter();
  const [file, setFile] = useState<MusicFile | null>(initialFile);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [playing, setPlaying] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  useEffect(() => () => audioRef.current?.pause(), []);
  useEffect(() => {
    if (audioRef.current) audioRef.current.volume = volume;
  }, [volume]);

  const stopPreview = () => {
    audioRef.current?.pause();
    audioRef.current = null;
    setPlaying(false);
  };

  const togglePreview = () => {
    if (!file) return;
    if (playing) return stopPreview();
    const audio = new Audio(`/api/settings/music?v=${file.updatedAt}`);
    audio.volume = volume;
    audio.onended = () => setPlaying(false);
    audioRef.current = audio;
    audio.play().then(() => setPlaying(true), () => setError("Your browser blocked playback — try again"));
  };

  const upload = async (picked: File) => {
    setError(null);
    if (picked.size > MUSIC_MAX_BYTES) {
      setError(`That file is ${(picked.size / 1e6).toFixed(1)}MB — the limit is ${MUSIC_MAX_BYTES / 1e6}MB (about 90 seconds of 128kbps MP3).`);
      return;
    }
    stopPreview();
    setBusy(true);
    try {
      const body = new FormData();
      body.set("file", picked);
      const res = await fetch("/api/settings/music", { method: "POST", body });
      const json = (await res.json()) as { ok: boolean; error?: string; musicFile?: MusicFile };
      if (!json.ok || !json.musicFile) throw new Error(json.error ?? "Upload failed");
      setFile(json.musicFile);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Upload failed");
    } finally {
      setBusy(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  };

  const remove = async () => {
    setError(null);
    stopPreview();
    setBusy(true);
    try {
      const res = await fetch("/api/settings/music", { method: "DELETE" });
      const json = (await res.json()) as { ok: boolean; error?: string };
      if (!json.ok) throw new Error(json.error ?? "Couldn't remove the track");
      setFile(null);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't remove the track");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Section
      title="Theme music"
      description="Loops on the host screen while players are answering. Bring your own track: nothing ships with the app. Uploads and removals apply right away."
    >
      <div className="flex flex-wrap items-center gap-3">
        {file ? (
          <>
            <div className="w-full min-w-0 sm:w-auto sm:flex-1">
              <p className="truncate font-semibold text-white">{file.name}</p>
              <p className="text-xs text-slate-400">{(file.size / 1e6).toFixed(2)}MB</p>
            </div>
            <button type="button" className={BUTTON} onClick={togglePreview} disabled={busy}>
              {playing ? "Stop" : "Preview"}
            </button>
            <button type="button" className={BUTTON} onClick={() => inputRef.current?.click()} disabled={busy}>
              Replace
            </button>
            <button type="button" className={BUTTON} onClick={remove} disabled={busy}>
              Remove
            </button>
          </>
        ) : (
          <button type="button" className={BUTTON} onClick={() => inputRef.current?.click()} disabled={busy}>
            {busy ? "Uploading…" : "Upload a track"}
          </button>
        )}
        <input
          ref={inputRef}
          type="file"
          accept={MUSIC_MIME_TYPES.join(",")}
          className="hidden"
          onChange={(e) => {
            const picked = e.target.files?.[0];
            if (picked) void upload(picked);
          }}
        />
      </div>
      <p className="mt-2 text-xs text-slate-500">MP3, M4A, OGG, WAV or WebM, up to {MUSIC_MAX_BYTES / 1e6}MB.</p>
      {error && <p className="mt-2 text-sm text-red-400">{error}</p>}

      <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Toggle checked={enabled} onChange={(v) => onChange({ enabled: v })} label="Play during questions" />
        <label className="block">
          <span className={EYEBROW}>Volume · {Math.round(volume * 100)}%</span>
          <input
            type="range"
            min={0}
            max={1}
            step={0.05}
            value={volume}
            onChange={(e) => onChange({ volume: Number(e.target.value) })}
            className="mt-3 w-full accent-[var(--wtq-accent)]"
          />
        </label>
      </div>
    </Section>
  );
}

function DevicesSection() {
  const [pair, setPair] = useState<{ code: string; expiresAt: number } | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [armed, setArmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Tick the pairing countdown once a second while a code is showing.
  useEffect(() => {
    if (!pair) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [pair]);
  const secondsLeft = pair ? Math.max(0, Math.round((pair.expiresAt - now) / 1000)) : 0;

  const makePairCode = async () => {
    setError(null);
    setNotice(null);
    setBusy(true);
    const res = await createPairCode();
    setBusy(false);
    if (!res.ok) return setError(res.error);
    setPair({ code: res.code, expiresAt: res.expiresAt });
    setNow(Date.now());
  };

  const signOutAll = async () => {
    if (!armed) return setArmed(true);
    setArmed(false);
    setError(null);
    setBusy(true);
    const res = await signOutAllDevices();
    setBusy(false);
    if (!res.ok) return setError(res.error);
    setPair(null);
    setNotice("Done. Every phone and TV is signed out (this browser stays in). Phones rejoin with the code on the TV; the TV needs a new pairing code.");
  };

  return (
    <Section
      title="Devices"
      description="Phones join by scanning the QR code on the TV during a game, so there's no password to read out. Pair the TV so it can only show the board."
    >
      <div className="rounded-lg border border-line bg-black/30 p-4">
        <p className="font-semibold text-white">Pair a TV</p>
        <p className="mt-1 text-sm text-slate-400">
          On the TV, open this site and type the code on the unlock screen. It can be used once, within 10 minutes. The
          TV can then show the board but can&apos;t reach the controls or Settings.
        </p>
        {pair && secondsLeft > 0 ? (
          <div className="mt-4 flex flex-wrap items-center gap-4">
            <p className="font-mono text-4xl font-bold tracking-[0.3em] text-[var(--wtq-accent)]">
              {pair.code.slice(0, 3)} {pair.code.slice(3)}
            </p>
            <p className="text-sm text-slate-400">
              Expires in {Math.floor(secondsLeft / 60)}:{String(secondsLeft % 60).padStart(2, "0")}
            </p>
            <button type="button" className={BUTTON} onClick={makePairCode} disabled={busy}>
              New code
            </button>
          </div>
        ) : (
          <button type="button" className={`${BUTTON} mt-4`} onClick={makePairCode} disabled={busy}>
            {pair ? "That code expired. Get a new one" : "Get a pairing code"}
          </button>
        )}
      </div>

      <div className="mt-4 rounded-lg border border-red-900/60 bg-red-950/20 p-4">
        <p className="font-semibold text-white">Sign out all devices</p>
        <p className="mt-1 text-sm text-slate-400">
          Signs out every phone, TV and host browser except this one. Use it if a phone was lost or a code was shared
          too widely. Other hosts just sign in with Google again.
        </p>
        <button
          type="button"
          onClick={signOutAll}
          onBlur={() => setArmed(false)}
          disabled={busy}
          className={`mt-4 rounded-lg border px-4 py-2 text-sm font-semibold transition disabled:opacity-50 ${
            armed ? "border-red-500 bg-red-600 text-white" : "border-red-700 text-red-300 hover:bg-red-900/40"
          }`}
        >
          {armed ? "Sure? Sign everyone out" : "Sign out all devices"}
        </button>
      </div>
      <p role="status" className="mt-3 text-sm">
        {error ? <span className="text-red-400">{error}</span> : notice ? <span className="text-green-300">{notice}</span> : null}
      </p>
    </Section>
  );
}

function AccountSection({ email, isAdmin }: { email: string; isAdmin: boolean }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const leave = async () => {
    setBusy(true);
    const res = await signOut();
    if (!res.ok) {
      setBusy(false);
      return setError(res.error);
    }
    window.location.replace("/unlock");
  };

  return (
    <Section title="Your account" description="Hosts sign in with Google. There's no host password.">
      <div className="flex flex-wrap items-center gap-3">
        <div className="min-w-0 flex-1">
          <p className="break-all font-semibold text-white">{email}</p>
          <p className="text-sm text-slate-400">{isAdmin ? "Super admin: can add and remove hosts" : "Host"}</p>
        </div>
        <button type="button" className={BUTTON} onClick={leave} disabled={busy}>
          {busy ? "Signing out…" : "Sign out"}
        </button>
      </div>
      {error && <p className="mt-3 text-sm text-red-400">{error}</p>}
    </Section>
  );
}

function HostsSection({ initial }: { initial: HostEntry[] }) {
  const [hosts, setHosts] = useState<HostEntry[]>(initial);
  const [email, setEmail] = useState("");
  const [armed, setArmed] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim() || busy) return;
    setError(null);
    setBusy(true);
    const res = await addHost(email.trim());
    setBusy(false);
    if (!res.ok) return setError(res.error);
    setHosts(res.hosts);
    setEmail("");
  };

  const remove = async (target: string) => {
    if (armed !== target) return setArmed(target);
    setArmed(null);
    setError(null);
    setBusy(true);
    const res = await removeHost(target);
    setBusy(false);
    if (!res.ok) return setError(res.error);
    setHosts(res.hosts);
  };

  return (
    <Section
      title="Hosts"
      description="Google accounts that can sign in as host. Hosts can run games and change settings; only super admins can change this list. Removing someone signs them out within seconds."
    >
      <form onSubmit={add} className="flex flex-col gap-2 sm:flex-row">
        <input
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="name@gmail.com"
          aria-label="Google account email"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          className={`${INPUT} min-w-0 sm:flex-1`}
        />
        <button type="submit" className={BUTTON} disabled={busy || !email.trim()}>
          Add host
        </button>
      </form>
      {hosts.length === 0 ? (
        <p className="mt-4 text-sm text-slate-400">No other hosts yet. Only super admins can sign in as host.</p>
      ) : (
        <ul className="mt-4 divide-y divide-line rounded-lg border border-line">
          {hosts.map((h) => (
            <li key={h.email} className="flex flex-wrap items-center gap-3 px-4 py-3">
              <div className="min-w-0 flex-1">
                <p className="break-all text-white">{h.email}</p>
                <p className="text-xs text-slate-500">
                  Added {new Date(h.addedAt).toLocaleDateString()} by {h.addedBy}
                </p>
              </div>
              <button
                type="button"
                onClick={() => remove(h.email)}
                onBlur={() => setArmed((a) => (a === h.email ? null : a))}
                disabled={busy}
                className={`rounded-lg border px-3 py-1.5 text-sm font-semibold transition disabled:opacity-50 ${
                  armed === h.email ? "border-red-500 bg-red-600 text-white" : "border-red-700 text-red-300 hover:bg-red-900/40"
                }`}
              >
                {armed === h.email ? "Sure? Remove" : "Remove"}
              </button>
            </li>
          ))}
        </ul>
      )}
      {error && <p className="mt-3 text-sm text-red-400">{error}</p>}
    </Section>
  );
}

function Section({ title, description, children }: { title: string; description: string; children: ReactNode }) {
  return (
    <section className={CARD}>
      <h2 className="font-display text-2xl uppercase tracking-wide text-white">{title}</h2>
      <p className="font-clue mb-5 mt-1 text-sm text-slate-400">{description}</p>
      {children}
    </section>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className={`${EYEBROW} mb-2 block`}>{label}</span>
      {children}
    </label>
  );
}

function ColorField({ label, hint, value, onChange }: { label: string; hint: string; value: string; onChange: (v: string) => void }) {
  return (
    <label className="flex min-w-0 items-center gap-3 rounded-lg border border-line bg-black/30 px-3 py-2">
      <input
        type="color"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        aria-label={label}
        className="h-8 w-10 shrink-0 rounded border-0 bg-transparent p-0"
      />
      <span className="min-w-0 flex-1">
        <span className="block text-sm text-slate-200">{label}</span>
        {hint && <span className="block truncate text-xs text-slate-500">{hint}</span>}
      </span>
      <code className="font-mono text-xs text-slate-500">{value}</code>
    </label>
  );
}

function Toggle({
  checked,
  onChange,
  label,
  description,
  className = "",
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: string;
  description?: string;
  className?: string;
}) {
  return (
    <label className={`flex items-start gap-3 ${className}`}>
      <input
        type="checkbox"
        role="switch"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="mt-1 h-4 w-4 shrink-0 accent-[var(--wtq-accent)]"
      />
      <span>
        <span className="block text-sm font-semibold text-white">{label}</span>
        {description && <span className="block text-sm text-slate-400">{description}</span>}
      </span>
    </label>
  );
}
