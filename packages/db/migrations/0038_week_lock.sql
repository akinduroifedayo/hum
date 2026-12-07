-- Locked weeks (#175; WO rules 17 and 18). A Planner locks a site's week,
-- which keeps a baseline of the work scheduled in it then. Compliance and
-- Break-in work are reported against the latest baseline. Plan changes stay
-- allowed and each one that touches a locked week is recorded. Nothing here
-- refuses, blocks or routes any other write: a locked week never makes an
-- offline entry late.

-- What a week's plan held when it was locked. Never changes: relocking makes
-- a new one, and the old one stays.
CREATE TABLE planner_week_baseline (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  site_id uuid NOT NULL REFERENCES site (id),
  week_start date NOT NULL CHECK (extract(isodow FROM week_start) = 1),
  -- One entry per work order scheduled in the week and not Cancelled:
  -- { work_order_id, code, title, day, shift_id, crew_id, lead_id, hours }.
  entries jsonb NOT NULL CHECK (jsonb_typeof(entries) = 'array'),
  locked_by_name text NOT NULL,
  sync_seq bigint NOT NULL DEFAULT nextval('hum_sync_seq'),
  sync_txid xid8 NOT NULL DEFAULT pg_current_xact_id(),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  created_by text NOT NULL DEFAULT hum_current_actor()
);
CREATE INDEX planner_week_baseline_site_sync_idx ON planner_week_baseline (site_id, sync_seq);
CREATE TRIGGER hum_add_only_no_change
  BEFORE UPDATE OR DELETE ON planner_week_baseline
  FOR EACH ROW EXECUTE FUNCTION hum_add_only_no_change();
CREATE TRIGGER hum_add_only_no_truncate
  BEFORE TRUNCATE ON planner_week_baseline
  FOR EACH STATEMENT EXECUTE FUNCTION hum_add_only_no_change();
CREATE TRIGGER hum_add_only_stamp BEFORE INSERT ON planner_week_baseline
  FOR EACH ROW EXECUTE FUNCTION hum_add_only_stamp();

-- The entries are read here from the site's work orders, whatever the
-- writer sent, so every baseline is what the plan held when it was written.
CREATE FUNCTION hum_planner_week_baseline_fill() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  NEW.locked_by_name := hum_actor_name(hum_current_actor());
  NEW.entries := coalesce((
    SELECT jsonb_agg(jsonb_build_object(
      'work_order_id', w.id, 'code', w.code, 'title', w.title,
      'day', w.scheduled_day::text, 'shift_id', w.scheduled_shift_id,
      'crew_id', w.crew_id, 'lead_id', w.lead_id, 'hours', w.estimated_hours)
      ORDER BY w.scheduled_day, w.code)
    FROM work_order w
    WHERE w.site_id = NEW.site_id AND w.status <> 'cancelled'
      AND w.scheduled_day BETWEEN NEW.week_start AND NEW.week_start + 6), '[]'::jsonb);
  RETURN NEW;
END;
$$;

CREATE TRIGGER hum_a_planner_week_baseline_fill BEFORE INSERT ON planner_week_baseline
  FOR EACH ROW EXECUTE FUNCTION hum_planner_week_baseline_fill();

-- A site's week once it was first locked: locked now or not, its latest
-- baseline, and who locked or unlocked it last.
CREATE TABLE planner_week (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  site_id uuid NOT NULL REFERENCES site (id),
  week_start date NOT NULL CHECK (extract(isodow FROM week_start) = 1),
  locked boolean NOT NULL,
  baseline_id uuid NOT NULL REFERENCES planner_week_baseline (id),
  locked_at timestamptz NOT NULL,
  locked_by text NOT NULL,
  locked_by_name text NOT NULL,
  unlocked_at timestamptz,
  unlocked_by text,
  unlocked_by_name text,
  unlock_reason text CHECK (
    unlock_reason = btrim(unlock_reason,
      U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF')
    AND length(unlock_reason) BETWEEN 1 AND 500
  ),
  CONSTRAINT planner_week_unlock CHECK (
    (NOT locked) = (unlocked_at IS NOT NULL) AND (NOT locked) = (unlocked_by IS NOT NULL)
    AND (NOT locked) = (unlocked_by_name IS NOT NULL)
    AND (NOT locked) = (unlock_reason IS NOT NULL)),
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
CREATE UNIQUE INDEX planner_week_once ON planner_week (site_id, week_start);
CREATE INDEX planner_week_site_sync_idx ON planner_week (site_id, sync_seq);

-- A week row starts at its first lock and changes only by locking or
-- unlocking. Each lock points at a new baseline of the same week; an unlock
-- keeps it. Who and when are stamped from the actor.
CREATE FUNCTION hum_planner_week_rules() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  actor text := hum_current_actor();
  stamp timestamptz := clock_timestamp();
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF (NEW.site_id, NEW.week_start) IS DISTINCT FROM (OLD.site_id, OLD.week_start)
       OR NEW.deleted_at IS NOT NULL THEN
      RAISE EXCEPTION 'planner_week_kept';
    END IF;
    IF NEW.locked = OLD.locked THEN
      RAISE EXCEPTION 'planner_week_unchanged';
    END IF;
  ELSIF NOT NEW.locked THEN
    RAISE EXCEPTION 'planner_week_starts_locked';
  END IF;
  IF NEW.locked THEN
    IF (TG_OP = 'UPDATE' AND NEW.baseline_id IS NOT DISTINCT FROM OLD.baseline_id)
       OR NOT EXISTS (SELECT 1 FROM planner_week_baseline b
                      WHERE b.id = NEW.baseline_id AND b.site_id = NEW.site_id
                        AND b.week_start = NEW.week_start) THEN
      RAISE EXCEPTION 'planner_week_baseline_invalid';
    END IF;
    NEW.locked_at := stamp;
    NEW.locked_by := actor;
    NEW.locked_by_name := hum_actor_name(actor);
    NEW.unlocked_at := NULL;
    NEW.unlocked_by := NULL;
    NEW.unlocked_by_name := NULL;
    NEW.unlock_reason := NULL;
  ELSE
    IF NEW.baseline_id IS DISTINCT FROM OLD.baseline_id THEN
      RAISE EXCEPTION 'planner_week_baseline_invalid';
    END IF;
    NEW.locked_at := OLD.locked_at;
    NEW.locked_by := OLD.locked_by;
    NEW.locked_by_name := OLD.locked_by_name;
    NEW.unlocked_at := stamp;
    NEW.unlocked_by := actor;
    NEW.unlocked_by_name := hum_actor_name(actor);
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER hum_a_planner_week_rules BEFORE INSERT OR UPDATE ON planner_week
  FOR EACH ROW EXECUTE FUNCTION hum_planner_week_rules();
SELECT hum_attach_record_table('planner_week');

-- One row per locked week a work order's placement change touches: its day,
-- shift, crew or lead, before and after. A move between two locked weeks
-- writes one row for each.
CREATE TABLE planner_week_change (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  site_id uuid NOT NULL REFERENCES site (id),
  week_start date NOT NULL CHECK (extract(isodow FROM week_start) = 1),
  work_order_id uuid NOT NULL REFERENCES work_order (id),
  from_day date,
  from_shift_id uuid,
  from_crew_id uuid,
  from_lead_id uuid,
  to_day date,
  to_shift_id uuid,
  to_crew_id uuid,
  to_lead_id uuid,
  reason text CHECK (length(reason) BETWEEN 1 AND 500),
  actor_name text NOT NULL,
  made_at timestamptz,
  made_offline boolean NOT NULL DEFAULT false,
  sync_seq bigint NOT NULL DEFAULT nextval('hum_sync_seq'),
  sync_txid xid8 NOT NULL DEFAULT pg_current_xact_id(),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  created_by text NOT NULL DEFAULT hum_current_actor()
);
CREATE INDEX planner_week_change_site_sync_idx ON planner_week_change (site_id, sync_seq);
CREATE INDEX planner_week_change_week_idx ON planner_week_change (site_id, week_start, created_at);
CREATE TRIGGER hum_add_only_no_change
  BEFORE UPDATE OR DELETE ON planner_week_change
  FOR EACH ROW EXECUTE FUNCTION hum_add_only_no_change();
CREATE TRIGGER hum_add_only_no_truncate
  BEFORE TRUNCATE ON planner_week_change
  FOR EACH STATEMENT EXECUTE FUNCTION hum_add_only_no_change();
CREATE TRIGGER hum_add_only_stamp BEFORE INSERT ON planner_week_change
  FOR EACH ROW EXECUTE FUNCTION hum_add_only_stamp();

CREATE FUNCTION hum_planner_week_key(site uuid, week date) RETURNS bigint
LANGUAGE sql IMMUTABLE AS $$
  SELECT hashtextextended('week:' || site::text || ':' || week::text, 0)
$$;

-- A placement change takes each week's lock shared, the lock that locking a
-- week takes alone, so a change and a lock of its week are ordered: the
-- change is in the baseline, or recorded against it, never neither.
CREATE FUNCTION hum_planner_week_change() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  actor text := hum_current_actor();
  made text := nullif(current_setting('hum.made_at', true), '');
  given text := nullif(current_setting('hum.reason', true), '');
  offline boolean := coalesce(nullif(current_setting('hum.made_offline', true), '')::boolean, false);
  was_day date := CASE WHEN TG_OP = 'UPDATE' THEN OLD.scheduled_day END;
  weeks date[];
  week date;
BEGIN
  IF TG_OP = 'UPDATE'
     AND (NEW.scheduled_day, NEW.scheduled_shift_id, NEW.crew_id, NEW.lead_id)
         IS NOT DISTINCT FROM
         (OLD.scheduled_day, OLD.scheduled_shift_id, OLD.crew_id, OLD.lead_id) THEN
    RETURN NULL;
  END IF;
  weeks := ARRAY(SELECT DISTINCT d - (extract(isodow FROM d)::int - 1)
                 FROM unnest(ARRAY[was_day, NEW.scheduled_day]) d
                 WHERE d IS NOT NULL ORDER BY 1);
  FOREACH week IN ARRAY weeks LOOP
    PERFORM pg_advisory_xact_lock_shared(hum_planner_week_key(NEW.site_id, week));
  END LOOP;
  INSERT INTO planner_week_change (site_id, week_start, work_order_id,
    from_day, from_shift_id, from_crew_id, from_lead_id,
    to_day, to_shift_id, to_crew_id, to_lead_id,
    reason, actor_name, made_at, made_offline)
  SELECT NEW.site_id, w.week_start, NEW.id,
    was_day,
    CASE WHEN TG_OP = 'UPDATE' THEN OLD.scheduled_shift_id END,
    CASE WHEN TG_OP = 'UPDATE' THEN OLD.crew_id END,
    CASE WHEN TG_OP = 'UPDATE' THEN OLD.lead_id END,
    NEW.scheduled_day, NEW.scheduled_shift_id, NEW.crew_id, NEW.lead_id,
    given, hum_actor_name(actor), made::timestamptz, offline
  FROM planner_week w
  WHERE w.site_id = NEW.site_id AND w.locked AND w.week_start = ANY (weeks)
  ORDER BY w.week_start;
  RETURN NULL;
END;
$$;

CREATE TRIGGER hum_planner_week_change
  AFTER INSERT OR UPDATE OF scheduled_day, scheduled_shift_id, crew_id, lead_id ON work_order
  FOR EACH ROW EXECUTE FUNCTION hum_planner_week_change();
