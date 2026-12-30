-- Keep the receipt kinds already installed, including those from other lanes.
DO $$
DECLARE
  holder text;
  found text;
  kinds text;
  canonical text[] := ARRAY['location','asset','part','work_order','meter','pm'];
BEGIN
  FOREACH holder IN ARRAY ARRAY['import_batch_refresh','import_batch_missing'] LOOP
    SELECT pg_get_constraintdef(oid) INTO found FROM pg_constraint
      WHERE conrelid = holder::regclass AND conname = holder || '_kind_check';
    IF found IS NULL OR found !~ '^CHECK \(\(kind = ANY \(ARRAY\[(''[[:alnum:]_-]+''::text(, )?)+\]\)\)\)$' THEN
      RAISE EXCEPTION 'Unexpected % kind constraint: %', holder, found;
    END IF;
    SELECT string_agg(quote_literal(kind), ', ' ORDER BY array_position(canonical, kind), kind COLLATE "C")
      INTO kinds FROM (
        SELECT m[1] AS kind FROM regexp_matches(found, '''([[:alnum:]_-]+)''::text', 'g') m
        UNION VALUES ('meter'), ('pm')
      ) admitted;
    EXECUTE format(
      'ALTER TABLE %1$I DROP CONSTRAINT %2$I, ADD CONSTRAINT %2$I CHECK (kind IN (%3$s))',
      holder, holder || '_kind_check', kinds);
  END LOOP;
END;
$$;
