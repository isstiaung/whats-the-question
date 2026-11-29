"use server";

import { revalidatePath } from "next/cache";
import { cookies, headers } from "next/headers";
import { AUTH_COOKIE, AUTH_MAX_AGE, PLAYER_COOKIE, issueToken } from "@/lib/auth";
import {
  addHost as insertHost,
  createPairCode as newPairCode,
  listHosts,
  removeHost as deleteHost,
  signOutEverything,
  type HostEntry,
} from "@/lib/auth-store";
import { getDb, GameError } from "@/lib/db";
import type { AppSettings } from "@/lib/settings";
import { saveSettings as persist } from "@/lib/settings-store";
import { requireAdmin, requireHost } from "@/lib/server-auth";
import type { ActionResult } from "@/lib/types";

export async function saveSettings(input: AppSettings): Promise<ActionResult<{ settings: AppSettings }>> {
  try {
    await requireHost();
    const settings = await persist(await getDb(), input);
    revalidatePath("/", "layout");
    return { ok: true, settings };
  } catch (err) {
    if (err instanceof GameError) return { ok: false, error: err.message };
    console.error("saveSettings failed:", err);
    return { ok: false, error: "Something went wrong — try again" };
  }
}

async function hostAction<T extends object>(
  fn: (db: D1Database, email: string) => Promise<T>,
  guard: () => Promise<string> = requireHost
): Promise<ActionResult<T>> {
  try {
    const email = await guard();
    return { ok: true, ...(await fn(await getDb(), email)) };
  } catch (err) {
    if (err instanceof GameError) return { ok: false, error: err.message };
    console.error("settings action failed:", err);
    return { ok: false, error: "Something went wrong — try again" };
  }
}

/** One-time code the TV types on the unlock screen to become a board-only screen. */
export async function createPairCode(): Promise<ActionResult<{ code: string; expiresAt: number }>> {
  return hostAction((db) => newPairCode(db));
}

/**
 * Replaces the session signing key: every phone, TV and host browser is signed
 * out (other server instances catch up within ~5s). This browser gets a fresh
 * host cookie so the host isn't locked out mid-click.
 */
export async function signOutAllDevices(): Promise<ActionResult> {
  return hostAction(async (db, email) => {
    const key = await signOutEverything(db);
    const h = await headers();
    // Server-action POSTs always carry Origin; x-forwarded-proto covers proxies.
    const https = (h.get("origin") ?? "").startsWith("https:") || (h.get("x-forwarded-proto") ?? "").includes("https");
    (await cookies()).set(AUTH_COOKIE, await issueToken(key, "host", email), {
      httpOnly: true,
      sameSite: "lax",
      secure: https,
      path: "/",
      maxAge: AUTH_MAX_AGE,
    });
    return {};
  });
}

/** Signs this browser out. */
export async function signOut(): Promise<ActionResult> {
  try {
    const jar = await cookies();
    jar.delete(AUTH_COOKIE);
    jar.delete(PLAYER_COOKIE);
    return { ok: true };
  } catch (err) {
    console.error("signOut failed:", err);
    return { ok: false, error: "Couldn't sign out" };
  }
}

/** Adds a Google account to the host list (super admins only). */
export async function addHost(email: string): Promise<ActionResult<{ hosts: HostEntry[] }>> {
  return hostAction(async (db, admin) => {
    await insertHost(db, typeof email === "string" ? email : "", admin);
    return { hosts: await listHosts(db) };
  }, requireAdmin);
}

/** Removes a host; their devices are signed out within seconds (super admins only). */
export async function removeHost(email: string): Promise<ActionResult<{ hosts: HostEntry[] }>> {
  return hostAction(async (db) => {
    await deleteHost(db, typeof email === "string" ? email : "");
    return { hosts: await listHosts(db) };
  }, requireAdmin);
}
