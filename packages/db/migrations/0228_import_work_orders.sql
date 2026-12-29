-- Work orders in the guided import (#1489): its report can list them, and its
-- undo can say a Cancelled one stayed (Import rule 2). A kind check here is
-- either 0213's or the one the meter and PM import (#1484) leaves. Each keeps
-- its kinds. Any other check stops the upgrade, so none is dropped unseen.
DO $$
DECLARE
  holder text;
  found text;
  kinds text;
BEGIN
  FOREACH holder IN ARRAY ARRAY['import_batch', 'import_batch_row'] LOOP
    SELECT pg_get_constraintdef(oid) INTO found FROM pg_constraint
    WHERE conrelid = holder::regclass AND conname = holder || '_kind_check';
    kinds := CASE found
      WHEN 'CHECK ((kind = ANY (ARRAY[''location''::text, ''asset''::text, ''part''::text, ''person''::text])))'
        THEN $k$'asset', 'location', 'part', 'person', 'work_order'$k$
      WHEN 'CHECK ((kind = ANY (ARRAY[''asset''::text, ''location''::text, ''meter''::text, ''part''::text, ''person''::text, ''pm''::text])))'
        THEN $k$'asset', 'location', 'meter', 'part', 'person', 'pm', 'work_order'$k$
    END;
    IF kinds IS NULL THEN
      RAISE EXCEPTION '%_kind_check is not one this upgrade knows: %',
        holder, coalesce(found, 'missing');
    END IF;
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
