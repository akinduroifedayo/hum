-- Filling an opening (#1705) checks that people are free, then saves. Work
-- that becomes active in between would be missed: resuming or starting a job,
-- reopening one or reporting a breakdown takes no week's lock. So work under
-- way holds each person it names shared, and a confirmation holds the people
-- it judged alone. Nobody else's work waits for it, and no two technicians
-- ever wait for each other.
CREATE FUNCTION hum_person_time_key(site uuid, who text) RETURNS bigint
LANGUAGE sql IMMUTABLE AS $$
  SELECT hashtextextended('person-time:' || site::text || ':' || who, 0)
$$;

CREATE FUNCTION hum_planner_work_time() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  named text[];
  key bigint;
BEGIN
  IF TG_OP = 'UPDATE'
     AND (NEW.status <> 'in_progress' OR OLD.status = 'in_progress')
     AND (NEW.lead_id, NEW.assignee_ids, NEW.crew_id, NEW.planned_headcount,
          NEW.estimated_hours, NEW.scheduled_day, NEW.scheduled_shift_id,
          NEW.scheduled_start_time)
         IS NOT DISTINCT FROM
         (OLD.lead_id, OLD.assignee_ids, OLD.crew_id, OLD.planned_headcount,
          OLD.estimated_hours, OLD.scheduled_day, OLD.scheduled_shift_id,
          OLD.scheduled_start_time) THEN
    RETURN NULL;
  END IF;
  IF NEW.status = 'in_progress' THEN
    named := ARRAY(SELECT jsonb_array_elements_text(NEW.assignee_ids)
                   UNION SELECT NEW.lead_id::text WHERE NEW.lead_id IS NOT NULL);
    -- A crew with members the job doesn't name may have any of them on it.
    IF NEW.crew_id IS NOT NULL
       AND (cardinality(named) = 0
            OR coalesce(NEW.planned_headcount, 0) > cardinality(named)) THEN
      named := named || NEW.crew_id::text;
    END IF;
    FOR key IN SELECT DISTINCT hum_person_time_key(NEW.site_id, who) AS k
               FROM unnest(named) who ORDER BY k LOOP
      PERFORM pg_advisory_xact_lock_shared(key);
    END LOOP;
  ELSIF NEW.scheduled_day IS NOT NULL
        AND NEW.status NOT IN ('complete', 'closed', 'cancelled') THEN
    -- `hum_planner_week_change` holds the week for a new day, shift, crew or
    -- lead. Its other people, its start and its length move their time too.
    PERFORM pg_advisory_xact_lock_shared(hum_planner_week_key(NEW.site_id,
      NEW.scheduled_day - (extract(isodow FROM NEW.scheduled_day)::int - 1)));
  END IF;
  RETURN NULL;
END;
$$;
-- Named to run after `hum_planner_week_change`: weeks are held before people.
CREATE TRIGGER hum_planner_work_time
  AFTER INSERT OR UPDATE ON work_order
  FOR EACH ROW EXECUTE FUNCTION hum_planner_work_time();
