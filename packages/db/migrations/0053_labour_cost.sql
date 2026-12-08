-- Labour cost (#416; Labour and other cost rules 1 to 4, 7 and 8).
--
-- A site's labour setting is one row like its hold reasons: whether its
-- Admin opened labour cost to everyone who reads the site (rule 7) and its
-- time categories with their multipliers (rule 2). A site with no row keeps
-- labour cost to Managers and Admins and uses Normal 1, Overtime 1.5 and
-- Travel 1. A category is never removed, only retired, and Normal stays live.
--
-- Rates are only ever added (rule 1): a person's rate, the site's default
-- and its default guest rate, each from a day in the site's time zone that is
-- never before today there. The newest row for a day wins; a null rate ends
-- an earlier one.
--
-- Time entries never change, so their cost lives beside them: one add-only
-- row per entry when it is recorded, with the rate (starts and time added by
-- hand) and the category and multiplier (stops and time added by hand) in
-- force when the work was done, by the device's time or Hum's receipt when
-- that is earlier (rule 3). A Supervisor's correction is a new row that
-- replaces the newest one with a reason; the original stays (rule 8).

CREATE FUNCTION hum_default_time_categories() RETURNS jsonb
LANGUAGE sql IMMUTABLE AS $$
  SELECT '[
    {"key": "normal", "name": "Normal", "multiplier": "1", "retired_at": null, "retired_by": null},
    {"key": "overtime", "name": "Overtime", "multiplier": "1.5", "retired_at": null, "retired_by": null},
    {"key": "travel", "name": "Travel", "multiplier": "1", "retired_at": null, "retired_by": null}
  ]'::jsonb
$$;

