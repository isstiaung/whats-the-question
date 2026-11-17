-- Jeopardy multi-quiz schema for Cloudflare D1.
-- Content tables (Quiz/Category/Clue) use deterministic TEXT ids so a quiz can be
-- re-published (local -> remote) idempotently. Runtime tables (GameRun/Player/...)
-- use INTEGER autoincrement ids and reference clues by soft TEXT ids (no FK) so
-- historical runs survive content re-publishes.

CREATE TABLE Quiz (
  id         TEXT PRIMARY KEY,
  title      TEXT NOT NULL,
  description TEXT,
  status     TEXT NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT','GENERATING','PUBLISHED','ARCHIVED')),
  theme      TEXT NOT NULL DEFAULT '{}',
  rules      TEXT NOT NULL DEFAULT '{}',
  genPrompt  TEXT,
  createdAt  INTEGER NOT NULL DEFAULT (CAST(unixepoch('subsec')*1000 AS INTEGER)),
  updatedAt  INTEGER NOT NULL DEFAULT (CAST(unixepoch('subsec')*1000 AS INTEGER))
);

CREATE TABLE Category (
  id          TEXT PRIMARY KEY,
  quizId      TEXT NOT NULL REFERENCES Quiz(id) ON DELETE CASCADE,
  name        TEXT NOT NULL,
  description TEXT,
  round       TEXT NOT NULL CHECK (round IN ('JEOPARDY','DOUBLE_JEOPARDY','FINAL_JEOPARDY')),
  ord         INTEGER NOT NULL
);
CREATE INDEX idx_category_quiz ON Category(quizId);

CREATE TABLE Clue (
  id            TEXT PRIMARY KEY,
  categoryId    TEXT NOT NULL REFERENCES Category(id) ON DELETE CASCADE,
  question      TEXT NOT NULL,
  answer        TEXT NOT NULL,
  value         INTEGER,
  isDailyDouble INTEGER NOT NULL DEFAULT 0,
  ord           INTEGER NOT NULL
);
CREATE INDEX idx_clue_category ON Clue(categoryId);

CREATE TABLE GameRun (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  quizId      TEXT NOT NULL REFERENCES Quiz(id),
  label       TEXT,
  status      TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','COMPLETED')),
  activeRound TEXT NOT NULL DEFAULT 'JEOPARDY' CHECK (activeRound IN ('JEOPARDY','DOUBLE_JEOPARDY','FINAL_JEOPARDY','GAME_OVER')),
  activeClueId TEXT,
  phase       TEXT NOT NULL DEFAULT 'BOARD' CHECK (phase IN ('BOARD','WAGERING','QUESTION','JUDGING','RESULT')),
  createdAt   INTEGER NOT NULL DEFAULT (CAST(unixepoch('subsec')*1000 AS INTEGER)),
  endedAt     INTEGER
);
CREATE INDEX idx_gamerun_quiz ON GameRun(quizId);

-- Singleton pointer to the run all clients follow.
CREATE TABLE AppState (
  id          INTEGER PRIMARY KEY CHECK (id = 1),
  activeRunId INTEGER
);
INSERT INTO AppState (id, activeRunId) VALUES (1, NULL);

CREATE TABLE Player (
  id        INTEGER PRIMARY KEY AUTOINCREMENT,
  runId     INTEGER NOT NULL REFERENCES GameRun(id) ON DELETE CASCADE,
  name      TEXT NOT NULL,
  score     INTEGER NOT NULL DEFAULT 0,
  createdAt INTEGER NOT NULL DEFAULT (CAST(unixepoch('subsec')*1000 AS INTEGER)),
  UNIQUE (runId, name)
);
CREATE INDEX idx_player_run ON Player(runId);

CREATE TABLE PlayedClue (
  runId    INTEGER NOT NULL REFERENCES GameRun(id) ON DELETE CASCADE,
  clueId   TEXT NOT NULL,
  playedAt INTEGER NOT NULL DEFAULT (CAST(unixepoch('subsec')*1000 AS INTEGER)),
  PRIMARY KEY (runId, clueId)
);

CREATE TABLE Submission (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  runId       INTEGER NOT NULL REFERENCES GameRun(id) ON DELETE CASCADE,
  clueId      TEXT NOT NULL,
  playerId    INTEGER NOT NULL REFERENCES Player(id) ON DELETE CASCADE,
  status      TEXT NOT NULL DEFAULT 'ANSWERED' CHECK (status IN ('ANSWERED','SKIPPED','NO_ANSWER')),
  answerText  TEXT,
  isCorrect   INTEGER,
  scoreDelta  INTEGER,
  submittedAt INTEGER NOT NULL DEFAULT (CAST(unixepoch('subsec')*1000 AS INTEGER)),
  UNIQUE (runId, clueId, playerId)
);
CREATE INDEX idx_submission_run_clue ON Submission(runId, clueId);

CREATE TABLE Wager (
  id       INTEGER PRIMARY KEY AUTOINCREMENT,
  runId    INTEGER NOT NULL REFERENCES GameRun(id) ON DELETE CASCADE,
  clueId   TEXT NOT NULL,
  playerId INTEGER NOT NULL REFERENCES Player(id) ON DELETE CASCADE,
  amount   INTEGER NOT NULL,
  UNIQUE (runId, clueId, playerId)
);
CREATE INDEX idx_wager_run_clue ON Wager(runId, clueId);

CREATE TABLE GenerationJob (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  quizId     TEXT NOT NULL REFERENCES Quiz(id) ON DELETE CASCADE,
  scope      TEXT NOT NULL CHECK (scope IN ('FULL','CLUE')),
  clueId     TEXT,
  prompt     TEXT,
  status     TEXT NOT NULL DEFAULT 'RUNNING' CHECK (status IN ('RUNNING','DONE','ERROR')),
  error      TEXT,
  rawOutput  TEXT,
  createdAt  INTEGER NOT NULL DEFAULT (CAST(unixepoch('subsec')*1000 AS INTEGER)),
  finishedAt INTEGER
);
CREATE INDEX idx_genjob_quiz ON GenerationJob(quizId);
