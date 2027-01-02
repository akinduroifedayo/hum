-- What a stop's interruption comes to, and what a correction was made knowing
-- (#1736).

-- Stops of one machine that overlap are one interruption, whatever dates a
-- reader asks for. This finds the ones running in some dates, and the ones
-- joined to them, without reading a site's other stops.
CREATE INDEX asset_downtime_span_idx ON asset_downtime
  USING gist (tstzrange(stopped_at, restarted_at, '[]')) WHERE deleted_at IS NULL;

-- [{"id", "revision"}]: answers on a failure, each by its stop or report and
-- the place Hum received it in, as Hum showed it.
CREATE FUNCTION hum_stop_evidence_ok(evidence jsonb) RETURNS boolean
LANGUAGE sql IMMUTABLE SET search_path = public, pg_temp AS $$
  SELECT CASE WHEN jsonb_typeof(evidence) <> 'array' THEN false ELSE NOT EXISTS (
    SELECT 1 FROM jsonb_array_elements(evidence) seen
    WHERE CASE WHEN jsonb_typeof(seen) <> 'object' THEN true ELSE
      (SELECT array_agg(k ORDER BY k) FROM jsonb_object_keys(seen) k)
        IS DISTINCT FROM ARRAY['id', 'revision']
      OR jsonb_typeof(seen -> 'id') <> 'string'
      OR seen ->> 'id' !~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
      OR jsonb_typeof(seen -> 'revision') <> 'string'
      OR seen ->> 'revision' !~ '^[0-9]{1,19}$' END) END
$$;

-- The other answers in view when a Supervisor corrected `failed`. Null when the
-- correction didn't say, as every one from before this: it was then made
-- without knowing of any other, so two that disagree stay open.
ALTER TABLE asset_downtime
  ADD COLUMN failed_evidence jsonb CONSTRAINT asset_downtime_failed_evidence_ok CHECK (
    failed_evidence IS NULL OR (hum_stop_evidence_ok(failed_evidence)
      AND coalesce(answered -> 'failed' -> 'corrected' = 'true', false)));
