-- Undo a refresh (#1506; Import rule 16). 0171's function with one change: an
-- undo that hides a record again puts it back at the place it was, which may
-- still be hidden itself. Nobody is shown either.
CREATE OR REPLACE FUNCTION hum_undone_link() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  path text[];
  link uuid;
  gone boolean;
  hiding boolean := coalesce(current_setting('hum.source', true) = 'import', false)
    AND to_jsonb(NEW) ->> 'undone_at' IS NOT NULL;
BEGIN
  FOR i IN 0 .. TG_NARGS - 1 BY 3 LOOP
    path := string_to_array(TG_ARGV[i], '.');
    link := (to_jsonb(NEW) #>> path)::uuid;
    CONTINUE WHEN link IS NULL;
    CONTINUE WHEN TG_OP = 'UPDATE' AND (to_jsonb(OLD) #>> path)::uuid = link;
    IF TG_ARGV[i + 1] = 'asset' THEN
      SELECT a.deleted_at IS NOT NULL OR (a.undone_at IS NOT NULL AND NOT hiding) INTO gone
      FROM asset a WHERE a.id = link FOR KEY SHARE;
    ELSE
      SELECT l.deleted_at IS NOT NULL OR (l.undone_at IS NOT NULL AND NOT hiding) INTO gone
      FROM location l WHERE l.id = link FOR KEY SHARE;
    END IF;
    IF gone THEN
      RAISE EXCEPTION USING MESSAGE = TG_ARGV[i + 2], ERRCODE = 'P0001';
    END IF;
  END LOOP;
  RETURN NEW;
END;
$$;
