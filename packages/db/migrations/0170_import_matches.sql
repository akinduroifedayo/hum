-- Confirmed decisions stay with the batch even if a saved set changes.
ALTER TABLE import_batch ADD COLUMN rules jsonb NOT NULL DEFAULT '[]'
  CHECK (jsonb_typeof(rules) = 'array');

-- Widen the two checks that enumerate possible outcomes and outcomes without a record.
ALTER TABLE import_batch_row
  DROP CONSTRAINT import_batch_row_result_check,
  DROP CONSTRAINT import_batch_row_check,
  ADD CHECK (result IN ('new', 'no_change', 'skipped', 'left_out', 'error')),
  ADD CHECK (result IN ('error', 'left_out') OR record_id IS NOT NULL);

-- Web only. The layout is the ordered headers, including empty and repeated ones.
CREATE TABLE import_matches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organisation_id uuid NOT NULL REFERENCES organisation (id),
  name text NOT NULL CHECK (btrim(name) <> '' AND char_length(name) <= 200),
  headers jsonb NOT NULL CHECK (jsonb_typeof(headers) = 'array'),
  mapping jsonb NOT NULL CHECK (jsonb_typeof(mapping) = 'object'),
  version integer NOT NULL DEFAULT 1,
  field_versions jsonb NOT NULL DEFAULT '{}'::jsonb,
  sync_seq bigint NOT NULL DEFAULT 0,
  sync_txid xid8 NOT NULL DEFAULT pg_current_xact_id(),
  deleted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by text NOT NULL DEFAULT ''
);
CREATE UNIQUE INDEX import_matches_name ON import_matches (organisation_id, lower(name))
  WHERE deleted_at IS NULL;
SELECT hum_attach_record_table('import_matches');
