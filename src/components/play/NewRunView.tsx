"use client";

import { EYEBROW, PRIMARY_BTN, STAGE } from "./ui";

type NewRunViewProps = {
  /** Clears the stored player so the login screen can join the new run. */
  onJoinNew: () => void;
};

/** Shown when a different, joinable run has become the followed run. */
export function NewRunView({ onJoinNew }: NewRunViewProps) {
  return (
    <div className={`min-h-screen ${STAGE} flex flex-col items-center justify-center p-6`}>
      <div className="show-card w-full max-w-sm px-6 py-8 text-center">
        <p className={`${EYEBROW} mb-3`}>Up next</p>
        <h1 className="font-display uppercase text-3xl leading-tight text-[var(--wtq-accent)]">
          A new game is starting!
        </h1>
        <p className="text-slate-300 mt-3 mb-8">
          The host has started a new game. Join it to keep playing.
        </p>
        <button type="button" onClick={onJoinNew} className={`w-full ${PRIMARY_BTN}`}>
          Join the new game
        </button>
      </div>
    </div>
  );
}
