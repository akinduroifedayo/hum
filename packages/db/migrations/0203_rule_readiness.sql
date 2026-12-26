-- An automation rule chooses which readiness checks apply (#1501; Automation
-- rules 3 to 5). 0028's `hum_work_order_readiness`, restated with one change: a
-- rule of the work order's own site may add checks, in the same statuses as a
-- person. It takes none off and marks none met. No person picked such a
-- check, so it names nobody; the audit entry names the rule and its author.
CREATE OR REPLACE FUNCTION hum_work_order_readiness() RETURNS trigger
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
  took_off boolean := false;
  by_rule boolean := false;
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
    took_off := true;
  END IF;

  IF chose OR cardinality(marked) > 0 THEN
    actor := hum_current_actor();
    by_rule := source = 'automation_rule' AND NOT took_off AND cardinality(marked) = 0
      AND EXISTS (SELECT 1 FROM automation_rule r
                  WHERE r.id = hum_caused_by_rule() AND r.site_id = OLD.site_id);
    IF NOT by_rule AND (source <> 'person'
       OR actor !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
       OR NOT EXISTS (SELECT 1 FROM person p WHERE p.id = actor::uuid)) THEN
      RAISE EXCEPTION 'work_order_readiness_needs_person';
    END IF;
  END IF;
  IF chose THEN
    IF OLD.status NOT IN ('requested', 'approved', 'planned', 'scheduled') THEN
      RAISE EXCEPTION 'work_order_readiness_choice_status';
    END IF;
    IF NOT by_rule AND (role IS NULL OR role NOT IN ('Planner', 'Supervisor')) THEN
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
      IF NOT by_rule THEN
        out := jsonb_set(out, ARRAY[key, 'applied_by_name'], to_jsonb(hum_actor_name(actor)));
      END IF;
    ELSIF key = ANY (marked) THEN
      out := jsonb_set(out, ARRAY[key, 'marked_by'], to_jsonb(actor));
      out := jsonb_set(out, ARRAY[key, 'marked_by_name'], to_jsonb(hum_actor_name(actor)));
    END IF;
  END LOOP;
  NEW.readiness := out;
  RETURN NEW;
END;
$$;
