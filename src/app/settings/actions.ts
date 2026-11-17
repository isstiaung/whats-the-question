"use server";

import { revalidatePath } from "next/cache";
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
