-- Host verdicts become three-way: CORRECT (+stake), INCORRECT (−stake) or
-- NO_SCORE (0 — the host's "skip" for an answer that shouldn't count either way).
-- Replaces Submission.isCorrect, which is kept only so code deployed before this
-- migration keeps working; nothing reads or writes it any more.
ALTER TABLE Submission ADD COLUMN verdict TEXT CHECK (verdict IN ('CORRECT', 'INCORRECT', 'NO_SCORE'));
UPDATE Submission
SET verdict = CASE isCorrect WHEN 1 THEN 'CORRECT' WHEN 0 THEN 'INCORRECT' END
WHERE isCorrect IS NOT NULL;
