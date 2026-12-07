-- An open AI draft holds Close (#165; WO rule 10: "automatic closing waits
-- until any drafted close-out fields are confirmed", WO rule 11: drafted
-- fields "cannot be Closed until they are confirmed"). While a work order's
-- draft is drafting or ready, Close by hand and automatic Close are refused
-- as unconfirmed whatever the work type requires, so a type that requires
-- only time worked still waits for someone to confirm or dismiss the draft.
-- A failed, dismissed or confirmed draft, or none, holds nothing. Complete
-- is as before. `closeOutMissing` in `@hum/session` is the same rule.

-- The close-out's own fields and confirm: 0043's `hum_closeout_refusal`,
-- which Complete still judges by when no draft is pending.
CREATE FUNCTION hum_closeout_fields_refusal(w work_order) RETURNS text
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

-- What Close waits for: the close-out, then no open draft.
CREATE OR REPLACE FUNCTION hum_closeout_refusal(w work_order) RETURNS text
LANGUAGE plpgsql STABLE AS $$
DECLARE
  refusal text := hum_closeout_fields_refusal(w);
BEGIN
  IF refusal IS NOT NULL THEN
    RETURN refusal;
  END IF;
  IF EXISTS (
    SELECT 1 FROM closeout_draft d
    WHERE d.id = w.id AND d.state IN ('drafting', 'ready')) THEN
    RETURN 'work_order_closeout_unconfirmed';
  END IF;
  RETURN NULL;
END;
$$;

-- What Complete waits for, unchanged: an open draft doesn't hold it.
CREATE OR REPLACE FUNCTION hum_closeout_complete_refusal(w work_order) RETURNS text
LANGUAGE plpgsql STABLE AS $$
DECLARE
  required text[] := ARRAY(SELECT jsonb_array_elements_text(
    hum_closeout_rules_at(w.site_id) -> w.work_type -> 'required'));
BEGIN
  IF NOT hum_closeout_draft_pending(w) THEN
    RETURN hum_closeout_fields_refusal(w);
  END IF;
  IF 'checklist' = ANY (required) AND NOT hum_checklist_attached(w.id) THEN
    RETURN 'work_order_closeout_no_checklist';
  END IF;
  IF hum_checklist_blank_required(w.id)
     OR ('time' = ANY (required) AND NOT EXISTS (
           SELECT 1 FROM work_order_time t
           WHERE t.work_order_id = w.id AND t.kind IN ('start', 'manual'))) THEN
    RETURN 'work_order_closeout_incomplete';
  END IF;
  RETURN NULL;
END;
$$;
