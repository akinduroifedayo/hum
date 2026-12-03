-- This install's identity for pull cursors (#142). Every cursor the server
-- gives out starts with this id, and a cursor carrying another id (from
-- another server, or from before a restore onto a new install) is refused,
-- so the phone downloads its sites again. It is not record data: a restore
-- or a copy of the whole database must never carry it over (give a copy a
-- new one with UPDATE sync_epoch SET id = gen_random_uuid()).
CREATE TABLE sync_epoch (
  only_row boolean PRIMARY KEY DEFAULT true CHECK (only_row),
  id uuid NOT NULL DEFAULT gen_random_uuid()
);
INSERT INTO sync_epoch DEFAULT VALUES;
