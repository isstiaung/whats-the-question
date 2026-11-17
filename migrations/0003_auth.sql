-- Auth state (see src/lib/auth.ts / src/lib/auth-store.ts).
-- Singleton row, deliberately separate from AppState so no game/settings query
-- can ever select the signing key by accident.
CREATE TABLE AuthState (
  id            INTEGER PRIMARY KEY CHECK (id = 1),
  -- Random HMAC key for session cookies; generated on first use. Replacing it
  -- signs out every device ("Sign out all devices").
  signingKey    TEXT,
  -- Code phones use to join (TV shows it as a QR). Rotated on every new game.
  joinCode      TEXT,
  -- One-time TV pairing code + expiry (ms epoch).
  pairCode      TEXT,
  pairExpiresAt INTEGER
);
INSERT INTO AuthState (id) VALUES (1);

-- Failed unlock/join attempts per client IP, fixed window.
CREATE TABLE LoginAttempt (
  ip          TEXT PRIMARY KEY,
  windowStart INTEGER NOT NULL,
  failures    INTEGER NOT NULL
);

-- Host-controlled full-screen join QR on the TV (cleared when the next clue is picked).
ALTER TABLE AppState ADD COLUMN joinOverlay INTEGER NOT NULL DEFAULT 0;
