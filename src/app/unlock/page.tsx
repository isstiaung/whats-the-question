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

export default async function UnlockPage({ searchParams }: { searchParams: Promise<{ from?: string }> }) {
  const { from } = await searchParams;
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
        <p className="font-clue mb-6 mt-2 text-sm italic text-slate-300">Password, please.</p>
        <UnlockForm target={target} />
      </div>
    </div>
  );
}
