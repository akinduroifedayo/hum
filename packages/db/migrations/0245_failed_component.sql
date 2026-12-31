-- The failed component (#1725; Hum M6.5, Repair evidence).
--
-- A Breakdown or Corrective close-out can name the part of the machine that
-- failed: one of the machine's own component assets, or a name from the
-- site's own list, which makes no asset. The name is kept as it was when
-- recorded. It is evidence about the job and nothing more: it moves neither
-- the work order nor its cost, no part issued to the job sets it, and
-- Complete never waits for it. A close-out from before has none (null).
--
-- "Cause unknown" needs no column: it is the cause pick with the key
-- `unknown`, which no list holds. Null stays "no answer".

CREATE FUNCTION hum_closeout_components_ok(list jsonb) RETURNS boolean
LANGUAGE sql IMMUTABLE SET search_path = public, pg_temp AS $$
  SELECT jsonb_typeof(list) = 'array'
    AND jsonb_array_length(list) <= 100
    AND (SELECT count(DISTINCT v ->> 'key') FROM jsonb_array_elements(list) v)
        = jsonb_array_length(list)
    AND NOT EXISTS (
      SELECT 1 FROM jsonb_array_elements(list) item
      WHERE jsonb_typeof(item) IS DISTINCT FROM 'object'
         OR (SELECT array_agg(k ORDER BY k) FROM jsonb_object_keys(item) k)
            IS DISTINCT FROM ARRAY['key', 'name', 'retired_at', 'retired_by']
         OR jsonb_typeof(item -> 'key') IS DISTINCT FROM 'string'
         OR (item ->> 'key') !~ '^[a-z0-9][a-z0-9_-]{0,39}$'
         OR jsonb_typeof(item -> 'name') IS DISTINCT FROM 'string'
         OR NOT hum_closeout_text_ok(item ->> 'name', 120)
         OR jsonb_typeof(item -> 'retired_at') NOT IN ('string', 'null')
         OR jsonb_typeof(item -> 'retired_by') NOT IN ('string', 'null')
         OR (jsonb_typeof(item -> 'retired_at') = 'null')
            <> (jsonb_typeof(item -> 'retired_by') = 'null'))
$$;

CREATE FUNCTION hum_closeout_component_ok(component jsonb) RETURNS boolean
LANGUAGE sql IMMUTABLE SET search_path = public, pg_temp AS $$
  SELECT component IS NULL OR coalesce(
    jsonb_typeof(component) = 'object'
    AND jsonb_typeof(component -> 'text') = 'string'
    AND hum_closeout_text_ok(component ->> 'text', 200)
    AND CASE component ->> 'kind'
      WHEN 'asset' THEN
        (SELECT array_agg(k ORDER BY k) FROM jsonb_object_keys(component) k)
          = ARRAY['asset_id', 'kind', 'text']
        AND jsonb_typeof(component -> 'asset_id') = 'string'
        AND (component ->> 'asset_id') ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      WHEN 'entry' THEN
        (SELECT array_agg(k ORDER BY k) FROM jsonb_object_keys(component) k)
          = ARRAY['key', 'kind', 'text']
        AND jsonb_typeof(component -> 'key') = 'string'
        AND (component ->> 'key') ~ '^[a-z0-9][a-z0-9_-]{0,39}$'
      ELSE false END,
    false)
$$;

ALTER TABLE site_closeout_setting ADD COLUMN components jsonb NOT NULL DEFAULT '[]'
  CHECK (hum_closeout_components_ok(components));
ALTER TABLE work_order_closeout ADD COLUMN component jsonb
  CHECK (hum_closeout_component_ok(component));

-- 0035's rule that nothing on a list is ever removed, for this list too.
CREATE OR REPLACE FUNCTION hum_site_closeout_setting_rules() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.deleted_at IS NOT NULL THEN
      RAISE EXCEPTION 'closeout_entry_kept';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW.site_id IS DISTINCT FROM OLD.site_id OR NEW.deleted_at IS NOT NULL THEN
    RAISE EXCEPTION 'closeout_entry_kept';
  END IF;
  IF EXISTS (
    SELECT 1
    FROM jsonb_each(OLD.lists) t(kind, three),
         jsonb_each(three) l(which, list),
         jsonb_array_elements(list) b
    WHERE NOT EXISTS (
      SELECT 1 FROM jsonb_array_elements(NEW.lists -> kind -> which) n
      WHERE n ->> 'key' = b ->> 'key'))
    OR EXISTS (
    SELECT 1 FROM jsonb_array_elements(OLD.components) b
    WHERE NOT EXISTS (
      SELECT 1 FROM jsonb_array_elements(NEW.components) n
      WHERE n ->> 'key' = b ->> 'key')) THEN
    RAISE EXCEPTION 'closeout_entry_kept';
  END IF;
  RETURN NEW;
END;
$$;

-- Every writer, a reviewer's accept included: a component asset is at the
-- work order's own site. Whether it sits inside the job's machine is judged
-- when it is recorded (`checkCloseOutEdit`), so a later move keeps history.
CREATE FUNCTION hum_closeout_component_asset() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM asset a
    WHERE a.id = (NEW.component ->> 'asset_id')::uuid
      AND a.site_id = NEW.site_id) THEN
    RAISE EXCEPTION 'work_order_closeout_invalid';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER hum_b_work_order_closeout_component BEFORE INSERT OR UPDATE OF component
  ON work_order_closeout FOR EACH ROW
  WHEN (NEW.component ->> 'kind' = 'asset' AND hum_closeout_component_ok(NEW.component))
  EXECUTE FUNCTION hum_closeout_component_asset();
