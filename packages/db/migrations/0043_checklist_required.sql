-- The work type's Checklist close-out box (#400, WO rule 11): when a site
-- requires Checklist for a work type, Complete and Close (by hand or
-- automatically) wait for at least one live checklist step on the work
-- order. A blank required step still holds them whatever the box (WO
-- rule 22). `closeOutMissing` in `@hum/session` is the same rule.

-- The work order has a checklist: at least one live step.
CREATE FUNCTION hum_checklist_attached(work_order uuid) RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT EXISTS (
    SELECT 1 FROM checklist_step s
    WHERE s.work_order_id = work_order AND s.deleted_at IS NULL)
$$;

-- A missing checklist comes first: the technician can't attach one.
CREATE OR REPLACE FUNCTION hum_closeout_refusal(w work_order) RETURNS text
LANGUAGE plpgsql STABLE AS $$
DECLARE
  required text[] := ARRAY(SELECT jsonb_array_elements_text(
    hum_closeout_rules_at(w.site_id) -> w.work_type -> 'required'));
  c work_order_closeout%ROWTYPE;
BEGIN
  IF 'checklist' = ANY (required) AND NOT hum_checklist_attached(w.id) THEN
    RETURN 'work_order_closeout_no_checklist';
  END IF;
  SELECT * INTO c FROM work_order_closeout WHERE id = w.id;
  IF hum_checklist_blank_required(w.id)
     OR ('problem' = ANY (required) AND c.problem IS NULL)
     OR ('cause' = ANY (required) AND c.cause IS NULL)
     OR ('remedy' = ANY (required) AND c.remedy IS NULL)
     OR ('parts' = ANY (required) AND c.parts_used IS NULL)
     OR ('time' = ANY (required) AND NOT EXISTS (
           SELECT 1 FROM work_order_time t
           WHERE t.work_order_id = w.id AND t.kind IN ('start', 'manual'))) THEN
    RETURN 'work_order_closeout_incomplete';
  END IF;
  IF required && ARRAY['problem', 'cause', 'remedy', 'parts'] AND c.confirmed_at IS NULL THEN
    RETURN 'work_order_closeout_unconfirmed';
  END IF;
  RETURN NULL;
END;
$$;
