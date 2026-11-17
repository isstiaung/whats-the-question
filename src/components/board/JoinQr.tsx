"use client";

import { useMemo, useSyncExternalStore } from "react";
import { encode } from "uqr";

const noopSubscribe = () => () => {};

/** The site origin as the TV sees it (works on a LAN IP in dev). Empty during SSR. */
function useOrigin(): string {
  return useSyncExternalStore(noopSubscribe, () => window.location.origin, () => "");
}

/** Black-on-white QR (max contrast for phone cameras), drawn as one SVG path. */
function QrSvg({ text, size }: { text: string; size: number }) {
  const { data } = useMemo(() => encode(text, { ecc: "M", border: 2 }), [text]);
  const path = useMemo(() => {
    let d = "";
    data.forEach((row, y) => row.forEach((on, x) => on && (d += `M${x} ${y}h1v1h-1z`)));
    return d;
  }, [data]);
  const n = data.length;
  return (
    <svg width={size} height={size} viewBox={`0 0 ${n} ${n}`} shapeRendering="crispEdges" role="img" aria-label="QR code to join the game">
      <rect width={n} height={n} fill="#fff" />
      <path d={path} fill="#000" />
    </svg>
  );
}

/** Scan-to-join: QR to /join?code=… plus the code for anyone typing it in. */
export function JoinQr({ code, size, compact = false }: { code: string; size: number; compact?: boolean }) {
  const origin = useOrigin();
  if (!origin) return null;
  const url = `${origin}/join?code=${code}`;
  const spaced = `${code.slice(0, 3)} ${code.slice(3)}`;
  if (compact) {
    return (
      <div className="flex items-center gap-3">
        <div className="rounded-md bg-white p-1">
          <QrSvg text={url} size={size} />
        </div>
        <div className="leading-tight">
          <p className="font-mono text-[10px] uppercase tracking-[0.25em] text-slate-400">Join</p>
          <p className="font-mono text-lg font-bold tracking-widest text-white">{spaced}</p>
        </div>
      </div>
    );
  }
  return (
    <div className="flex flex-col items-center text-center">
      <div className="rounded-2xl bg-white p-3 shadow-[0_0_60px_color-mix(in_srgb,var(--wtq-accent)_25%,transparent)]">
        <QrSvg text={url} size={size} />
      </div>
      <p className="mt-6 text-2xl text-slate-300">Scan with your phone to play</p>
      <p className="mt-2 text-lg text-slate-400">
        or open <span className="font-semibold text-white">{origin.replace(/^https?:\/\//, "")}</span> and enter
      </p>
      <p className="font-mono mt-2 text-5xl font-bold tracking-[0.3em] text-[var(--wtq-accent)]">{spaced}</p>
    </div>
  );
}