-- A multiplier is a decimal text above 0 and at most 10, two places at most.
CREATE FUNCTION hum_time_multiplier_ok(value jsonb) RETURNS boolean
LANGUAGE sql IMMUTABLE AS $$
  SELECT coalesce(jsonb_typeof(value) = 'string'
    AND (value #>> '{}') ~ '^[0-9]{1,2}(\.[0-9]{1,2})?$'
    AND CASE WHEN (value #>> '{}') ~ '^[0-9]{1,2}(\.[0-9]{1,2})?$'
          THEN (value #>> '{}')::numeric > 0 AND (value #>> '{}')::numeric <= 10
          ELSE false END, false)
$$;

CREATE FUNCTION hum_time_categories_ok(list jsonb) RETURNS boolean
LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE
  item jsonb;
  name text;
BEGIN
  IF jsonb_typeof(list) IS DISTINCT FROM 'array'
     OR jsonb_array_length(list) NOT BETWEEN 1 AND 100 THEN
    RETURN false;
  END IF;
  FOR item IN SELECT * FROM jsonb_array_elements(list) LOOP
    IF jsonb_typeof(item) IS DISTINCT FROM 'object'
       OR (SELECT array_agg(k ORDER BY k) FROM jsonb_object_keys(item) k)
          IS DISTINCT FROM ARRAY['key', 'multiplier', 'name', 'retired_at', 'retired_by']
       OR jsonb_typeof(item -> 'key') IS DISTINCT FROM 'string'
       OR (item ->> 'key') !~ '^[a-z0-9][a-z0-9_-]{0,39}$'
       OR jsonb_typeof(item -> 'name') IS DISTINCT FROM 'string'
       OR NOT hum_time_multiplier_ok(item -> 'multiplier')
       OR jsonb_typeof(item -> 'retired_at') NOT IN ('string', 'null')
       OR jsonb_typeof(item -> 'retired_by') NOT IN ('string', 'null')
       OR (jsonb_typeof(item -> 'retired_at') = 'null')
          <> (jsonb_typeof(item -> 'retired_by') = 'null') THEN
      RETURN false;
    END IF;
    name := item ->> 'name';
    IF name <> btrim(name,
         U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF')
       OR length(name) NOT BETWEEN 1 AND 120 THEN
      RETURN false;
    END IF;
  END LOOP;
  RETURN (SELECT count(DISTINCT v ->> 'key') FROM jsonb_array_elements(list) v)
           = jsonb_array_length(list)
    AND (SELECT count(DISTINCT lower(v ->> 'name')) FROM jsonb_array_elements(list) v
         WHERE jsonb_typeof(v -> 'retired_at') = 'null')
        = (SELECT count(*) FROM jsonb_array_elements(list) v
           WHERE jsonb_typeof(v -> 'retired_at') = 'null')
    -- Normal is the default (rule 2), so it is always there to pick.
    AND EXISTS (SELECT 1 FROM jsonb_array_elements(list) v
                WHERE v ->> 'key' = 'normal' AND jsonb_typeof(v -> 'retired_at') = 'null');
END;
$$;

CREATE TABLE site_labour_setting (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  site_id uuid NOT NULL REFERENCES site (id),
  -- The site's Admin opened labour cost to everyone who reads the site (rule 7).
  labour_cost_open boolean NOT NULL DEFAULT false,
  -- In the order people see them.
  categories jsonb NOT NULL CHECK (hum_time_categories_ok(categories)),
  -- Catalog keys of starter names no one renamed (see 0047).
  name_keys jsonb NOT NULL DEFAULT '{}',
  version integer NOT NULL DEFAULT 1,
  field_versions jsonb NOT NULL DEFAULT '{}'::jsonb,
  sync_seq bigint NOT NULL DEFAULT 0,
  sync_txid xid8 NOT NULL DEFAULT pg_current_xact_id(),
  deleted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by text NOT NULL DEFAULT ''
);
CREATE UNIQUE INDEX site_labour_setting_once ON site_labour_setting (site_id)
  WHERE deleted_at IS NULL;
CREATE INDEX site_labour_setting_site_sync_idx ON site_labour_setting (site_id, sync_seq);

-- Every category the list had (the defaults, for the first row) stays.
CREATE FUNCTION hum_site_labour_setting_rules() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  before jsonb := CASE WHEN TG_OP = 'INSERT' THEN hum_default_time_categories()
                       ELSE OLD.categories END;
BEGIN
  IF TG_OP = 'UPDATE' AND (NEW.site_id IS DISTINCT FROM OLD.site_id
                           OR NEW.deleted_at IS NOT NULL) THEN
    RAISE EXCEPTION 'time_category_kept';
  END IF;
  IF EXISTS (
    SELECT 1 FROM jsonb_array_elements(before) b
    WHERE NOT EXISTS (SELECT 1 FROM jsonb_array_elements(NEW.categories) n
                      WHERE n ->> 'key' = b ->> 'key')) THEN
    RAISE EXCEPTION 'time_category_kept';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER hum_a_site_labour_setting_rules BEFORE INSERT OR UPDATE ON site_labour_setting
  FOR EACH ROW EXECUTE FUNCTION hum_site_labour_setting_rules();

-- A starter name keeps its catalog key until an Admin renames it, as hold
-- reasons do (0047): the server lists edited names in
-- `hum.edited_starter_names` when a reader saw them translated.
CREATE FUNCTION hum_time_category_name_keys() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  edited jsonb := nullif(current_setting('hum.edited_starter_names', true), '')::jsonb;
BEGIN
  SELECT coalesce(jsonb_object_agg(s.key, s.message), '{}') INTO NEW.name_keys
  FROM (VALUES
    ('normal', 'Normal', 'session.labour-cost.DEFAULT_TIME_CATEGORIES.normal'),
    ('overtime', 'Overtime', 'session.labour-cost.DEFAULT_TIME_CATEGORIES.overtime'),
    ('travel', 'Travel', 'session.labour-cost.DEFAULT_TIME_CATEGORIES.travel')
  ) s(key, original, message)
  WHERE EXISTS (SELECT 1 FROM jsonb_array_elements(NEW.categories) v
                WHERE v ->> 'key' = s.key AND v ->> 'name' = s.original)
    AND (TG_OP = 'INSERT' OR OLD.name_keys ? s.key)
    AND NOT coalesce(edited ? s.key, false);
  IF edited IS NOT NULL THEN
    PERFORM set_config('hum.edited_starter_names', '', true);
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER hum_b_starter_keys BEFORE INSERT OR UPDATE ON site_labour_setting
  FOR EACH ROW EXECUTE FUNCTION hum_time_category_name_keys();
SELECT hum_attach_record_table('site_labour_setting');

-- A site's categories now: its row, or rule 2's.
CREATE FUNCTION hum_time_categories_at(site uuid) RETURNS jsonb
LANGUAGE sql STABLE AS $$
  SELECT coalesce(
    (SELECT s.categories FROM site_labour_setting s
     WHERE s.site_id = site AND s.deleted_at IS NULL),
    hum_default_time_categories())
$$;

-- Each multiplier a site saved, from when it was saved: cost reads the one
-- in force when the work was done (rule 3), whatever changed since.
CREATE TABLE time_category_multiplier (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  site_id uuid NOT NULL REFERENCES site (id),
  category_key text NOT NULL,
  multiplier numeric(4, 2) NOT NULL CHECK (multiplier > 0 AND multiplier <= 10),
  sync_seq bigint NOT NULL DEFAULT nextval('hum_sync_seq'),
  sync_txid xid8 NOT NULL DEFAULT pg_current_xact_id(),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  created_by text NOT NULL DEFAULT hum_current_actor()
);
CREATE INDEX time_category_multiplier_site_sync_idx ON time_category_multiplier (site_id, sync_seq);
CREATE INDEX time_category_multiplier_key_idx
  ON time_category_multiplier (site_id, category_key, created_at);
CREATE TRIGGER hum_add_only_no_change
  BEFORE UPDATE OR DELETE ON time_category_multiplier
  FOR EACH ROW EXECUTE FUNCTION hum_add_only_no_change();
CREATE TRIGGER hum_add_only_no_truncate
  BEFORE TRUNCATE ON time_category_multiplier
  FOR EACH STATEMENT EXECUTE FUNCTION hum_add_only_no_change();
CREATE TRIGGER hum_add_only_stamp BEFORE INSERT ON time_category_multiplier
  FOR EACH ROW EXECUTE FUNCTION hum_add_only_stamp();

CREATE FUNCTION hum_time_multiplier_history() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO time_category_multiplier (site_id, category_key, multiplier)
  SELECT NEW.site_id, n ->> 'key', (n ->> 'multiplier')::numeric
  FROM jsonb_array_elements(NEW.categories) n
  WHERE TG_OP = 'INSERT' OR NOT EXISTS (
    SELECT 1 FROM jsonb_array_elements(OLD.categories) o
    WHERE o ->> 'key' = n ->> 'key'
      AND (o ->> 'multiplier')::numeric = (n ->> 'multiplier')::numeric);
  RETURN NULL;
END;
$$;
CREATE TRIGGER hum_z_time_multiplier_history AFTER INSERT OR UPDATE ON site_labour_setting
  FOR EACH ROW EXECUTE FUNCTION hum_time_multiplier_history();

-- The multiplier in force at a time: the last one saved by then, else the
-- default's, else (a category added later) the first one saved.
CREATE FUNCTION hum_time_multiplier_at(site uuid, category text, worked timestamptz)
RETURNS numeric LANGUAGE sql STABLE AS $$
  SELECT coalesce(
    (SELECT m.multiplier FROM time_category_multiplier m
     WHERE m.site_id = site AND m.category_key = category AND m.created_at <= worked
     ORDER BY m.created_at DESC, m.sync_seq DESC LIMIT 1),
    (SELECT (d ->> 'multiplier')::numeric
     FROM jsonb_array_elements(hum_default_time_categories()) d
     WHERE d ->> 'key' = category),
    (SELECT m.multiplier FROM time_category_multiplier m
     WHERE m.site_id = site AND m.category_key = category
     ORDER BY m.created_at, m.sync_seq LIMIT 1))
$$;

CREATE FUNCTION hum_time_category_live(site uuid, category text) RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT EXISTS (SELECT 1 FROM jsonb_array_elements(hum_time_categories_at(site)) v
                 WHERE v ->> 'key' = category AND jsonb_typeof(v -> 'retired_at') = 'null')
$$;

CREATE TABLE labour_rate (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  site_id uuid NOT NULL REFERENCES site (id),
  -- A person's rate (staff or guest), the site's default, or its default guest rate.
  kind text NOT NULL CHECK (kind IN ('person', 'site_default', 'guest_default')),
  person_id uuid REFERENCES person (id),
  CHECK ((kind = 'person') = (person_id IS NOT NULL)),
  -- An hourly rate in the site's currency; null ends an earlier one from this day.
  rate numeric(12, 2) CHECK (rate >= 0),
  -- A day in the site's time zone, never before today there.
  effective_from date NOT NULL,
  set_by_name text NOT NULL DEFAULT '',
  sync_seq bigint NOT NULL DEFAULT nextval('hum_sync_seq'),
  sync_txid xid8 NOT NULL DEFAULT pg_current_xact_id(),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  created_by text NOT NULL DEFAULT hum_current_actor()
);
CREATE INDEX labour_rate_site_sync_idx ON labour_rate (site_id, sync_seq);
CREATE INDEX labour_rate_lookup_idx ON labour_rate (site_id, kind, person_id, effective_from);
CREATE TRIGGER hum_add_only_no_change
  BEFORE UPDATE OR DELETE ON labour_rate
  FOR EACH ROW EXECUTE FUNCTION hum_add_only_no_change();
CREATE TRIGGER hum_add_only_no_truncate
  BEFORE TRUNCATE ON labour_rate
  FOR EACH STATEMENT EXECUTE FUNCTION hum_add_only_no_change();
CREATE TRIGGER hum_add_only_stamp BEFORE INSERT ON labour_rate
  FOR EACH ROW EXECUTE FUNCTION hum_add_only_stamp();

CREATE FUNCTION hum_labour_rate_rules() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  zone text;
BEGIN
  SELECT s.time_zone INTO zone FROM site s WHERE s.id = NEW.site_id AND s.deleted_at IS NULL;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'labour_rate_invalid';
  END IF;
  -- Rule 1: an Admin sets rates.
  IF nullif(current_setting('hum.actor_role', true), '') IS DISTINCT FROM 'Admin' THEN
    RAISE EXCEPTION 'labour_rate_role_refused';
  END IF;
  IF NEW.effective_from < (clock_timestamp() AT TIME ZONE zone)::date THEN
    RAISE EXCEPTION 'labour_rate_backdated';
  END IF;
  -- A person who belongs to the site, or a guest invited to it (rule 4).
  IF NEW.kind = 'person' AND NOT EXISTS (
       SELECT 1 FROM site_member m
       WHERE m.site_id = NEW.site_id AND m.person_id = NEW.person_id::text
         AND m.deleted_at IS NULL)
     AND NOT EXISTS (
       SELECT 1 FROM site_guest g
       WHERE g.site_id = NEW.site_id AND g.person_id = NEW.person_id
         AND g.deleted_at IS NULL) THEN
    RAISE EXCEPTION 'labour_rate_person_invalid';
  END IF;
  NEW.set_by_name := hum_actor_name(hum_current_actor());
  RETURN NEW;
END;
$$;
CREATE TRIGGER hum_a_labour_rate_rules BEFORE INSERT ON labour_rate
  FOR EACH ROW EXECUTE FUNCTION hum_labour_rate_rules();

-- The rate a person's time costs at a time (rules 1 and 4): their own,
-- else the site's default (a guest's: the default guest rate, never the
-- staff default), else zero, flagged 'none'.
CREATE FUNCTION hum_labour_rate_at(for_site uuid, for_person uuid, worked timestamptz,
  OUT rate numeric, OUT source text)
LANGUAGE plpgsql STABLE AS $$
DECLARE
  day date;
  guest boolean := hum_is_guest(for_person::text);
  found_rate numeric;
BEGIN
  SELECT (worked AT TIME ZONE s.time_zone)::date INTO day FROM site s WHERE s.id = for_site;
  SELECT r.rate INTO found_rate FROM labour_rate r
  WHERE r.site_id = for_site AND r.kind = 'person' AND r.person_id = for_person
    AND r.effective_from <= day
  ORDER BY r.effective_from DESC, r.sync_seq DESC LIMIT 1;
  IF found_rate IS NOT NULL THEN
    rate := found_rate;
    source := CASE WHEN guest THEN 'guest' ELSE 'person' END;
    RETURN;
  END IF;
  SELECT r.rate INTO found_rate FROM labour_rate r
  WHERE r.site_id = for_site
    AND r.kind = CASE WHEN guest THEN 'guest_default' ELSE 'site_default' END
    AND r.effective_from <= day
  ORDER BY r.effective_from DESC, r.sync_seq DESC LIMIT 1;
  IF found_rate IS NOT NULL THEN
    rate := found_rate;
    source := CASE WHEN guest THEN 'guest_default' ELSE 'site_default' END;
    RETURN;
  END IF;
  rate := 0;
  source := 'none';
END;
$$;

CREATE TABLE work_order_time_cost (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  site_id uuid NOT NULL REFERENCES site (id),
  work_order_id uuid NOT NULL REFERENCES work_order (id),
  time_id uuid NOT NULL REFERENCES work_order_time (id),
  person_id uuid NOT NULL REFERENCES person (id),
  kind text NOT NULL CHECK (kind IN ('recorded', 'corrected')),
  -- When the work was done: the device's time, or Hum's receipt if earlier.
  worked_at timestamptz NOT NULL,
  -- A start's and a stretch added by hand's: the rate in force then.
  rate numeric(12, 2) CHECK (rate >= 0),
  rate_source text CHECK (rate_source IN ('person', 'guest', 'site_default', 'guest_default', 'none')),
  CHECK ((rate IS NULL) = (rate_source IS NULL)),
  -- A stop's and a stretch added by hand's: the category and its multiplier then.
  category_key text,
  multiplier numeric(4, 2) CHECK (multiplier > 0),
  CHECK ((category_key IS NULL) = (multiplier IS NULL)),
  -- A correction replaces the newest row for its entry, with a reason (rule 8).
  replaces_id uuid REFERENCES work_order_time_cost (id),
  reason text CHECK (
    reason = btrim(reason,
      U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF')
    AND length(reason) BETWEEN 1 AND 500
  ),
  CHECK ((kind = 'corrected') = (replaces_id IS NOT NULL)
     AND (kind = 'corrected') = (reason IS NOT NULL)),
  actor_name text NOT NULL DEFAULT '',
  sync_seq bigint NOT NULL DEFAULT nextval('hum_sync_seq'),
  sync_txid xid8 NOT NULL DEFAULT pg_current_xact_id(),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  created_by text NOT NULL DEFAULT hum_current_actor()
);
CREATE INDEX work_order_time_cost_site_sync_idx ON work_order_time_cost (site_id, sync_seq);
CREATE INDEX work_order_time_cost_work_order_idx ON work_order_time_cost (work_order_id);
CREATE UNIQUE INDEX work_order_time_cost_recorded ON work_order_time_cost (time_id)
  WHERE kind = 'recorded';
-- One correction per row: the first to reach Hum stands.
CREATE UNIQUE INDEX work_order_time_cost_replaces ON work_order_time_cost (replaces_id)
  WHERE replaces_id IS NOT NULL;
CREATE TRIGGER hum_add_only_no_change
  BEFORE UPDATE OR DELETE ON work_order_time_cost
  FOR EACH ROW EXECUTE FUNCTION hum_add_only_no_change();
CREATE TRIGGER hum_add_only_no_truncate
  BEFORE TRUNCATE ON work_order_time_cost
  FOR EACH STATEMENT EXECUTE FUNCTION hum_add_only_no_change();
CREATE TRIGGER hum_add_only_stamp BEFORE INSERT ON work_order_time_cost
  FOR EACH ROW EXECUTE FUNCTION hum_add_only_stamp();

-- Every field comes from the time entry and the site's settings, whatever
-- the writer sent. Only the entry's own transaction records it; only a
-- person acting as Supervisor corrects it.
CREATE FUNCTION hum_work_order_time_cost_rules() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  actor text := hum_current_actor();
  t work_order_time%ROWTYPE;
  prior work_order_time_cost%ROWTYPE;
  picked text;
  priced record;
BEGIN
  IF NEW.kind = 'recorded' THEN
    SELECT * INTO t FROM work_order_time WHERE id = NEW.time_id;
    IF NOT FOUND OR (t.sync_txid <> pg_current_xact_id() AND actor <> 'system:migration') THEN
      RAISE EXCEPTION 'work_order_time_cost_invalid';
    END IF;
    NEW.replaces_id := NULL;
    NEW.reason := NULL;
    NEW.worked_at := least(coalesce(t.started_at, t.ended_at), t.created_at);
    IF t.kind IN ('start', 'manual') THEN
      SELECT * INTO priced FROM hum_labour_rate_at(t.site_id, t.person_id, NEW.worked_at);
      NEW.rate := priced.rate;
      NEW.rate_source := priced.source;
    ELSE
      NEW.rate := NULL;
      NEW.rate_source := NULL;
    END IF;
    IF t.kind IN ('stop', 'manual') THEN
      -- The person picks the category of their own time; any other stop
      -- (a hold's, Complete's) is Normal until a Supervisor corrects it.
      picked := nullif(current_setting('hum.time_category', true), '');
      IF picked IS NOT NULL THEN
        PERFORM set_config('hum.time_category', '', true);
      END IF;
      IF picked IS NULL OR t.person_id::text <> t.created_by THEN
        picked := 'normal';
      END IF;
      IF NOT hum_time_category_live(t.site_id, picked) THEN
        RAISE EXCEPTION 'work_order_time_category_invalid';
      END IF;
      NEW.category_key := picked;
      NEW.multiplier := hum_time_multiplier_at(t.site_id, picked, NEW.worked_at);
    ELSE
      NEW.category_key := NULL;
      NEW.multiplier := NULL;
    END IF;
  ELSE
    SELECT * INTO prior FROM work_order_time_cost WHERE id = NEW.replaces_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'work_order_time_cost_invalid';
    END IF;
    IF actor !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
       OR nullif(current_setting('hum.actor_role', true), '') IS DISTINCT FROM 'Supervisor' THEN
      RAISE EXCEPTION 'time_category_role_refused';
    END IF;
    IF prior.category_key IS NULL THEN
      RAISE EXCEPTION 'time_category_not_correctable';
    END IF;
    IF NEW.category_key IS NULL THEN
      RAISE EXCEPTION 'work_order_time_category_invalid';
    END IF;
    IF EXISTS (SELECT 1 FROM work_order_time_cost c WHERE c.replaces_id = prior.id) THEN
      RAISE EXCEPTION 'time_category_changed';
    END IF;
    IF NOT hum_time_category_live(prior.site_id, NEW.category_key) THEN
      RAISE EXCEPTION 'work_order_time_category_invalid';
    END IF;
    IF NEW.category_key = prior.category_key THEN
      RAISE EXCEPTION 'time_category_unchanged';
    END IF;
    SELECT * INTO t FROM work_order_time WHERE id = prior.time_id;
    -- The rate in force when the work was done, the new category's multiplier then.
    NEW.worked_at := prior.worked_at;
    NEW.rate := prior.rate;
    NEW.rate_source := prior.rate_source;
    NEW.multiplier := hum_time_multiplier_at(prior.site_id, NEW.category_key, prior.worked_at);
  END IF;
  NEW.site_id := t.site_id;
  NEW.work_order_id := t.work_order_id;
  NEW.time_id := t.id;
  NEW.person_id := t.person_id;
  NEW.actor_name := hum_actor_name(actor);
  RETURN NEW;
END;
$$;
CREATE TRIGGER hum_a_work_order_time_cost_rules BEFORE INSERT ON work_order_time_cost
  FOR EACH ROW EXECUTE FUNCTION hum_work_order_time_cost_rules();

-- Time recorded before this migration: no rate existed, so it costs zero,
-- flagged, and its category is Normal.
SELECT set_config('hum.actor', 'system:migration', true);
INSERT INTO work_order_time_cost (time_id, kind)
SELECT id, 'recorded' FROM work_order_time ORDER BY created_at, id;

CREATE FUNCTION hum_work_order_time_record_cost() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO work_order_time_cost (time_id, kind) VALUES (NEW.id, 'recorded');
  RETURN NULL;
END;
$$;
CREATE TRIGGER hum_z_work_order_time_cost AFTER INSERT ON work_order_time
  FOR EACH ROW EXECUTE FUNCTION hum_work_order_time_record_cost();
