-- One optional picture per clue (added in the Studio, published with the quiz).
-- Its own table so ordinary clue reads never pull the bytes; base64 TEXT like Media.
-- Rewriting a quiz replaces its clues, which takes their pictures along.
CREATE TABLE ClueImage (
  clueId    TEXT PRIMARY KEY REFERENCES Clue(id) ON DELETE CASCADE,
  mime      TEXT NOT NULL,
  size      INTEGER NOT NULL,
  data      TEXT NOT NULL,
  updatedAt INTEGER NOT NULL
);
