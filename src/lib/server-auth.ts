// Role checks for server actions. Middleware already gates by path, but every
// server action is POSTed to the page it was called from, so a player cookie
// could otherwise smuggle a host action through /play. Actions re-check here.
import { cookies } from "next/headers";
import { AUTH_COOKIE, resolveRole, type Role } from "@/lib/auth";
import { GameError } from "@/lib/db";

export async function currentRole(): Promise<Role | null> {
  const store = await cookies();
  return resolveRole(store.get(AUTH_COOKIE)?.value);
}

export async function requireHost(): Promise<void> {
  if ((await currentRole()) !== "host") throw new GameError("Host password required");
}

export async function requireAuth(): Promise<void> {
  if ((await currentRole()) === null) throw new GameError("Unlock the app first");
}
