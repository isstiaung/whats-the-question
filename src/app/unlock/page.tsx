import { LogoMark } from "@/components/LogoMark";
import { UnlockForm } from "./UnlockForm";
import { getDb } from "@/lib/db";
import { getSettings } from "@/lib/settings-store";

export const dynamic = "force-dynamic";

/**
 * Only same-origin post-unlock redirects. A prefix check isn't enough: browsers
 * treat `\` as `/` and strip tabs/newlines, so `/\evil.com` or `/<TAB>/evil.com`
 * become `//evil.com`. Resolve the way the browser will and compare origins.
 */
function sameOriginPath(from: string | undefined): string {
  if (!from) return "/";
  const base = "http://same.origin";
  try {
    const url = new URL(from, base);
    return url.origin === base ? url.pathname + url.search + url.hash : "/";
  } catch {
    return "/";
  }
}

/** Messages for /join redirects (?notice=…). */
const NOTICES: Record<string, string> = {
  "bad-code": "That join code didn't work. It changes every game, so type the one on the TV.",
  "too-many": "Too many wrong tries from this network. Wait a few minutes and try again.",
};

export default async function UnlockPage({ searchParams }: { searchParams: Promise<{ from?: string; notice?: string }> }) {
  const { from, notice } = await searchParams;
  const target = sameOriginPath(from);
  const { appName } = await getSettings(await getDb());
  return (
    <div className="spotlight flex min-h-screen items-center justify-center p-6 text-white">
      <div className="show-card w-full max-w-sm px-8 py-10 text-center">
        <div className="mb-3 flex justify-center">
          <LogoMark size={64} />
        </div>
        <p className="font-mono text-[11px] uppercase tracking-[0.25em] text-slate-400">Stage door</p>
        <h1 className="font-display mt-2 text-3xl uppercase text-[var(--wtq-accent)]">{appName}</h1>
        <p className="font-clue mb-6 mt-2 text-sm italic text-slate-300">Password, or the code on the TV.</p>
        <UnlockForm target={target} initialError={(notice && NOTICES[notice]) || null} />
      </div>
    </div>
  );
}
