-- One mapping per source and kind. NULL keeps 0166 batches readable.
ALTER TABLE import_batch ADD COLUMN sources jsonb CHECK (jsonb_typeof(sources) = 'array');
ALTER TABLE import_batch_row
  ADD COLUMN kind text CHECK (kind IN ('location', 'asset')),
  ADD COLUMN origins jsonb CHECK (jsonb_typeof(origins) = 'array');

ALTER TABLE import_batch_row
  DROP CONSTRAINT import_batch_row_result_check,
  DROP CONSTRAINT import_batch_row_check,
  ADD CONSTRAINT import_batch_row_result_check
    CHECK (result IN ('new', 'no_change', 'skipped', 'left_out', 'error')),
  ADD CONSTRAINT import_batch_row_record_check CHECK (
    CASE WHEN result = 'left_out' THEN record_id IS NULL
         ELSE result = 'error' OR record_id IS NOT NULL END
  );

ALTER TABLE location ADD COLUMN undone_at timestamptz;

CREATE OR REPLACE FUNCTION hum_undone_link() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  path text[];
  link uuid;
  gone boolean;
BEGIN
  FOR i IN 0 .. TG_NARGS - 1 BY 3 LOOP
    path := string_to_array(TG_ARGV[i], '.');
    link := (to_jsonb(NEW) #>> path)::uuid;
    CONTINUE WHEN link IS NULL;
    CONTINUE WHEN TG_OP = 'UPDATE' AND (to_jsonb(OLD) #>> path)::uuid = link;
    IF TG_ARGV[i + 1] = 'asset' THEN
      SELECT a.deleted_at IS NOT NULL OR a.undone_at IS NOT NULL INTO gone
      FROM asset a WHERE a.id = link FOR KEY SHARE;
    ELSE
      SELECT l.deleted_at IS NOT NULL OR l.undone_at IS NOT NULL INTO gone
      FROM location l WHERE l.id = link FOR KEY SHARE;
    END IF;
    IF gone THEN
      RAISE EXCEPTION USING MESSAGE = TG_ARGV[i + 2], ERRCODE = 'P0001';
    END IF;
  END LOOP;
  RETURN NEW;
END;
$$;
