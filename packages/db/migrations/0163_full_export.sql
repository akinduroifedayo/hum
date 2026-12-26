-- Full exports (#1466, Import, export and restore rules 29 and 30): the job a
-- company Admin starts, and the finished ZIP, kept 7 days in pieces.
--
-- The file lives in PostgreSQL because the self-host `hum` container has no
-- volume of its own. Both tables are bookkeeping, not records: progress is
-- overwritten in place, and making an export writes one audit entry, when the
-- file is ready. Neither table is ever in a package.
CREATE TABLE full_export (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organisation_id uuid NOT NULL REFERENCES organisation (id),
  person_id uuid NOT NULL REFERENCES person (id),
  -- The site the Admin was at, whose mail service is tried first.
  site_id uuid REFERENCES site (id),
  state text NOT NULL DEFAULT 'building'
    CHECK (state IN ('building', 'ready', 'failed', 'expired')),
  started_at timestamptz NOT NULL DEFAULT now(),
  -- The one moment the package holds.
  snapshot_at timestamptz,
  -- How many of each group of records it held at that moment.
  contents jsonb CHECK (jsonb_typeof(contents) = 'object'),
  step text,
  step_done bigint NOT NULL DEFAULT 0,
  step_total bigint NOT NULL DEFAULT 0,
  done bigint NOT NULL DEFAULT 0,
  total bigint NOT NULL DEFAULT 0,
  -- About how much room the file takes, for the words of a full disk.
  needed_bytes bigint,
  finished_at timestamptz,
  failure text CHECK (failure IN ('no_room', 'access', 'unknown')),
  byte_size bigint,
  part_count integer,
  expires_at timestamptz,
  -- When Hum deleted an expired file.
  file_deleted_at timestamptz,
  CHECK ((finished_at IS NULL) = (state = 'building')),
  CHECK ((failure IS NOT NULL) = (state = 'failed')),
  CHECK ((byte_size IS NOT NULL AND part_count IS NOT NULL AND expires_at IS NOT NULL
          AND snapshot_at IS NOT NULL AND contents IS NOT NULL) OR state NOT IN ('ready', 'expired')),
  CHECK ((file_deleted_at IS NOT NULL) = (state = 'expired'))
);
-- One at a time for the company.
CREATE UNIQUE INDEX full_export_one_building ON full_export (organisation_id)
  WHERE state = 'building';
CREATE INDEX full_export_latest ON full_export (organisation_id, started_at DESC);

CREATE TABLE full_export_part (
  export_id uuid NOT NULL REFERENCES full_export (id),
  part_index integer NOT NULL CHECK (part_index >= 0),
  data bytea NOT NULL,
  PRIMARY KEY (export_id, part_index)
);
-- The pieces are already compressed. Vacuum soon after a delete, so the room
-- of an expired file is used again.
ALTER TABLE full_export_part ALTER COLUMN data SET STORAGE EXTERNAL;
ALTER TABLE full_export_part SET (
  autovacuum_vacuum_scale_factor = 0, autovacuum_vacuum_threshold = 1,
  toast.autovacuum_vacuum_scale_factor = 0, toast.autovacuum_vacuum_threshold = 1
);

-- The app's role may not delete, so this is its one way to remove a file: only
-- the pieces of an export that failed or expired.
CREATE FUNCTION hum_delete_full_export_files() RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  deleted integer;
BEGIN
  DELETE FROM full_export_part p USING full_export e
  WHERE e.id = p.export_id AND e.state IN ('failed', 'expired');
  GET DIAGNOSTICS deleted = ROW_COUNT;
  RETURN deleted;
END;
$$;

-- `value` with what each of `keys` names replaced by "[redacted]", at any
-- depth, as the audit trail hides a secret. A full export runs every copy of a
-- row through it, since an older entry may hold what later became a secret.
-- Every credential is text, so a number, as in `field_versions`, stays.
CREATE FUNCTION hum_hide_keys(value jsonb, keys text[]) RETURNS jsonb
LANGUAGE plpgsql IMMUTABLE PARALLEL SAFE AS $$
BEGIN
  RETURN CASE jsonb_typeof(value)
    WHEN 'object' THEN (
      SELECT coalesce(jsonb_object_agg(e.key, CASE
        WHEN e.key = ANY (keys) AND jsonb_typeof(e.value) NOT IN ('null', 'number')
          THEN '"[redacted]"'
        ELSE hum_hide_keys(e.value, keys) END), '{}')
      FROM jsonb_each(value) e)
    WHEN 'array' THEN (
      SELECT coalesce(jsonb_agg(hum_hide_keys(a.value, keys) ORDER BY a.place), '[]')
      FROM jsonb_array_elements(value) WITH ORDINALITY a (value, place))
    ELSE value END;
END;
$$;
