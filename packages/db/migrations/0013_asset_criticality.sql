
CREATE FUNCTION hum_criticality_source_ok(source jsonb) RETURNS boolean
LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE WHEN jsonb_typeof(source) = 'object' THEN
    coalesce(source ->> 'kind' IN ('parent', 'type'), false)
    AND jsonb_typeof(source -> 'id') IS NOT DISTINCT FROM 'string'
    AND jsonb_typeof(source -> 'name') IS NOT DISTINCT FROM 'string'
    AND (SELECT count(*) FROM jsonb_object_keys(source)) = 3
  ELSE false END
$$;

CREATE FUNCTION hum_criticality_by_ok(answers_by jsonb) RETURNS boolean
LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE WHEN jsonb_typeof(answers_by) = 'object' THEN
    NOT EXISTS (
      SELECT 1 FROM jsonb_each(answers_by) AS b
      WHERE b.key NOT IN ('safety', 'production', 'quality', 'repairCost')
         OR jsonb_typeof(b.value) <> 'object'
         OR jsonb_typeof(b.value -> 'person_id') IS DISTINCT FROM 'string'
         OR jsonb_typeof(b.value -> 'name') IS DISTINCT FROM 'string'
    )
  ELSE false END
$$;

ALTER TABLE asset
  ADD COLUMN criticality jsonb
    CHECK (criticality IS NULL OR hum_criticality_answers_ok(criticality)),
  ADD COLUMN criticality_source jsonb
    CHECK (criticality_source IS NULL OR hum_criticality_source_ok(criticality_source)),
  ADD COLUMN criticality_by jsonb NOT NULL DEFAULT '{}'::jsonb
    CHECK (hum_criticality_by_ok(criticality_by));

SELECT set_config('hum.actor', 'system:migration', true);
SELECT set_config('hum.source', 'hum', true);
WITH RECURSIVE start AS (
  SELECT a.id, a.name,
         CASE WHEN t.defaults IS NOT NULL THEN t.defaults END AS answers,
         CASE WHEN t.defaults IS NOT NULL THEN
           jsonb_build_object('kind', 'type', 'id', t.id::text, 'name', t.name)
         END AS source
  FROM asset a LEFT JOIN asset_type t ON t.id = a.asset_type_id
  WHERE a.parent_id IS NULL
  UNION ALL
  SELECT c.id, c.name, start.answers,
         jsonb_build_object('kind', 'parent', 'id', start.id::text, 'name', start.name)
  FROM asset c JOIN start ON c.parent_id = start.id
)
UPDATE asset a SET criticality = start.answers, criticality_source = start.source
FROM start WHERE start.id = a.id AND start.source IS NOT NULL;

CREATE FUNCTION hum_asset_criticality() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  parent asset%ROWTYPE;
  t asset_type%ROWTYPE;
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.criticality := NULL;
    NEW.criticality_source := NULL;
    NEW.criticality_by := '{}'::jsonb;
    IF NEW.parent_id IS NOT NULL THEN
      SELECT * INTO parent FROM asset WHERE id = NEW.parent_id FOR SHARE;
      NEW.criticality := parent.criticality;
      NEW.criticality_source := jsonb_build_object(
        'kind', 'parent', 'id', parent.id::text, 'name', parent.name);
    ELSIF NEW.asset_type_id IS NOT NULL THEN
      SELECT * INTO t FROM asset_type WHERE id = NEW.asset_type_id FOR SHARE;
      IF t.defaults IS NOT NULL THEN
        NEW.criticality := t.defaults;
        NEW.criticality_source := jsonb_build_object(
          'kind', 'type', 'id', t.id::text, 'name', t.name);
      END IF;
    END IF;
    RETURN NEW;
  END IF;

  IF NEW.criticality_source IS DISTINCT FROM OLD.criticality_source THEN
    RAISE EXCEPTION 'asset_criticality_source_fixed';
  END IF;
  IF (NEW.criticality, NEW.criticality_by)
     IS DISTINCT FROM (OLD.criticality, OLD.criticality_by) THEN
    IF OLD.state = 'retired' THEN
      RAISE EXCEPTION 'asset_retired';
    END IF;
    IF NEW.criticality IS NULL AND OLD.criticality IS NOT NULL THEN
      RAISE EXCEPTION 'asset_criticality_unscored';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER hum_c_asset_criticality BEFORE INSERT OR UPDATE ON asset
  FOR EACH ROW EXECUTE FUNCTION hum_asset_criticality();
