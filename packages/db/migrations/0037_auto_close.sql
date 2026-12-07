-- Closing automatically (#162, WO rule 10).
--
-- A site's Admin can set a work type to close automatically. Hum closes a
-- Complete work order of that type as `system:auto-close` once nothing
-- holds Close (the close-out gate and WO rule 20's files), through the
-- same triggers and gates as a person's close (`closeIfAutomatic` in the
-- server). Its Closed event keeps the reason "Closed automatically", so a
-- Closed event takes a reason when a system actor closed it; a person's
-- close still keeps none.

ALTER TABLE work_order_event
  DROP CONSTRAINT work_order_event_reason_needed,
  ADD CONSTRAINT work_order_event_reason_needed CHECK (CASE kind
    WHEN 'closed' THEN true
    ELSE (reason IS NOT NULL) = (kind IN ('moved_back', 'cancelled', 'reopened',
      'priority_changed', 'held')) END);

CREATE OR REPLACE FUNCTION hum_work_order_event() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  actor text := hum_current_actor();
  role text := nullif(current_setting('hum.actor_role', true), '');
  made text := nullif(current_setting('hum.made_at', true), '');
  given text := nullif(current_setting('hum.reason', true), '');
  company boolean := CASE WHEN role IS NULL THEN NULL
                          ELSE current_setting('hum.actor_company_role', true) = 'true' END;
  offline boolean := coalesce(nullif(current_setting('hum.made_offline', true), '')::boolean, false);
  h work_order_hold%ROWTYPE;
  move text;
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.priority IS DISTINCT FROM OLD.priority THEN
    IF given IS NULL THEN
      RAISE EXCEPTION 'work_order_reason_required';
    END IF;
    INSERT INTO work_order_event (site_id, work_order_id, kind, from_priority,
      to_priority, reason, role, company_role, actor_name, made_at, made_offline)
    VALUES (NEW.site_id, NEW.id, 'priority_changed', OLD.priority, NEW.priority,
      given, role, company, hum_actor_name(actor), made::timestamptz, offline);
  END IF;
  IF TG_OP = 'UPDATE' AND NEW.status IS NOT DISTINCT FROM OLD.status THEN
    RETURN NULL;
  END IF;
  IF TG_OP = 'UPDATE' AND (NEW.status = 'on_hold' OR OLD.status = 'on_hold') THEN
    SELECT * INTO h FROM work_order_hold WHERE work_order_id = NEW.id
    ORDER BY created_at DESC, started_at DESC LIMIT 1;
  END IF;
  move := CASE
    WHEN TG_OP = 'INSERT' THEN 'created'
    WHEN NEW.status = 'cancelled' THEN 'cancelled'
    WHEN NEW.status = 'on_hold' THEN 'held'
    WHEN OLD.status = 'on_hold' AND h.end_kind = 'undone' THEN 'hold_undone'
    WHEN OLD.status = 'on_hold' THEN 'resumed'
    WHEN NEW.status = 'closed' THEN 'closed'
    WHEN OLD.status = 'closed' THEN 'reopened'
    WHEN (OLD.status, NEW.status) IN (('planned', 'approved'), ('scheduled', 'planned'),
         ('in_progress', 'scheduled'), ('complete', 'in_progress')) THEN 'moved_back'
    ELSE 'moved' END;
  IF move IN ('moved_back', 'cancelled', 'reopened') AND given IS NULL THEN
    RAISE EXCEPTION 'work_order_reason_required';
  END IF;
  INSERT INTO work_order_event (site_id, work_order_id, kind, from_status,
    to_status, to_priority, reason, role, company_role, actor_name, made_at, made_offline)
  VALUES (NEW.site_id, NEW.id, move,
    CASE WHEN TG_OP = 'UPDATE' THEN OLD.status END, NEW.status,
    CASE WHEN TG_OP = 'INSERT' THEN NEW.priority END,
    CASE WHEN move IN ('moved_back', 'cancelled', 'reopened') THEN given
         WHEN move = 'held' THEN h.reason
         WHEN move = 'closed' AND actor LIKE 'system:%' THEN given END,
    role, company, hum_actor_name(actor), made::timestamptz, offline);
  RETURN NULL;
END;
$$;
