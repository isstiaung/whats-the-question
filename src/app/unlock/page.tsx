import { LogoMark } from "@/components/LogoMark";
import { UnlockForm } from "./UnlockForm";
import { getAdminEmails, getGoogleConfig } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { sameOriginPath } from "@/lib/redirect";
import { getSettings } from "@/lib/settings-store";

export const dynamic = "force-dynamic";

/** Messages for redirects back here (?notice=…). */
function noticeText(notice: string | undefined, email: string | undefined): string | null {
  switch (notice) {
    case "bad-code":
      return "That join code didn't work. It changes every game, so type the one on the TV.";
    case "too-many":
      return "Too many wrong tries from this network. Wait a few minutes and try again.";
    case "not-a-host":
      return `${email ?? "That Google account"} isn't on the host list. Ask the admin to add you in Settings → Hosts.`;
    case "google-failed":
      return "Google sign-in didn't finish. Try again.";
    case "google-cancelled":
      return "Google sign-in was cancelled.";
    case "dev-sign-in":
      return "Dev mode: open the sign-in link just printed in the dev server's terminal.";
    case "google-not-configured":
      return "Google sign-in isn't set up yet: GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET are missing.";
    default:
      return null;
  }
}

export default async function UnlockPage({
  searchParams,
}: {
  searchParams: Promise<{ from?: string; notice?: string; email?: string }>;
}) {
  const { from, notice, email } = await searchParams;
  const target = sameOriginPath(from);
  const { appName } = await getSettings(await getDb());
  const googleReady = getGoogleConfig() !== null;
  const devSignIn = !googleReady && process.env.NODE_ENV === "development" && getAdminEmails().length > 0;
  const setupProblem = getAdminEmails().length === 0
    ? "ADMIN_EMAIL isn't set, so nobody can sign in as host."
    : !googleReady && !devSignIn
      ? "Host sign-in isn't set up: GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET are missing."
      : null;

  return (
    <div className="spotlight flex min-h-screen items-center justify-center p-6 text-white">
      <div className="show-card w-full max-w-sm px-8 py-10 text-center">
        <div className="mb-3 flex justify-center">
          <LogoMark size={64} />
        </div>
        <p className="font-mono text-[11px] uppercase tracking-[0.25em] text-slate-400">Stage door</p>
        <h1 className="font-display mt-2 text-3xl uppercase text-[var(--wtq-accent)]">{appName}</h1>
        <p className="font-clue mb-6 mt-2 text-sm italic text-slate-300">Playing? Type the code on the TV.</p>
        <UnlockForm initialError={noticeText(notice, email)} />

        <div className="mt-8 border-t border-line pt-6">
          <p className="mb-3 font-mono text-[11px] uppercase tracking-[0.25em] text-slate-400">Hosting?</p>
          {setupProblem ? (
            <p className="text-sm text-amber-300">{setupProblem}</p>
          ) : (
            <a
              href={`/auth/google?from=${encodeURIComponent(target)}`}
              className="flex w-full items-center justify-center gap-3 rounded-xl bg-white py-3 font-semibold text-slate-800 transition hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--wtq-accent)]"
            >
              <GoogleG />
              {devSignIn ? "Sign in as admin (dev mode)" : "Sign in with Google"}
            </a>
          )}
        </div>
      </div>
    </div>
  );
}

function GoogleG() {
  return (
    <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true">
      <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
      <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
      <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
      <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
    </svg>
  );
}
