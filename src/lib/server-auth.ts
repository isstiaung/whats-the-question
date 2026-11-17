// Role checks for server actions and route handlers. Middleware already gates by
// path, but every server action is POSTed to the page it was called from, so a
// player cookie could otherwise smuggle a host action through /play.
import { cookies } from "next/headers";
import { AUTH_COOKIE, type Role } from "@/lib/auth";
import { resolveRole } from "@/lib/auth-store";
import { GameError, getDb } from "@/lib/db";

export async function currentRole(): Promise<Role | null> {
  const store = await cookies();
  return resolveRole(await getDb(), store.get(AUTH_COOKIE)?.value);
}

export async function requireHost(): Promise<void> {
  if ((await currentRole()) !== "host") throw new GameError("Host password required");
}

/** Player actions: players and the host (who may be playing). Not the TV. */
export async function requirePlayer(): Promise<void> {
  const role = await currentRole();
  if (role !== "player" && role !== "host") throw new GameError("Unlock the app first");
}
