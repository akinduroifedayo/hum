-- One import into one site (#1471; Import rules 1, 10, 14 and 17): the file,
-- how its columns were matched, who ran it and when. Its id is the audit
-- source of every record it makes. Web only, so neither table is in
-- SYNC_REGISTRY.
CREATE TABLE import_batch (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  site_id uuid NOT NULL REFERENCES site (id),
  -- Counts up from 1 at each site, as in "Import 3".
  number integer NOT NULL CHECK (number > 0),
  kind text NOT NULL CHECK (kind IN ('location', 'asset')),
  file_name text NOT NULL
    CHECK (btrim(file_name) <> '' AND char_length(file_name) <= 200),
  -- The file's own column names, and the Hum field each one filled.
  headers jsonb NOT NULL CHECK (jsonb_typeof(headers) = 'array'),
  columns jsonb NOT NULL CHECK (jsonb_typeof(columns) = 'array'),
  -- The position of the column that identifies each record; null for none.
  identify integer CHECK (identify >= 0),
  -- Names the exact preview the person confirmed.
  digest text NOT NULL CHECK (digest ~ '^[0-9a-f]{64}$'),
  version integer NOT NULL DEFAULT 1,
  field_versions jsonb NOT NULL DEFAULT '{}'::jsonb,
  sync_seq bigint NOT NULL DEFAULT 0,
  sync_txid xid8 NOT NULL DEFAULT pg_current_xact_id(),
  deleted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by text NOT NULL DEFAULT '',
  UNIQUE (site_id, number),
  UNIQUE (id, site_id)
);
SELECT hum_attach_record_table('import_batch');

-- What an import did with each record of its file: its report, and the old
-- number a later import is matched by.
CREATE TABLE import_batch_row (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  site_id uuid NOT NULL,
  batch_id uuid NOT NULL,
  -- Its place in the file, from 0.
  position integer NOT NULL CHECK (position >= 0),
  -- The spreadsheet rows that describe it.
  rows jsonb NOT NULL CHECK (jsonb_typeof(rows) = 'array'),
  source_id text,
  name text NOT NULL,
  result text NOT NULL
    CHECK (result IN ('new', 'no_change', 'skipped', 'error')),
  reason jsonb,
  parent text,
  location text,
  -- The asset or location in Hum, as the batch's kind says.
  record_id uuid,
  -- The file's own cells for a record that couldn't come in.
  cells jsonb,
  sync_seq bigint NOT NULL DEFAULT nextval('hum_sync_seq'),
  sync_txid xid8 NOT NULL DEFAULT pg_current_xact_id(),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  created_by text NOT NULL DEFAULT hum_current_actor(),
  FOREIGN KEY (batch_id, site_id) REFERENCES import_batch (id, site_id),
  UNIQUE (batch_id, position),
  CHECK (result = 'error' OR record_id IS NOT NULL),
  CHECK ((reason IS NULL) = (result IN ('new', 'no_change'))),
  CHECK ((cells IS NULL) = (result <> 'error'))
);
CREATE INDEX import_batch_row_record_idx ON import_batch_row (record_id)
  WHERE result = 'new';
CREATE TRIGGER hum_add_only_stamp BEFORE INSERT ON import_batch_row
  FOR EACH ROW EXECUTE FUNCTION hum_add_only_stamp();
CREATE TRIGGER hum_add_only_no_change
  BEFORE UPDATE OR DELETE ON import_batch_row
  FOR EACH ROW EXECUTE FUNCTION hum_add_only_no_change();
CREATE TRIGGER hum_add_only_no_truncate
  BEFORE TRUNCATE ON import_batch_row
  FOR EACH STATEMENT EXECUTE FUNCTION hum_add_only_no_change();
