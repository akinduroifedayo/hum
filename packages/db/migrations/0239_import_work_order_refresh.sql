-- Ordinary work order refreshes use non-empty before images. Keep the
-- Cancelled revival rules of 0231 and all previously admitted receipt kinds.
DO $$
DECLARE
  receipt text;
  definition text;
  entries text;
  admitted text;
  canonical text[] := ARRAY['location','asset','part','work_order','meter','pm'];
BEGIN
  FOREACH receipt IN ARRAY ARRAY['import_batch_refresh','import_batch_missing'] LOOP
    SELECT pg_get_constraintdef(oid) INTO definition FROM pg_constraint
      WHERE conrelid = receipt::regclass AND conname = receipt || '_kind_check';
    entries := substring(definition FROM
      '^CHECK \(\(kind = ANY \(ARRAY\[((?:''(?:[^'']|'''')*''::text(?:, )?)+)\]\)\)\)$');
    IF entries IS NULL THEN
      RAISE EXCEPTION 'Unrecognized % kind constraint: %', receipt, definition;
    END IF;
    SELECT string_agg(quote_literal(kind), ', ' ORDER BY array_position(canonical, kind), kind COLLATE "C")
      INTO admitted FROM (
        SELECT replace(matches[1], '''''', '''') AS kind
          FROM regexp_matches(entries, '''((?:[^'']|'''')*)''::text', 'g') AS matches
        UNION SELECT 'work_order'
      ) AS kinds;
    EXECUTE format('ALTER TABLE %I DROP CONSTRAINT %I, ADD CONSTRAINT %I CHECK (kind IN (%s))',
      receipt, receipt || '_kind_check', receipt || '_kind_check', admitted);
  END LOOP;
END;
$$;
