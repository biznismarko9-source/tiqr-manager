-- 049: a pull's own notes (2.118.0).
--
-- marko: "chcel by som notes, keby som vedel pridat ... pridat notes naviac".
-- Events, orders, tickets and sales have had a `notes` column from the start;
-- pulls had only `more_info`, which the edit form describes as "the email the
-- tickets will arrive on" - so a note ended up typed after the address in
-- that one field ("...@icloud.com I PAID IT"). `notes` is the free text next
-- to it; `more_info` keeps its own meaning and every value it already holds.
--
-- Both directions get it: a given pull (`pulls`) and a received one
-- (`pulls_received`). Plain nullable TEXT, no default, no index - read with
-- the row, searched with the same LIKE as `more_info`.
--
-- Live sync needs nothing here: its triggers are rebuilt from the table's
-- columns at every start, and a computer still on an older version skips a
-- column it does not have (`live_sync::apply_doc`).
--
-- No BEGIN here: `db::apply_migrations` wraps every migration with its record
-- in one transaction (2.116.0).

ALTER TABLE pulls ADD COLUMN notes TEXT;
ALTER TABLE pulls_received ADD COLUMN notes TEXT;
