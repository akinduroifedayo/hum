-- Part details follow the same refresh and Undo rules as assets (#1497, #1506).
-- Keep earlier kinds in order. Put part before work_order so the constraint
-- is identical when 0231 lands last, including on an older ZIP's schema.
DO $$
DECLARE
  found text;
  kinds text;
  admitted text[];
BEGIN
  SELECT pg_get_constraintdef(oid) INTO found FROM pg_constraint
  WHERE conrelid = 'import_batch_refresh'::regclass
    AND conname = 'import_batch_refresh_kind_check';
  kinds := substring(found FROM
    '^CHECK \(\(kind = ANY \(ARRAY\[((?:''[a-z_]+''::text(?:, )?)+)\]\)\)\)$');
  IF kinds IS NULL THEN
    RAISE EXCEPTION 'import_batch_refresh_kind_check is not one this upgrade knows: %',
      coalesce(found, 'missing');
  END IF;
  admitted := string_to_array(replace(kinds, '::text', ''), ', ');
  admitted := array_append(array_remove(admitted, '''part'''), '''part''');
  IF '''work_order''' = ANY(admitted) THEN
    admitted := array_append(array_remove(admitted, '''work_order'''), '''work_order''');
  END IF;
  EXECUTE format(
    'ALTER TABLE import_batch_refresh DROP CONSTRAINT import_batch_refresh_kind_check,
       ADD CONSTRAINT import_batch_refresh_kind_check CHECK (kind IN (%s))',
    array_to_string(admitted, ', '));
END;
$$;

ALTER TABLE import_batch_missing
  DROP CONSTRAINT import_batch_missing_kind_check,
  ADD CONSTRAINT import_batch_missing_kind_check CHECK (kind IN ('location', 'asset', 'part'));
