"use client";

import { useEffect, useState } from "react";

/**
 * Seconds left to answer. The server sends the time left with each poll (not an end
 * time: a TV's or phone's clock can be minutes off), and this counts down in between.
 * It only informs: answers stay open until the host locks them.
 */
export function Countdown({ timeLeftMs, receivedAt, className = "" }: { timeLeftMs: number; receivedAt: number; className?: string }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(timer);
  }, []);
  const left = Math.ceil(Math.max(0, timeLeftMs - Math.max(0, now - receivedAt)) / 1000);
  return (
    <span role="timer" className={`tabular-nums ${left <= 10 ? "text-red-400" : "text-[var(--wtq-accent)]"} ${className}`}>
      {left > 0 ? `${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}` : "Time's up"}
    </span>
  );
}
