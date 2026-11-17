import Link from "next/link";
import type { Metadata } from "next";
import { isAdminEmail } from "@/lib/auth";
import { listHosts } from "@/lib/auth-store";
import { getDb } from "@/lib/db";
import { requireHost } from "@/lib/server-auth";
import { getSettings } from "@/lib/settings-store";
import { SettingsForm } from "./SettingsForm";

export const metadata: Metadata = { title: "Settings" };

export default async function SettingsPage() {
  const db = await getDb();
  const email = await requireHost();
  const isAdmin = isAdminEmail(email);
  const [settings, hosts] = await Promise.all([getSettings(db), isAdmin ? listHosts(db) : Promise.resolve([])]);
  return (
    <div className="spotlight min-h-screen text-white">
      <main className="mx-auto w-full max-w-3xl px-4 py-10 sm:px-6">
        <Link href="/" className="font-mono text-[11px] uppercase tracking-[0.25em] text-slate-400 hover:text-[var(--wtq-accent)]">
          ← {settings.appName}
        </Link>
        <h1 className="font-display mt-3 text-5xl uppercase text-[var(--wtq-accent)]">Settings</h1>
        <p className="font-clue mt-2 text-slate-300">
          Make the show your own. Screens that are already open pick up changes the next time they load.
        </p>
        <SettingsForm initial={settings} account={{ email, isAdmin, hosts }} />
      </main>
    </div>
  );
}
