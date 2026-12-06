-- Crews, shifts, assignment and scheduling (#157; Sites rule 10, WO rules 7
-- and 8). A site keeps its own shifts (weekly days, or a repeating on/off
-- cycle counted from the day it takes effect) and crews. A work order gets
-- one lead, other technicians and a crew, and a day and shift with an
-- optional exact start time. Nothing here is removed: a shift or crew is
-- archived and can be restored.

CREATE TABLE site_shift (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  site_id uuid NOT NULL REFERENCES site (id),
  name text NOT NULL CHECK (
    name = btrim(name,
      U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF')
    AND length(name) BETWEEN 1 AND 80
  ),
  start_time text NOT NULL CHECK (start_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  -- Earlier than the start: the shift ends the next day.
  end_time text NOT NULL CHECK (end_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  CHECK (end_time <> start_time),
  rotation_kind text NOT NULL DEFAULT 'weekly' CHECK (rotation_kind IN ('weekly', 'cycle')),
  -- ISO days, 1 Monday to 7 Sunday, for a weekly shift.
  days_of_week smallint[],
  -- One entry per day from effective_on, repeating: true works, false is off.
  cycle_pattern boolean[],
  effective_on date NOT NULL,
  archived_at timestamptz,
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
CREATE UNIQUE INDEX site_shift_name_idx ON site_shift (site_id, lower(name))
  WHERE deleted_at IS NULL;
CREATE INDEX site_shift_site_sync_idx ON site_shift (site_id, sync_seq);

CREATE FUNCTION hum_site_shift_rules() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND (NEW.site_id IS DISTINCT FROM OLD.site_id
                           OR NEW.deleted_at IS NOT NULL) THEN
    RAISE EXCEPTION 'site_shift_kept';
  END IF;
  IF NEW.rotation_kind = 'weekly' THEN
    IF NEW.cycle_pattern IS NOT NULL OR NEW.days_of_week IS NULL
       OR cardinality(NEW.days_of_week) = 0
       OR array_position(NEW.days_of_week, NULL) IS NOT NULL
       OR EXISTS (SELECT 1 FROM unnest(NEW.days_of_week) d WHERE d NOT BETWEEN 1 AND 7)
       OR NEW.days_of_week <> ARRAY(SELECT DISTINCT d FROM unnest(NEW.days_of_week) d ORDER BY d) THEN
      RAISE EXCEPTION 'site_shift_days_invalid';
    END IF;
  ELSE
    IF NEW.days_of_week IS NOT NULL OR NEW.cycle_pattern IS NULL
       OR cardinality(NEW.cycle_pattern) NOT BETWEEN 2 AND 28
       OR array_position(NEW.cycle_pattern, NULL) IS NOT NULL
       OR array_position(NEW.cycle_pattern, true) IS NULL THEN
      RAISE EXCEPTION 'site_shift_cycle_invalid';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER hum_a_site_shift_rules BEFORE INSERT OR UPDATE ON site_shift
  FOR EACH ROW EXECUTE FUNCTION hum_site_shift_rules();
SELECT hum_attach_record_table('site_shift');

-- Whether a shift works on a day: from the day it takes effect, on its
-- weekdays, or on the "on" days of its cycle counted from that day.
CREATE FUNCTION hum_shift_works_on(s site_shift, d date) RETURNS boolean
LANGUAGE sql IMMUTABLE AS $$
  SELECT d >= s.effective_on AND CASE s.rotation_kind
    WHEN 'weekly' THEN extract(isodow FROM d)::smallint = ANY (s.days_of_week)
    ELSE s.cycle_pattern[((d - s.effective_on) % cardinality(s.cycle_pattern)) + 1]
  END
$$;

-- Someone who can be given work at a site: a live member there whose roles
-- may start and complete work, whose access hasn't ended.
CREATE FUNCTION hum_site_worker(site uuid, who text) RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT EXISTS (
    SELECT 1 FROM site_member m JOIN person p ON p.id::text = m.person_id
    WHERE m.site_id = site AND m.person_id = who AND m.deleted_at IS NULL
      AND m.roles && ARRAY['Technician', 'Team lead', 'Planner', 'Supervisor']
      AND p.deleted_at IS NULL AND p.access_ended_at IS NULL)
$$;

-- A list of people's ids: a JSON array of distinct uuids.
CREATE FUNCTION hum_person_list_ok(ids jsonb) RETURNS boolean
LANGUAGE sql IMMUTABLE AS $$
  SELECT jsonb_typeof(ids) = 'array'
    AND NOT EXISTS (
      SELECT 1 FROM jsonb_array_elements(ids) v
      WHERE jsonb_typeof(v) <> 'string'
         OR (v #>> '{}') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$')
    AND (SELECT count(DISTINCT v) FROM jsonb_array_elements_text(ids) v) = jsonb_array_length(ids)
$$;

CREATE TABLE site_crew (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  site_id uuid NOT NULL REFERENCES site (id),
  name text NOT NULL CHECK (
    name = btrim(name,
      U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF')
    AND length(name) BETWEEN 1 AND 80
  ),
  shift_id uuid REFERENCES site_shift (id),
  member_ids jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (hum_person_list_ok(member_ids)),
  archived_at timestamptz,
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
CREATE UNIQUE INDEX site_crew_name_idx ON site_crew (site_id, lower(name))
  WHERE deleted_at IS NULL;
CREATE INDEX site_crew_site_sync_idx ON site_crew (site_id, sync_seq);

CREATE FUNCTION hum_site_crew_rules() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  shift site_shift%ROWTYPE;
BEGIN
  IF TG_OP = 'UPDATE' AND (NEW.site_id IS DISTINCT FROM OLD.site_id
                           OR NEW.deleted_at IS NOT NULL) THEN
    RAISE EXCEPTION 'site_crew_kept';
  END IF;
  IF NEW.shift_id IS NOT NULL
     AND (TG_OP = 'INSERT' OR NEW.shift_id IS DISTINCT FROM OLD.shift_id) THEN
    SELECT * INTO shift FROM site_shift WHERE id = NEW.shift_id FOR SHARE;
    IF NOT FOUND OR shift.site_id <> NEW.site_id OR shift.deleted_at IS NOT NULL
       OR shift.archived_at IS NOT NULL THEN
      RAISE EXCEPTION 'site_crew_shift_invalid';
    END IF;
  END IF;
  -- Only people added now must be able to work here: a member whose access
  -- ended later stays on the crew's history until someone takes them off.
  IF EXISTS (
    SELECT 1 FROM jsonb_array_elements_text(NEW.member_ids) v
    WHERE (TG_OP = 'INSERT' OR NOT OLD.member_ids ? v)
      AND NOT hum_site_worker(NEW.site_id, v)) THEN
    RAISE EXCEPTION 'site_crew_member_invalid';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER hum_a_site_crew_rules BEFORE INSERT OR UPDATE ON site_crew
  FOR EACH ROW EXECUTE FUNCTION hum_site_crew_rules();
SELECT hum_attach_record_table('site_crew');

ALTER TABLE work_order
  ADD COLUMN lead_id uuid REFERENCES person (id),
  ADD COLUMN assignee_ids jsonb NOT NULL DEFAULT '[]'::jsonb
    CHECK (hum_person_list_ok(assignee_ids)),
  ADD COLUMN crew_id uuid REFERENCES site_crew (id),
  ADD COLUMN scheduled_day date,
  ADD COLUMN scheduled_shift_id uuid REFERENCES site_shift (id),
  ADD COLUMN scheduled_start_time text
    CHECK (scheduled_start_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$');

-- Assignment and scheduling are judged here for every writer (the API, sync
-- and accepted late entries). People, a crew and a shift are checked only
-- when they change, so archiving a shift or ending someone's access never
-- blocks other edits to work already planned.
CREATE FUNCTION hum_work_order_plan_rules() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  shift site_shift%ROWTYPE;
  crew site_crew%ROWTYPE;
  people_changed boolean := TG_OP = 'INSERT'
    OR (NEW.lead_id, NEW.assignee_ids) IS DISTINCT FROM (OLD.lead_id, OLD.assignee_ids);
  schedule_changed boolean := TG_OP = 'INSERT'
    OR (NEW.scheduled_day, NEW.scheduled_shift_id)
       IS DISTINCT FROM (OLD.scheduled_day, OLD.scheduled_shift_id);
BEGIN
  IF TG_OP = 'UPDATE' AND OLD.status IN ('closed', 'cancelled')
     AND (NEW.lead_id, NEW.assignee_ids, NEW.crew_id, NEW.scheduled_day,
          NEW.scheduled_shift_id, NEW.scheduled_start_time)
         IS DISTINCT FROM
         (OLD.lead_id, OLD.assignee_ids, OLD.crew_id, OLD.scheduled_day,
          OLD.scheduled_shift_id, OLD.scheduled_start_time) THEN
    RAISE EXCEPTION 'work_order_locked';
  END IF;
  IF (NEW.scheduled_day IS NULL) <> (NEW.scheduled_shift_id IS NULL)
     OR (NEW.scheduled_start_time IS NOT NULL AND NEW.scheduled_day IS NULL) THEN
    RAISE EXCEPTION 'work_order_schedule_incomplete';
  END IF;
  -- WO rule 7: Scheduled work has a day and a shift. Work Scheduled before
  -- this rule keeps its status, and its next write that leaves it Scheduled
  -- must set both.
  IF NEW.status = 'scheduled' AND NEW.scheduled_day IS NULL THEN
    RAISE EXCEPTION 'work_order_needs_schedule';
  END IF;
  IF people_changed THEN
    IF NEW.lead_id IS NOT NULL AND NEW.assignee_ids ? NEW.lead_id::text THEN
      RAISE EXCEPTION 'work_order_lead_twice';
    END IF;
    IF (NEW.lead_id IS NOT NULL AND (TG_OP = 'INSERT' OR NEW.lead_id IS DISTINCT FROM OLD.lead_id)
        AND NOT hum_site_worker(NEW.site_id, NEW.lead_id::text))
       OR EXISTS (
         SELECT 1 FROM jsonb_array_elements_text(NEW.assignee_ids) v
         WHERE (TG_OP = 'INSERT' OR NOT OLD.assignee_ids ? v)
           AND NOT hum_site_worker(NEW.site_id, v)) THEN
      RAISE EXCEPTION 'work_order_person_invalid';
    END IF;
  END IF;
  IF NEW.crew_id IS NOT NULL
     AND (TG_OP = 'INSERT' OR NEW.crew_id IS DISTINCT FROM OLD.crew_id) THEN
    SELECT * INTO crew FROM site_crew WHERE id = NEW.crew_id FOR SHARE;
    IF NOT FOUND OR crew.site_id <> NEW.site_id OR crew.deleted_at IS NOT NULL
       OR crew.archived_at IS NOT NULL THEN
      RAISE EXCEPTION 'work_order_crew_invalid';
    END IF;
  END IF;
  IF NEW.scheduled_shift_id IS NOT NULL AND schedule_changed THEN
    SELECT * INTO shift FROM site_shift WHERE id = NEW.scheduled_shift_id FOR SHARE;
    IF NOT FOUND OR shift.site_id <> NEW.site_id OR shift.deleted_at IS NOT NULL
       OR shift.archived_at IS NOT NULL THEN
      RAISE EXCEPTION 'work_order_shift_invalid';
    END IF;
    IF NOT hum_shift_works_on(shift, NEW.scheduled_day) THEN
      RAISE EXCEPTION 'work_order_shift_off';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER hum_b_work_order_plan_rules BEFORE INSERT OR UPDATE ON work_order
  FOR EACH ROW EXECUTE FUNCTION hum_work_order_plan_rules();
