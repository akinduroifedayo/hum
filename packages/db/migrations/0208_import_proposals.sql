-- What Hum's AI proposed for an import's files, and what the import did with
-- each proposal (#1486; Import rules 23 and 24). Web only, so no table here is
-- in SYNC_REGISTRY.

-- One answered request. It holds only what was asked and proposed: ids by
-- position, Hum's own words for a heading that was sent, kinds, fields and the
-- AI's reason for each proposal. It never holds a cell, another heading, or a
-- file or sheet name. A reason can't either: the AI is sent none of them. No
-- other table, audit entry or log has it.
CREATE TABLE import_proposal_set (
  -- The request's id, made on the client.
  id uuid PRIMARY KEY,
  site_id uuid NOT NULL REFERENCES site (id),
  -- One for each file, in order: its checksum, the system it looks like it
  -- came from and why, and every sheet that was sent.
  files jsonb NOT NULL CHECK (jsonb_typeof(files) = 'array'),
  -- A checksum of the files and the choices sent with them, so the same id
  -- can't ask about something else.
  request_digest text NOT NULL CHECK (request_digest ~ '^[0-9a-f]{64}$'),
  -- The destination that answered, as it was named then.
  profile_id text NOT NULL,
  profile_label text NOT NULL,
  -- A checksum of the exact bytes that destination was sent.
  sent_digest text NOT NULL CHECK (sent_digest ~ '^[0-9a-f]{64}$'),
  sync_seq bigint NOT NULL DEFAULT nextval('hum_sync_seq'),
  sync_txid xid8 NOT NULL DEFAULT pg_current_xact_id(),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  created_by text NOT NULL DEFAULT hum_current_actor(),
  UNIQUE (id, site_id)
);
CREATE TRIGGER hum_add_only_stamp BEFORE INSERT ON import_proposal_set
  FOR EACH ROW EXECUTE FUNCTION hum_add_only_stamp();
CREATE TRIGGER hum_add_only_no_change
  BEFORE UPDATE OR DELETE ON import_proposal_set
  FOR EACH ROW EXECUTE FUNCTION hum_add_only_no_change();
CREATE TRIGGER hum_add_only_no_truncate
  BEFORE TRUNCATE ON import_proposal_set
  FOR EACH STATEMENT EXECUTE FUNCTION hum_add_only_no_change();

-- What one import did with one proposal of a set. Written with the batch.
CREATE TABLE import_proposal_decision (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  site_id uuid NOT NULL,
  set_id uuid NOT NULL,
  batch_id uuid NOT NULL,
  -- The sheet or column by its place in the files, as `f1s2` and `f1s2c3`.
  target text NOT NULL CHECK (target ~ '^f[1-9][0-9]*s[1-9][0-9]*(c[1-9][0-9]*)?$'),
  about text NOT NULL CHECK (about IN ('kinds', 'split', 'field')),
  -- Hum's own words for the column's heading.
  heading text,
  -- Kinds, `kind.field` words, or a split as `{column, choices}`.
  proposed jsonb NOT NULL,
  used jsonb,
  decision text NOT NULL CHECK (decision IN ('accepted', 'edited', 'rejected')),
  -- How many rows of the sheet it applies to, after any split.
  row_count integer NOT NULL CHECK (row_count >= 0),
  sync_seq bigint NOT NULL DEFAULT nextval('hum_sync_seq'),
  sync_txid xid8 NOT NULL DEFAULT pg_current_xact_id(),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  created_by text NOT NULL DEFAULT hum_current_actor(),
  FOREIGN KEY (set_id, site_id) REFERENCES import_proposal_set (id, site_id),
  FOREIGN KEY (batch_id, site_id) REFERENCES import_batch (id, site_id),
  UNIQUE (batch_id, target, about),
  CHECK ((heading IS NOT NULL) = (about = 'field')),
  CHECK ((used IS NULL) = (decision = 'rejected')),
  CHECK (decision <> 'accepted' OR used = proposed)
);
CREATE INDEX import_proposal_decision_set_idx ON import_proposal_decision (set_id);
CREATE TRIGGER hum_add_only_stamp BEFORE INSERT ON import_proposal_decision
  FOR EACH ROW EXECUTE FUNCTION hum_add_only_stamp();
CREATE TRIGGER hum_add_only_no_change
  BEFORE UPDATE OR DELETE ON import_proposal_decision
  FOR EACH ROW EXECUTE FUNCTION hum_add_only_no_change();
CREATE TRIGGER hum_add_only_no_truncate
  BEFORE TRUNCATE ON import_proposal_decision
  FOR EACH STATEMENT EXECUTE FUNCTION hum_add_only_no_change();
CREATE TRIGGER hum_import_proposal_decision_audit
  AFTER INSERT ON import_proposal_decision
  FOR EACH ROW EXECUTE FUNCTION hum_checklist_add_only_audit();

-- A request being asked now, so a copy of it waits for the answer instead of
-- asking again. Bookkeeping: gone once it is answered or has failed.
CREATE TABLE import_proposal_claim (
  id uuid PRIMARY KEY,
  request_digest text NOT NULL,
  -- Who holds it. One left by a server that stopped is taken over after a time.
  holder uuid NOT NULL,
  claimed_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

-- The app's role may not delete, so this is its one way to end a claim. Tells
-- whether `holder` still had it. Also clears any left by a server that stopped.
CREATE FUNCTION hum_end_import_claim(claim uuid, claim_holder uuid)
RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  DELETE FROM import_proposal_claim c WHERE c.claimed_at < now() - interval '1 day';
  DELETE FROM import_proposal_claim c WHERE c.id = claim AND c.holder = claim_holder;
  RETURN FOUND;
END;
$$;
