-- App-wide settings (host-editable at /settings, works in production).
-- Small settings live as JSON on the AppState singleton so they come back in
-- the same row every page already reads; the theme-music file lives in its own
-- table so ordinary reads never pull the audio bytes.

ALTER TABLE AppState ADD COLUMN settings TEXT NOT NULL DEFAULT '{}';

-- Host-uploaded media. Stored base64 (TEXT) because D1 returns BLOB columns as
-- arrays of numbers, which are slow to rebuild inside the Workers CPU budget.
-- D1 caps a row at 2MB, so the raw file is capped at 1.4MB (see src/lib/settings.ts).
CREATE TABLE Media (
  key       TEXT PRIMARY KEY CHECK (key IN ('themeMusic')),
  mime      TEXT NOT NULL,
  name      TEXT NOT NULL,
  size      INTEGER NOT NULL,
  data      TEXT NOT NULL,
  updatedAt INTEGER NOT NULL DEFAULT (CAST(unixepoch('subsec')*1000 AS INTEGER))
);
