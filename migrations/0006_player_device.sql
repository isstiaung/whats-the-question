-- One device per player. Joining — or rejoining by name — gives the player a
-- fresh deviceNonce, carried inside that phone's signed wtq_player cookie. A phone
-- whose nonce is no longer the player's (the old phone after a swap, or the real
-- player after someone else typed their name) is told it's playing elsewhere and
-- shown the name screen, so a takeover is visible and can be taken back.
-- Additive: code deployed before this migration never reads the column.
ALTER TABLE Player ADD COLUMN deviceNonce TEXT;
