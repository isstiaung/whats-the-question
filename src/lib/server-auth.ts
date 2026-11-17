// Role checks for server actions and route handlers. Middleware already gates by
// path, but every server action is POSTed to the page it was called from, so a
// player cookie could otherwise smuggle a host action through /play.
import { cookies } from "next/headers";
import { AUTH_COOKIE, isAdminEmail, type Role, type Session } from "@/lib/auth";
import { resolveSession } from "@/lib/auth-store";
import { GameError, getDb } from "@/lib/db";

export async function currentSession(): Promise<Session | null> {
  const store = await cookies();
  return resolveSession(await getDb(), store.get(AUTH_COOKIE)?.value);
}

export async function currentRole(): Promise<Role | null> {
  return (await currentSession())?.role ?? null;
}

/** Host actions. Returns the host's verified email. */
export async function requireHost(): Promise<string> {
  const session = await currentSession();
  if (session?.role !== "host" || !session.email) throw new GameError("Hosts only — sign in with Google");
  return session.email;
}

/** Managing the host list: super admins (ADMIN_EMAIL) only. */
export async function requireAdmin(): Promise<string> {
  const email = await requireHost();
  if (!isAdminEmail(email)) throw new GameError("Only a super admin can do that");
  return email;
}

/** Player actions: players and the host (who may be playing). Not the TV. */
export async function requirePlayer(): Promise<void> {
  const role = await currentRole();
  if (role !== "player" && role !== "host") throw new GameError("Unlock the app first");
}
