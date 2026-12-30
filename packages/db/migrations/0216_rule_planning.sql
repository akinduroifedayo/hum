-- What a rule's planning actions leave and look at (#1501).

-- A rule asks a work order's audit trail whether its checklist ever had a
-- result, and who has changed its steps (Automation rules 3 and 4).
CREATE INDEX audit_entry_checklist_idx
  ON audit_entry ((after_value ->> 'work_order_id'), id)
  WHERE table_name IN ('checklist_step', 'checklist_result', 'checklist_signoff',
                       'checkpoint_result');

-- A change an automation rule makes in a locked week names the rule, as its
-- audit entry does, instead of the account Hum runs rules under (Automation
-- rule 10). 0038's `hum_planner_week_change`, restated with that
-- one change. `created_by` stays `system:automation`, which tells it from a
-- person's.
CREATE OR REPLACE FUNCTION hum_planner_week_change() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  actor text := hum_current_actor();
  made text := nullif(current_setting('hum.made_at', true), '');
  given text := nullif(current_setting('hum.reason', true), '');
  offline boolean := coalesce(nullif(current_setting('hum.made_offline', true), '')::boolean, false);
  was_day date := CASE WHEN TG_OP = 'UPDATE' THEN OLD.scheduled_day END;
  named jsonb := nullif(current_setting('hum.source_named', true), '')::jsonb;
  who text := hum_actor_name(actor);
  weeks date[];
  week date;
BEGIN
  IF TG_OP = 'UPDATE'
     AND (NEW.scheduled_day, NEW.scheduled_shift_id, NEW.crew_id, NEW.lead_id)
         IS NOT DISTINCT FROM
         (OLD.scheduled_day, OLD.scheduled_shift_id, OLD.crew_id, OLD.lead_id) THEN
    RETURN NULL;
  END IF;
  IF named ->> 'kind' = 'automation_rule'
     AND current_setting('hum.source', true) = 'automation_rule' THEN
    who := named ->> 'name';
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
    given, who, made::timestamptz, offline
  FROM planner_week w
  WHERE w.site_id = NEW.site_id AND w.locked AND w.week_start = ANY (weeks)
  ORDER BY w.week_start;
  RETURN NULL;
END;
$$;
