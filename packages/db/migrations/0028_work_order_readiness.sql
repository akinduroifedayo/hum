-- Readiness beside status (#159, WO rules 1, 2 and 24; AI rule 5). A work
-- order's `readiness` holds one entry per check that applies to it, keyed by
-- check; none applies until a Planner or Supervisor picks it, so a work order
-- with none is Ready. Each entry keeps whether it is met, the note given with
-- its last mark, who picked it (name, role, when) and who last marked it (id,
-- name, role, when). Every change goes through the work order's audit entry.
--
-- `hum_work_order_readiness` judges every writer and stamps each entry from
-- the actor, whatever the writer sent: a newly picked check starts not met;
-- a mark keeps its note and stamps who; taking a check off drops its entry.
-- Only a person marks a check or picks which apply, never Hum, an import, a
-- sensor feed or an agent (`work_order_readiness_needs_person`), and only in
-- a role the role table allows for that check (`work_order_readiness_role_refused`).
-- Once work is assigned (0027, WO rule 8), a Technician marks Permit or
-- lockout only as its lead, one of its others or a member of its crew
-- (`work_order_readiness_not_assigned`); this migration reads those columns
-- and `site_crew`, so it runs after 0027.
-- Which checks apply changes only while the work order is Requested,
-- Approved, Planned or Scheduled (`work_order_readiness_choice_status`), and
-- nothing changes on a Closed or Cancelled one (`work_order_locked`).
--
-- `hum_b_work_order_readiness_gate` refuses starting work (a move into In
-- progress from before it) while the permit or lockout check applies and is
-- not met (`work_order_permit_not_met`). Readiness never holds back any other
-- move, and a work order made In progress has no checks to block it.

ALTER TABLE work_order
  ADD COLUMN readiness jsonb NOT NULL DEFAULT '{}'::jsonb
    CHECK (jsonb_typeof(readiness) = 'object');

CREATE FUNCTION hum_readiness_mark_roles(check_name text) RETURNS text[]
LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE check_name
    WHEN 'parts_kitted' THEN ARRAY['Planner', 'Storekeeper', 'Supervisor']
    WHEN 'machine_available' THEN ARRAY['Planner', 'Supervisor']
    WHEN 'permit_or_lockout' THEN ARRAY['Technician', 'Team lead', 'Planner', 'Supervisor']
    WHEN 'tools_or_contractor_booked' THEN ARRAY['Planner', 'Supervisor']
  END
$$;

CREATE FUNCTION hum_work_order_readiness() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  actor text;
  role text := nullif(current_setting('hum.actor_role', true), '');
  source text := coalesce(nullif(current_setting('hum.source', true), ''), 'person');
  was jsonb;
  out jsonb := '{}'::jsonb;
  key text;
  entry jsonb;
  prior jsonb;
  note text;
  chose boolean := false;
  marked text[] := ARRAY[]::text[];
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.readiness := '{}'::jsonb;
    RETURN NEW;
  END IF;
  IF NEW.readiness IS NOT DISTINCT FROM OLD.readiness THEN
    RETURN NEW;
  END IF;
  IF OLD.status IN ('closed', 'cancelled') THEN
    RAISE EXCEPTION 'work_order_locked';
  END IF;
  IF jsonb_typeof(NEW.readiness) IS DISTINCT FROM 'object' THEN
    RAISE EXCEPTION 'work_order_readiness_invalid';
  END IF;
  was := OLD.readiness;

  FOR key, entry IN SELECT * FROM jsonb_each(NEW.readiness) LOOP
    IF key NOT IN ('parts_kitted', 'machine_available', 'permit_or_lockout',
                   'tools_or_contractor_booked')
       OR jsonb_typeof(entry) IS DISTINCT FROM 'object'
       OR jsonb_typeof(entry -> 'met') IS DISTINCT FROM 'boolean'
       OR (entry -> 'note' IS NOT NULL AND jsonb_typeof(entry -> 'note') NOT IN ('string', 'null')) THEN
      RAISE EXCEPTION 'work_order_readiness_invalid';
    END IF;
    prior := was -> key;
    IF prior IS NULL THEN
      chose := true;
      out := out || jsonb_build_object(key, jsonb_build_object(
        'met', false, 'note', NULL,
        'applied_by_name', NULL, 'applied_by_role', role, 'applied_at', clock_timestamp(),
        'marked_by', NULL, 'marked_by_name', NULL, 'marked_by_role', NULL, 'marked_at', NULL));
    ELSIF (entry -> 'met') IS DISTINCT FROM (prior -> 'met') THEN
      marked := marked || key;
      note := nullif(btrim(entry ->> 'note',
        U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF'), '');
      IF char_length(note) > 500 THEN
        RAISE EXCEPTION 'work_order_readiness_invalid';
      END IF;
      out := out || jsonb_build_object(key, prior || jsonb_build_object(
        'met', entry -> 'met', 'note', note,
        'marked_by', NULL, 'marked_by_role', role, 'marked_at', clock_timestamp()));
    ELSE
      out := out || jsonb_build_object(key, prior);
    END IF;
  END LOOP;
  IF EXISTS (SELECT 1 FROM jsonb_object_keys(was) k WHERE NOT NEW.readiness ? k) THEN
    chose := true;
  END IF;

  IF chose OR cardinality(marked) > 0 THEN
    actor := hum_current_actor();
    IF source <> 'person'
       OR actor !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
       OR NOT EXISTS (SELECT 1 FROM person p WHERE p.id = actor::uuid) THEN
      RAISE EXCEPTION 'work_order_readiness_needs_person';
    END IF;
  END IF;
  IF chose THEN
    IF OLD.status NOT IN ('requested', 'approved', 'planned', 'scheduled') THEN
      RAISE EXCEPTION 'work_order_readiness_choice_status';
    END IF;
    IF role IS NULL OR role NOT IN ('Planner', 'Supervisor') THEN
      RAISE EXCEPTION 'work_order_readiness_role_refused';
    END IF;
  END IF;
  FOREACH key IN ARRAY marked LOOP
    IF role IS NULL OR NOT role = ANY (hum_readiness_mark_roles(key)) THEN
      RAISE EXCEPTION 'work_order_readiness_role_refused';
    END IF;
    -- WO rule 8: on assigned work a Technician marks Permit or lockout only
    -- when it's theirs, the same people who may start it (0027).
    IF key = 'permit_or_lockout' AND role = 'Technician'
       AND (OLD.lead_id IS NOT NULL OR jsonb_array_length(OLD.assignee_ids) > 0
            OR OLD.crew_id IS NOT NULL)
       AND OLD.lead_id IS DISTINCT FROM actor::uuid
       AND NOT OLD.assignee_ids ? actor
       AND NOT EXISTS (SELECT 1 FROM site_crew c
                       WHERE c.id = OLD.crew_id AND c.deleted_at IS NULL
                         AND c.member_ids ? actor) THEN
      RAISE EXCEPTION 'work_order_readiness_not_assigned';
    END IF;
  END LOOP;

  -- Stamp the names last, once the actor is known to be a person.
  FOR key IN SELECT jsonb_object_keys(out) LOOP
    IF NOT was ? key THEN
      out := jsonb_set(out, ARRAY[key, 'applied_by_name'], to_jsonb(hum_actor_name(actor)));
    ELSIF key = ANY (marked) THEN
      out := jsonb_set(out, ARRAY[key, 'marked_by'], to_jsonb(actor));
      out := jsonb_set(out, ARRAY[key, 'marked_by_name'], to_jsonb(hum_actor_name(actor)));
    END IF;
  END LOOP;
  NEW.readiness := out;
  RETURN NEW;
END;
$$;

-- Named to run before hum_a_work_order_rules and every other row trigger.
CREATE TRIGGER hum_a_work_order_readiness BEFORE INSERT OR UPDATE ON work_order
  FOR EACH ROW EXECUTE FUNCTION hum_work_order_readiness();

-- WO rule 24: an unmet permit or lockout check blocks the start until a
-- person meets it. Starting a Not ready work order is otherwise allowed.
CREATE FUNCTION hum_work_order_readiness_gate() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.status = 'in_progress'
     AND OLD.status IN ('requested', 'approved', 'planned', 'scheduled')
     AND NEW.readiness ? 'permit_or_lockout'
     AND (NEW.readiness -> 'permit_or_lockout' ->> 'met') IS DISTINCT FROM 'true' THEN
    RAISE EXCEPTION 'work_order_permit_not_met';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER hum_b_work_order_readiness_gate BEFORE UPDATE OF status ON work_order
  FOR EACH ROW EXECUTE FUNCTION hum_work_order_readiness_gate();
