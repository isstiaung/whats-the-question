-- When the current question was opened to answers (ms epoch): the answer countdown
-- (rules.answerSeconds) runs from here. Set by selectClue / revealQuestion.
-- Additive: code deployed before this migration never reads the column.
ALTER TABLE GameRun ADD COLUMN questionOpenedAt INTEGER;
