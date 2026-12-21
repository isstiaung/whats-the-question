import type { Connection } from "@/lib/client-net";

type ConnectionBadgeProps = {
  connection: Connection;
  /** A strip above the page instead of a floating pill: phone headers have no room to spare. */
  strip?: boolean;
};

/** Tells a screen it is showing old data. Polling keeps retrying, so it clears itself. */
export function ConnectionBadge({ connection, strip = false }: ConnectionBadgeProps) {
  if (connection === "ok") return null;
  return (
    <p
      role="status"
      className={`z-50 bg-amber-400 px-4 py-1.5 text-center text-sm font-bold text-black ${
        strip ? "sticky top-0" : "fixed left-1/2 top-3 -translate-x-1/2 whitespace-nowrap rounded-full shadow-lg"
      }`}
    >
      {connection === "signed-out" ? "Signed out. Reload to sign in" : "Reconnecting…"}
    </p>
  );
}
