-- What Hum's AI proposed about the values of an import's files, and what a
-- person decided about each value or column of dates, by hand too (#1486,
-- #1495; Import rules 12, 23 and 27). Web only, so no table here is in
-- SYNC_REGISTRY. A request being asked now is in `import_proposal_claim`.

-- One answered request. It holds only what was asked and proposed: ids by
-- position, Hum's own words for a heading that was sent, `day` or `month`, and
-- the AI's reason. It never holds a cell, another heading, or a file or sheet
-- name.
CREATE TABLE import_review_set (
  -- The request's id, made on the client.
  id uuid PRIMARY KEY,
  site_id uuid NOT NULL REFERENCES site (id),
  -- One for each file, in order: its checksum, and every sheet with a column
  -- that was sent.
  files jsonb NOT NULL CHECK (jsonb_typeof(files) = 'array'),
  -- A checksum of the files, the rows and the questions, so the same id can't
  -- ask about something else.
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
CREATE TRIGGER hum_add_only_stamp BEFORE INSERT ON import_review_set
  FOR EACH ROW EXECUTE FUNCTION hum_add_only_stamp();
CREATE TRIGGER hum_add_only_no_change
  BEFORE UPDATE OR DELETE ON import_review_set
  FOR EACH ROW EXECUTE FUNCTION hum_add_only_no_change();
CREATE TRIGGER hum_add_only_no_truncate
  BEFORE TRUNCATE ON import_review_set
  FOR EACH STATEMENT EXECUTE FUNCTION hum_add_only_no_change();

-- One decision of an import, written with its batch. A value of the file isn't
-- here: `match` counts to it in the batch's own `sources`, which only someone
-- who may import at the site can open.
CREATE TABLE import_review_decision (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  site_id uuid NOT NULL,
  -- The set with the proposal, or null when the person decided by hand.
  set_id uuid,
  batch_id uuid NOT NULL,
  -- The column by its place in this import's files, as `f1s2c3`.
  target text NOT NULL CHECK (target ~ '^f[1-9][0-9]*s[1-9][0-9]*c[1-9][0-9]*$'),
  -- The Hum field it fills, as `asset.installed_on`.
  field text NOT NULL CHECK (field ~ '^[a-z]+[.][a-z_]+$'),
  -- Hum's own words for the column's heading, or null when Hum has none.
  heading text,
  -- Which of the column's matches in `sources`, from 1. Null for dates.
  match integer CHECK (match > 0),
  proposed text CHECK (proposed IN ('day', 'month')),
  -- Which way round the dates are, or what became of the value.
  decided text CHECK (decided IN ('day', 'month', 'matched', 'left_out')),
  outcome text NOT NULL CHECK (outcome IN ('accepted', 'edited', 'rejected')),
  by_hand boolean NOT NULL,
  -- How many rows it applies to, after any split.
  row_count integer NOT NULL CHECK (row_count > 0),
  sync_seq bigint NOT NULL DEFAULT nextval('hum_sync_seq'),
  sync_txid xid8 NOT NULL DEFAULT pg_current_xact_id(),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  created_by text NOT NULL DEFAULT hum_current_actor(),
  FOREIGN KEY (set_id, site_id) REFERENCES import_review_set (id, site_id),
  FOREIGN KEY (batch_id, site_id) REFERENCES import_batch (id, site_id),
  -- A rejected proposal and the answer that replaced it are two decisions.
  UNIQUE NULLS NOT DISTINCT (batch_id, target, field, match, by_hand),
  CHECK (by_hand = (set_id IS NULL)),
  CHECK (by_hand = (proposed IS NULL)),
  CHECK (NOT by_hand OR outcome = 'edited'),
  CHECK ((decided IS NULL) = (outcome = 'rejected')),
  CHECK ((match IS NULL) = (field = 'asset.installed_on')),
  CHECK (decided IS NULL OR (match IS NULL) = (decided IN ('day', 'month'))),
  CHECK (outcome = 'rejected' OR by_hand OR (outcome = 'accepted') = (decided = proposed))
);
CREATE INDEX import_review_decision_set_idx ON import_review_decision (set_id);
CREATE TRIGGER hum_add_only_stamp BEFORE INSERT ON import_review_decision
  FOR EACH ROW EXECUTE FUNCTION hum_add_only_stamp();
CREATE TRIGGER hum_add_only_no_change
  BEFORE UPDATE OR DELETE ON import_review_decision
  FOR EACH ROW EXECUTE FUNCTION hum_add_only_no_change();
CREATE TRIGGER hum_add_only_no_truncate
  BEFORE TRUNCATE ON import_review_decision
  FOR EACH STATEMENT EXECUTE FUNCTION hum_add_only_no_change();
CREATE TRIGGER hum_import_review_decision_audit
  AFTER INSERT ON import_review_decision
  FOR EACH ROW EXECUTE FUNCTION hum_checklist_add_only_audit();
