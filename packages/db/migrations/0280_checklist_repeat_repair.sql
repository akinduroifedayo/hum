-- A failed recheck after finished work permits one more job (#1703).
-- Every previous standing link must predate that reading and have been
-- finished then and still be finished now. The inspection lock serializes
-- competing responses and follow-ups. No change to historical settlements.
CREATE OR REPLACE FUNCTION hum_checklist_finding_refusal(step uuid, made timestamptz, offline boolean)
RETURNS text LANGUAGE sql STABLE AS $$
  SELECT CASE
    WHEN hum_checklist_finding_work(step) IS NOT NULL
      AND hum_checklist_finding_settled_by(step) IS NULL AND EXISTS (
        SELECT 1 FROM checklist_finding_recheck c JOIN checklist_step s ON s.id=c.step_id
        WHERE c.step_id=step AND (c.reading>s.reading_max OR c.reading<s.reading_min)
          AND (made IS NULL OR c.recorded_at < made)
          AND NOT EXISTS (
            SELECT 1 FROM hum_checklist_finding_links(step) l JOIN work_order w ON w.id=l.id
            WHERE l.standing AND (w.status NOT IN ('complete','closed')
              OR l.made >= c.recorded_at OR NOT hum_work_order_finished_at(l.id,c.recorded_at))))
      THEN NULL
    WHEN hum_checklist_finding_work(step) IS NOT NULL THEN
      CASE WHEN EXISTS (
             SELECT 1 FROM checklist_finding_recheck c
             WHERE c.id = hum_checklist_finding_latest(step, false)
               AND c.kind = 'reading' AND made <= c.recorded_at
               AND NOT EXISTS (
                 SELECT 1 FROM hum_checklist_finding_links(step) l WHERE l.made <= c.recorded_at))
           THEN NULL ELSE 'checklist_finding_linked' END
    WHEN hum_checklist_finding_decision(step) IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM checklist_finding_recheck c
      WHERE c.id = hum_checklist_finding_settled_by(step) AND (offline OR made <= c.recorded_at))
      THEN 'checklist_finding_decided'
  END
$$;
