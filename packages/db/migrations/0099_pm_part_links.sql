-- Link planned and AI-drafted PM parts to catalogue items (#1115, PM 13, AI 1–2).
--
-- Existing free-text planned parts (`{ name, quantity }`) stay valid and
-- untouched until explicitly linked. A linked planned part carries the
-- confirmed catalogue item identity, stock unit, and quantity:
-- `{ part_id, part_code, name, stock_unit, quantity }`.
--
-- `pm_version.snapshot.parts` snapshots `pm.parts` automatically via
-- `hum_pm_snapshot()` and `hum_z_pm_version`, and newly generated Preventive
-- work orders carry `version.snapshot.parts` into `work_order.planned_parts`
-- without rewriting earlier work orders.

CREATE OR REPLACE FUNCTION hum_planned_parts_ok(parts jsonb) RETURNS boolean
LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE
  item jsonb;
  keys text[];
  ws text := U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF';
BEGIN
  IF jsonb_typeof(parts) IS DISTINCT FROM 'array' THEN
    RETURN false;
  END IF;
  IF jsonb_array_length(parts) > 100 THEN
    RETURN false;
  END IF;
  FOR item IN SELECT * FROM jsonb_array_elements(parts) LOOP
    IF jsonb_typeof(item) IS DISTINCT FROM 'object' THEN
      RETURN false;
    END IF;
    SELECT array_agg(k ORDER BY k) INTO keys FROM jsonb_object_keys(item) k;

    IF keys = ARRAY['name', 'quantity'] THEN
      IF jsonb_typeof(item -> 'name') IS DISTINCT FROM 'string'
         OR item ->> 'name' <> btrim(item ->> 'name', ws)
         OR length(item ->> 'name') NOT BETWEEN 1 AND 200
         OR jsonb_typeof(item -> 'quantity') IS DISTINCT FROM 'number' THEN
        RETURN false;
      END IF;
    ELSIF keys = ARRAY['name', 'part_code', 'part_id', 'quantity', 'stock_unit'] THEN
      IF jsonb_typeof(item -> 'part_id') IS DISTINCT FROM 'string'
         OR item ->> 'part_id' !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
         OR jsonb_typeof(item -> 'part_code') IS DISTINCT FROM 'string'
         OR item ->> 'part_code' <> btrim(item ->> 'part_code', ws)
         OR length(item ->> 'part_code') NOT BETWEEN 1 AND 12
         OR jsonb_typeof(item -> 'name') IS DISTINCT FROM 'string'
         OR item ->> 'name' <> btrim(item ->> 'name', ws)
         OR length(item ->> 'name') NOT BETWEEN 1 AND 200
         OR jsonb_typeof(item -> 'stock_unit') IS DISTINCT FROM 'string'
         OR item ->> 'stock_unit' <> btrim(item ->> 'stock_unit', ws)
         OR length(item ->> 'stock_unit') NOT BETWEEN 1 AND 60
         OR jsonb_typeof(item -> 'quantity') IS DISTINCT FROM 'number' THEN
        RETURN false;
      END IF;
    ELSE
      RETURN false;
    END IF;

    IF (item ->> 'quantity')::numeric NOT BETWEEN 0.001 AND 1000000
       OR (item ->> 'quantity')::numeric <> round((item ->> 'quantity')::numeric, 3) THEN
      RETURN false;
    END IF;
  END LOOP;
  RETURN true;
END;
$$;

-- Enforce that every catalogue part linked on a PM belongs to the PM's
-- organisation and is either shared across the organisation or local to the
-- PM's site. Newly linked parts must also be active (not soft-deleted).
CREATE FUNCTION hum_pm_part_links_rules() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  item jsonb;
  pid uuid;
  site_org uuid;
  p part%ROWTYPE;
  was_linked boolean;
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.parts IS NOT DISTINCT FROM OLD.parts THEN
    RETURN NEW;
  END IF;

  IF NOT hum_planned_parts_ok(NEW.parts) THEN
    RAISE EXCEPTION 'pm_part_invalid';
  END IF;

  IF jsonb_array_length(NEW.parts) = 0 THEN
    RETURN NEW;
  END IF;

  SELECT s.organisation_id INTO site_org FROM site s WHERE s.id = NEW.site_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'pm_part_invalid';
  END IF;

  FOR item IN SELECT * FROM jsonb_array_elements(NEW.parts) LOOP
    IF NOT (item ? 'part_id') THEN
      CONTINUE;
    END IF;
    pid := (item ->> 'part_id')::uuid;
    SELECT * INTO p FROM part WHERE id = pid FOR SHARE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'pm_part_invalid';
    END IF;
    IF p.organisation_id IS DISTINCT FROM site_org THEN
      RAISE EXCEPTION 'pm_part_invalid';
    END IF;
    IF p.site_id IS NOT NULL AND p.site_id IS DISTINCT FROM NEW.site_id THEN
      RAISE EXCEPTION 'pm_part_invalid';
    END IF;
    IF p.deleted_at IS NOT NULL THEN
      was_linked := TG_OP = 'UPDATE' AND EXISTS (
        SELECT 1 FROM jsonb_array_elements(OLD.parts) old_item
        WHERE old_item - 'quantity' = item - 'quantity'
      );
      IF NOT was_linked THEN
        RAISE EXCEPTION 'pm_part_invalid';
      END IF;
    ELSIF (item ->> 'part_code', item ->> 'name', item ->> 'stock_unit')
      IS DISTINCT FROM (p.code, p.name, p.stock_unit) THEN
      RAISE EXCEPTION 'pm_part_invalid';
    END IF;
  END LOOP;

  RETURN NEW;
END;
$$;

CREATE TRIGGER hum_b_pm_part_links_rules BEFORE INSERT OR UPDATE ON pm
  FOR EACH ROW EXECUTE FUNCTION hum_pm_part_links_rules();
