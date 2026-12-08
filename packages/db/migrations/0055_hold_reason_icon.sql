-- Hold reason icons (#356; DESIGN.md "Icons for every status and reason").
--
-- An Admin adding a hold reason picks its icon, so a reason in a site's list
-- may carry `icon_key` beside its four keys. A reason with no picked icon
-- (the starter five, and every reason saved before this) keeps exactly the
-- four keys (Hum stores no null icon, but a writer's `icon_key` null reads
-- the same) and shows the icon its key gives, else the hold icon. Hum gives
-- the icon once, when the reason is added; a rename keeps it.
--
-- The check reads only the icon's shape, so a later icon set needs no
-- migration: the application checks the set, and a Hum that doesn't know an
-- icon reads it as none picked. Nothing stored changes.

CREATE OR REPLACE FUNCTION hum_hold_reasons_ok(list jsonb) RETURNS boolean
LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE
  item jsonb;
  name text;
BEGIN
  IF jsonb_typeof(list) IS DISTINCT FROM 'array'
     OR jsonb_array_length(list) NOT BETWEEN 1 AND 100 THEN
    RETURN false;
  END IF;
  FOR item IN SELECT * FROM jsonb_array_elements(list) LOOP
    IF jsonb_typeof(item) IS DISTINCT FROM 'object'
       OR coalesce((SELECT array_agg(k ORDER BY k) FROM jsonb_object_keys(item) k), '{}')
          NOT IN (ARRAY['key', 'name', 'retired_at', 'retired_by'],
                  ARRAY['icon_key', 'key', 'name', 'retired_at', 'retired_by'])
       OR (jsonb_typeof(item -> 'icon_key') = 'string'
           AND (item ->> 'icon_key') !~ '^[a-z][a-z0-9-]{0,39}$')
       OR jsonb_typeof(item -> 'icon_key') NOT IN ('string', 'null')
       OR jsonb_typeof(item -> 'key') IS DISTINCT FROM 'string'
       OR (item ->> 'key') !~ '^[a-z0-9][a-z0-9_-]{0,39}$'
       OR jsonb_typeof(item -> 'name') IS DISTINCT FROM 'string'
       OR jsonb_typeof(item -> 'retired_at') NOT IN ('string', 'null')
       OR jsonb_typeof(item -> 'retired_by') NOT IN ('string', 'null')
       OR (jsonb_typeof(item -> 'retired_at') = 'null')
          <> (jsonb_typeof(item -> 'retired_by') = 'null') THEN
      RETURN false;
    END IF;
    name := item ->> 'name';
    IF name <> btrim(name,
         U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF')
       OR length(name) NOT BETWEEN 1 AND 120 THEN
      RETURN false;
    END IF;
  END LOOP;
  RETURN (SELECT count(DISTINCT v ->> 'key') FROM jsonb_array_elements(list) v)
           = jsonb_array_length(list)
    AND (SELECT count(DISTINCT lower(v ->> 'name')) FROM jsonb_array_elements(list) v
         WHERE jsonb_typeof(v -> 'retired_at') = 'null')
        = (SELECT count(*) FROM jsonb_array_elements(list) v
           WHERE jsonb_typeof(v -> 'retired_at') = 'null')
    AND EXISTS (SELECT 1 FROM jsonb_array_elements(list) v
                WHERE jsonb_typeof(v -> 'retired_at') = 'null');
END;
$$;
