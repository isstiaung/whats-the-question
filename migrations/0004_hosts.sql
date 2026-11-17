-- Google accounts allowed to host (see src/lib/auth-store.ts). The super
-- admin(s) come from the ADMIN_EMAIL secret and are never stored here; only
-- they can add or remove rows (Settings → Hosts). Emails are lowercase.
CREATE TABLE Host (
  email   TEXT PRIMARY KEY,
  addedAt INTEGER NOT NULL,
  addedBy TEXT NOT NULL
);
