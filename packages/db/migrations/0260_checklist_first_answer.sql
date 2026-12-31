-- The first answer to a finding stands (#1701, Hum M6.5).
--
-- 0257 let a link or a follow-up take over from a reason that a failed step
-- needs no action. Now nothing does, and a link names work still open or
-- Complete. An install may have run 0257 as it is, or as one build carried
-- it, with most of this already inside. So this replaces both functions
-- whole, and touches no answer and no trigger: every install ends the same.

-- The reason in force that a failed step needs no action. An answer that took
-- over from it while 0257 alone was in force replaced it for good, even once
-- that work is cancelled. Two responses go by the order Hum stored them; a
-- follow-up, whose own number moves with each edit, by its full time. The
-- server and the phone go by the same (`checklistFindings`).
CREATE OR REPLACE FUNCTION hum_checklist_finding_decision(step uuid) RETURNS uuid
LANGUAGE sql STABLE AS $$
  SELECT r.id FROM checklist_finding_response r
  WHERE r.step_id = step AND r.kind = 'no_action'
    AND hum_checklist_finding_work(step) IS NULL
    AND NOT EXISTS (
      SELECT 1 FROM checklist_finding_response l
      WHERE l.step_id = step AND l.kind = 'link' AND l.sync_seq > r.sync_seq)
    AND NOT EXISTS (
      SELECT 1 FROM work_order f
      WHERE f.follow_up_step_id = step AND f.created_at > r.created_at
        AND f.deleted_at IS NULL AND f.undone_at IS NULL)
  ORDER BY r.sync_seq DESC LIMIT 1
$$;

-- Every writer of a response, as in 0257, with the two rules above.
CREATE OR REPLACE FUNCTION hum_checklist_finding_response_rules() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  w work_order%ROWTYPE;
  r checklist_result%ROWTYPE;
  s checklist_step%ROWTYPE;
BEGIN
  SELECT * INTO w FROM work_order WHERE id = NEW.work_order_id FOR NO KEY UPDATE;
  IF NOT FOUND OR w.site_id <> NEW.site_id OR w.deleted_at IS NOT NULL THEN
    RAISE EXCEPTION 'checklist_finding_invalid';
  END IF;
  SELECT * INTO r FROM checklist_result WHERE id = NEW.result_id;
  IF NOT FOUND OR r.work_order_id <> NEW.work_order_id THEN
    RAISE EXCEPTION 'checklist_finding_invalid';
  END IF;
  SELECT * INTO s FROM checklist_step WHERE id = r.step_id;
  IF NOT coalesce(r.outcome = 'fail' OR r.reading > s.reading_max
                  OR r.reading < s.reading_min, false) THEN
    RAISE EXCEPTION 'checklist_finding_invalid';
  END IF;
  NEW.step_id := s.id;
  IF NEW.kind = 'no_action' AND s.kind = 'reading' THEN
    RAISE EXCEPTION 'checklist_finding_needs_recheck';
  END IF;
  IF NEW.kind = 'link' AND NOT EXISTS (
    SELECT 1 FROM work_order l
    WHERE l.id = NEW.linked_work_order_id AND l.site_id = NEW.site_id
      AND l.id <> NEW.work_order_id AND l.status NOT IN ('cancelled', 'closed')
      AND l.deleted_at IS NULL AND l.undone_at IS NULL
  ) THEN
    RAISE EXCEPTION 'checklist_finding_work_missing';
  END IF;
  IF hum_checklist_finding_work(s.id) IS NOT NULL THEN
    RAISE EXCEPTION 'checklist_finding_linked';
  END IF;
  IF hum_checklist_finding_decision(s.id) IS NOT NULL THEN
    RAISE EXCEPTION 'checklist_finding_decided';
  END IF;
  NEW.decided_at := least(coalesce(NEW.decided_at, clock_timestamp()), clock_timestamp());
  NEW.decided_by_name := hum_actor_name(hum_current_actor());
  RETURN NEW;
END;
$$;
