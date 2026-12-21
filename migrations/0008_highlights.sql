-- Podium highlights (JSON, see src/lib/recap.ts), written once when a game ends so
-- the TV's poll never has to add up a whole game. NULL for games that ended earlier.
ALTER TABLE GameRun ADD COLUMN highlights TEXT;
