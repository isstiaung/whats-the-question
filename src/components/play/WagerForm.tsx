"use client";

import { useSettings } from "@/providers/SettingsProvider";
import { useState, useTransition } from "react";
import { submitWager } from "@/app/play/actions";
import { sendAction } from "@/lib/client-net";
import { ErrorBanner, EYEBROW, FIELD, formatMoney, PhoneHeader, PRIMARY_BTN, STAGE } from "./ui";

type WagerFormProps = {
  runId: number;
  playerId: number;
  clueId: string;
  categoryName: string;
  /** Server-computed wager ceiling — never computed on the client. */
  maxWager: number | null;
  currentScore: number;
  /** Saved wager, if any. Wagers can be updated until the question is revealed. */
  currentWager: number | null;
  isFinal: boolean;
  isWagerClue: boolean;
  /** Called after a successful save so the page can refetch server state. */
  onSaved: () => void;
};

export function WagerForm({
  runId,
  playerId,
  clueId,
  categoryName,
  maxWager,
  currentScore,
  currentWager,
  isFinal,
  isWagerClue,
  onSaved,
}: WagerFormProps) {
  const { terms } = useSettings();
  const [wagerAmount, setWagerAmount] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const amount = Number.parseInt(wagerAmount, 10);
    if (Number.isNaN(amount) || amount < 0) {
      setError("Please enter a valid wager amount");
      return;
    }
    if (maxWager !== null && amount > maxWager) {
      setError(`Maximum wager is ${formatMoney(maxWager)}`);
      return;
    }

    startTransition(async () => {
      const result = await sendAction(() => submitWager(runId, playerId, clueId, amount));
      if (result.ok) {
        onSaved();
      } else {
        setError(result.error);
      }
    });
  };

  // Quick wager chips: 0, half, and max (labelled All in for the final round).
  const quickWagers: { label: string; value: number }[] = [{ label: "Zero", value: 0 }];
  if (maxWager !== null && maxWager > 0) {
    const half = Math.floor(maxWager / 2);
    if (half > 0) {
      quickWagers.push({ label: "Half", value: half });
    }
    quickWagers.push({ label: isFinal ? "All in" : "Max", value: maxWager });
  }

  return (
    <div className={`min-h-screen ${STAGE} flex flex-col`}>
      <PhoneHeader left={categoryName} score={currentScore} scoreLabel="Score" />

      <main className="flex-1 flex flex-col items-center justify-center p-6">
        <div className="show-card w-full max-w-sm px-6 py-8">
          <div className="text-center mb-6">
            {isFinal ? (
              <h1 className="font-display uppercase text-3xl leading-tight text-[var(--wtq-accent)]">
                {terms.finalRound}
              </h1>
            ) : (
              isWagerClue && (
                <div className="stamp-in -rotate-6 inline-block bg-[var(--wtq-accent)] text-black font-display uppercase text-2xl px-4 py-1.5 shadow-[0_8px_24px_rgba(0,0,0,0.45)]">
                  {terms.wagerClue}
                </div>
              )
            )}
            <p className="font-clue text-lg text-slate-200 mt-4">Wagers on the table</p>
            <p className="text-slate-400 text-sm mt-2">
              {isFinal
                ? "Lock in your wager — the question is revealed once everyone has wagered."
                : "Name your stake before the question is revealed."}
            </p>
          </div>

          {currentWager !== null && (
            <div className="bg-[var(--wtq-accent)]/10 border border-[var(--wtq-accent)]/40 rounded-xl p-3 mb-5 text-center">
              <p className="text-slate-200">
                Wager placed:{" "}
                <span className="font-display text-lg text-[var(--wtq-accent)] align-middle">
                  {formatMoney(currentWager)}
                </span>
              </p>
              <p className="text-slate-400 text-xs mt-1">
                You can update it until the question is revealed.
              </p>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-5">
            <div>
              <label htmlFor="wager" className={`${EYEBROW} block mb-2`}>
                {currentWager !== null ? "Update your wager" : "Your wager"}
              </label>
              <div className="relative">
                <span className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400 text-2xl">
                  $
                </span>
                <input
                  id="wager"
                  type="number"
                  inputMode="numeric"
                  min={0}
                  max={maxWager ?? undefined}
                  value={wagerAmount}
                  onChange={(e) => setWagerAmount(e.target.value)}
                  placeholder="0"
                  disabled={isPending}
                  autoFocus
                  className={`w-full pl-10 pr-4 py-4 text-2xl ${FIELD}`}
                />
              </div>
              {maxWager !== null && (
                <p className="text-slate-400 text-sm mt-2">
                  Maximum wager: {formatMoney(maxWager)}
                </p>
              )}
            </div>

            {/* Quick wager poker chips */}
            <div className="flex gap-4 justify-center">
              {quickWagers.map((quick) => (
                <button
                  key={quick.label}
                  type="button"
                  disabled={isPending}
                  onClick={() => setWagerAmount(quick.value.toString())}
                  className="group flex flex-col items-center gap-1.5 disabled:opacity-50 focus:outline-none"
                >
                  <span className="relative flex items-center justify-center w-16 h-16 rounded-full border-2 border-[var(--wtq-accent)] bg-black/40 transition group-hover:brightness-125 group-active:translate-y-0.5 group-focus-visible:ring-2 group-focus-visible:ring-white/80">
                    <span
                      aria-hidden
                      className="absolute inset-1 rounded-full border border-dashed border-[var(--wtq-accent)]/50"
                    />
                    <span className="font-display text-sm text-white">
                      {formatMoney(quick.value)}
                    </span>
                  </span>
                  <span className={EYEBROW}>{quick.label}</span>
                </button>
              ))}
            </div>

            {error && <ErrorBanner message={error} onDismiss={() => setError(null)} />}

            <button
              type="submit"
              disabled={isPending || wagerAmount.trim() === ""}
              className={`w-full ${PRIMARY_BTN}`}
            >
              {isPending ? "Saving…" : currentWager !== null ? "Update wager" : "Place wager"}
            </button>
          </form>
        </div>
      </main>
    </div>
  );
}
