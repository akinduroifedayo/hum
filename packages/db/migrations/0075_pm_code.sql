-- A PM's number (#518): PM-0001, PM-0002, ... per site, made the way a work
-- order's WO- number is (0020, 0051) and fixed once given.
ALTER TABLE pm ADD COLUMN code text NOT NULL DEFAULT '';

-- Existing PMs are numbered in the order they were made. Only the record
-- stamp runs, so the new column syncs without an audit entry for each row.
SELECT set_config('hum.actor', 'system:migration', true);
ALTER TABLE pm DISABLE TRIGGER USER;
ALTER TABLE pm ENABLE TRIGGER hum_record_stamp;
UPDATE pm p SET code = 'PM-' || lpad(n.n::text, greatest(4, length(n.n::text)), '0')
FROM (
  SELECT id, row_number() OVER (PARTITION BY site_id ORDER BY created_at, id) AS n
  FROM pm
) n
WHERE n.id = p.id;
ALTER TABLE pm ENABLE TRIGGER USER;

CREATE UNIQUE INDEX pm_code_idx ON pm (site_id, code);

CREATE FUNCTION hum_pm_code() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  n numeric;
BEGIN
  IF TG_OP = 'INSERT' THEN
    PERFORM pg_advisory_xact_lock(hashtextextended('code:' || NEW.site_id::text || ':pm', 0));
    SELECT coalesce(max(substring(p.code FROM '^PM-([0-9]+)$')::numeric), 0) + 1
      INTO n FROM pm p WHERE p.site_id = NEW.site_id;
    NEW.code := 'PM-' || lpad(n::text, greatest(4, length(n::text)), '0');
  ELSIF NEW.code IS DISTINCT FROM OLD.code OR NEW.site_id IS DISTINCT FROM OLD.site_id THEN
    RAISE EXCEPTION 'pm_code_fixed';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER hum_a_pm_code BEFORE INSERT OR UPDATE ON pm
  FOR EACH ROW EXECUTE FUNCTION hum_pm_code();