-- An undone import never takes a component a close-out names (0171).
CREATE TRIGGER hum_undone_link BEFORE INSERT OR UPDATE OF component
  ON work_order_closeout FOR EACH ROW
  WHEN (NEW.component ->> 'kind' = 'asset' AND hum_closeout_component_ok(NEW.component))
  EXECUTE FUNCTION hum_undone_link('component.asset_id', 'asset', 'work_order_closeout_invalid');

-- 0035's rules, with the component among the fields a confirm covers.
CREATE OR REPLACE FUNCTION hum_work_order_closeout_rules() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  actor text := hum_current_actor();
  w work_order%ROWTYPE;
  confirming boolean;
  edited boolean;
BEGIN
  IF NEW.deleted_at IS NOT NULL
     OR (TG_OP = 'UPDATE' AND NEW.site_id IS DISTINCT FROM OLD.site_id) THEN
    RAISE EXCEPTION 'work_order_closeout_kept';
  END IF;
  SELECT * INTO w FROM work_order WHERE id = NEW.id;
  IF NOT FOUND OR w.site_id <> NEW.site_id THEN
    RAISE EXCEPTION 'work_order_closeout_invalid';
  END IF;
  IF w.status IN ('closed', 'cancelled') THEN
    RAISE EXCEPTION 'work_order_locked';
  END IF;
  confirming := NEW.confirmed_at IS NOT NULL AND (TG_OP = 'INSERT'
    OR NEW.confirmed_at IS DISTINCT FROM OLD.confirmed_at);
  edited := TG_OP = 'UPDATE' AND (NEW.problem, NEW.cause, NEW.remedy,
    NEW.parts_used, NEW.note, NEW.component) IS DISTINCT FROM (OLD.problem,
    OLD.cause, OLD.remedy, OLD.parts_used, OLD.note, OLD.component);
  IF confirming THEN
    NEW.confirmed_at := clock_timestamp();
    NEW.confirmed_by := actor;
    NEW.confirmed_by_name := hum_actor_name(actor);
    IF NEW.confirmed_for IS NOT NULL THEN
      IF NEW.confirmed_for::text = actor THEN
        RAISE EXCEPTION 'work_order_closeout_confirm_for_invalid';
      END IF;
      NEW.confirmed_for_name := (SELECT p.name FROM person p WHERE p.id = NEW.confirmed_for);
    ELSE
      -- A confirm of one's own replaces one made in their place.
      NEW.confirmed_for_name := NULL;
    END IF;
  ELSIF TG_OP = 'INSERT' THEN
    IF (NEW.confirmed_by, NEW.confirmed_by_name, NEW.confirmed_for,
        NEW.confirmed_for_name, NEW.confirm_reason, NEW.confirm_note)
       IS DISTINCT FROM (NULL::text, NULL::text, NULL::uuid, NULL::text, NULL::text, NULL::text) THEN
      RAISE EXCEPTION 'work_order_closeout_kept';
    END IF;
  ELSIF (NEW.confirmed_by, NEW.confirmed_by_name, NEW.confirmed_for,
         NEW.confirmed_for_name, NEW.confirm_reason, NEW.confirm_note)
        IS DISTINCT FROM (OLD.confirmed_by, OLD.confirmed_by_name, OLD.confirmed_for,
         OLD.confirmed_for_name, OLD.confirm_reason, OLD.confirm_note) THEN
    RAISE EXCEPTION 'work_order_closeout_kept';
  ELSIF edited THEN
    -- What is confirmed is what someone saw: an edit needs a new confirm.
    NEW.confirmed_at := NULL;
    NEW.confirmed_by := NULL;
    NEW.confirmed_by_name := NULL;
    NEW.confirmed_for := NULL;
    NEW.confirmed_for_name := NULL;
    NEW.confirm_reason := NULL;
    NEW.confirm_note := NULL;
  END IF;
  RETURN NEW;
END;
$$;
