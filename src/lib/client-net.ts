// Browser-side network helpers shared by the three polls and every action button.
import type { ActionResult } from "./types";

/** A poll the server answered with an error status. */
export class PollError extends Error {
  constructor(
    path: string,
    readonly status: number
  ) {
    super(`${path} failed: ${status}`);
  }
}

/** A request stuck on bad Wi-Fi must fail, or the screen would wait on it forever. */
const POLL_TIMEOUT_MS = 8000;

export async function fetchPoll<T>(path: string): Promise<T> {
  const res = await fetch(path, { signal: AbortSignal.timeout(POLL_TIMEOUT_MS) });
  if (!res.ok) throw new PollError(path, res.status);
  return res.json();
}

/**
 * Runs a server action, turning a rejected call (no connection, server
 * unreachable) into an ordinary `{ ok: false }`. Uncaught inside a transition it
 * would replace the whole page with the error screen and lose what was typed.
 */
export async function sendAction<T extends object>(action: () => Promise<ActionResult<T>>): Promise<ActionResult<T>> {
  try {
    return await action();
  } catch (err) {
    console.warn("action failed to send:", err);
    return { ok: false, error: "Couldn't send — check your connection and try again (reload if it keeps happening)" };
  }
}

export type Connection = "ok" | "lost" | "signed-out";

/** What a screen should say about its poll. One failed request is a blip, not an outage. */
export function connectionOf(query: {
  isError: boolean;
  failureCount: number;
  failureReason: unknown;
  error: unknown;
  fetchStatus: string;
}): Connection {
  const reason = query.failureReason ?? query.error;
  if (reason instanceof PollError && (reason.status === 401 || reason.status === 403)) return "signed-out";
  // "paused": the browser knows it is offline and is holding the request back.
  return query.isError || query.failureCount >= 2 || query.fetchStatus === "paused" ? "lost" : "ok";
}
