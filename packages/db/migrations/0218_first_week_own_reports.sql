-- 0181 was published with four different texts before it reached main, and an
-- install never runs a migration it has already run. This brings a database
-- that ran any of them to the same checks. Only the functions change: every
-- list, constraint and trigger stays as it is.
--
-- `done.report` can now hold `own_report`, which of Hum's own reports was
-- opened, when Hum was told. Those reports aren't stored, so `record_id` is
-- null beside it. Everything the older texts allowed still fits.
--
-- The search path is for pg_restore, which empties it (0195). CREATE OR
-- REPLACE FUNCTION drops this setting unless it repeats it.
ALTER FUNCTION hum_first_week_steps() SET search_path = public, pg_temp;
ALTER FUNCTION hum_first_week_skipped_fits(text[]) SET search_path = public, pg_temp;

CREATE OR REPLACE FUNCTION hum_first_week_done_fits(done jsonb) RETURNS boolean
LANGUAGE sql IMMUTABLE SET search_path = public, pg_temp AS $$
  SELECT jsonb_typeof(done) = 'object' AND NOT EXISTS (
    SELECT 1 FROM jsonb_each(done) AS d(step, first)
    WHERE NOT coalesce(
      step = ANY (hum_first_week_steps())
      AND first ?& ARRAY['at', 'by_name', 'record_id']
      AND first - ARRAY['at', 'by_name', 'record_id', 'own_report'] = '{}'::jsonb
      AND first ->> 'at' ~ '^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$'
      AND jsonb_typeof(first -> 'by_name') IN ('string', 'null')
      AND CASE WHEN first -> 'record_id' = 'null'::jsonb THEN step = 'report'
        ELSE first ->> 'record_id' ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' END
      AND (NOT first ? 'own_report' OR (step = 'report'
        AND first -> 'record_id' = 'null'::jsonb
        AND first -> 'own_report' IN ('"overview"', '"pm-compliance"', '"backlog"'))),
      false))
$$;
