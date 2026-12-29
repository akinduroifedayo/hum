-- Work orders in the guided import (#1489): its report can list them, and its
-- undo can say a Cancelled one stayed (Import rule 2). Each kind check keeps
-- every kind it allows now, whichever import migrations ran before this one.
DO $$
DECLARE
  holder text;
  kinds text;
BEGIN
  FOREACH holder IN ARRAY ARRAY['import_batch', 'import_batch_row'] LOOP
    SELECT string_agg(quote_literal(k.kind), ', ' ORDER BY k.kind) INTO kinds
    FROM (
      SELECT m[1] AS kind
      FROM pg_constraint c,
        regexp_matches(pg_get_constraintdef(c.oid), '''([a-z_]+)''::text', 'g') m
      WHERE c.conrelid = holder::regclass AND c.conname = holder || '_kind_check'
      UNION VALUES ('work_order')) k;
    EXECUTE format(
      'ALTER TABLE %1$I DROP CONSTRAINT %2$I, ADD CONSTRAINT %2$I CHECK (kind IN (%3$s))',
      holder, holder || '_kind_check', kinds);
  END LOOP;
END;
$$;
ALTER TABLE import_batch_kept
  DROP CONSTRAINT import_batch_kept_reason_check,
  ADD CONSTRAINT import_batch_kept_reason_check
    CHECK (reason IN ('retired', 'linked', 'invited', 'cancelled'));
