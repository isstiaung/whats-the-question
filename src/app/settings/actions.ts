"use server";

import { revalidatePath } from "next/cache";
import { cookies, headers } from "next/headers";
import { AUTH_COOKIE, AUTH_MAX_AGE, issueToken } from "@/lib/auth";
import { createPairCode as newPairCode, rotateSigningKey } from "@/lib/auth-store";
import { getDb, GameError } from "@/lib/db";
import type { AppSettings } from "@/lib/settings";
import { saveSettings as persist } from "@/lib/settings-store";
import { requireHost } from "@/lib/server-auth";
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
    return { ok: false, error: err instanceof Error ? err.message : "Unexpected error" };
  }
}

async function hostAction<T extends object>(fn: (db: D1Database) => Promise<T>): Promise<ActionResult<T>> {
  try {
    await requireHost();
    return { ok: true, ...(await fn(await getDb())) };
  } catch (err) {
    if (err instanceof GameError) return { ok: false, error: err.message };
    console.error("settings action failed:", err);
    return { ok: false, error: err instanceof Error ? err.message : "Unexpected error" };
  }
}

/** One-time code the TV types on the unlock screen to become a board-only screen. */
export async function createPairCode(): Promise<ActionResult<{ code: string; expiresAt: number }>> {
  return hostAction((db) => newPairCode(db));
}

/**
 * Replaces the session signing key: every phone, TV and host browser is signed
 * out (other server instances catch up within ~30s). This browser gets a fresh
 * host cookie so the host isn't locked out mid-click.
 */
export async function signOutAllDevices(): Promise<ActionResult> {
  return hostAction(async (db) => {
    const key = await rotateSigningKey(db);
    const h = await headers();
    // Server-action POSTs always carry Origin; x-forwarded-proto covers proxies.
    const https = (h.get("origin") ?? "").startsWith("https:") || (h.get("x-forwarded-proto") ?? "").includes("https");
    (await cookies()).set(AUTH_COOKIE, await issueToken(key, "host"), {
      httpOnly: true,
      sameSite: "lax",
      secure: https,
      path: "/",
      maxAge: AUTH_MAX_AGE,
    });
    return {};
  });
}
