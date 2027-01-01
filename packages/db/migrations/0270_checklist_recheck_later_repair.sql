-- A repair linked after a normal reading opens the finding again (#1703).
--
-- 0266 let a normal reading stand when a repair was linked only after it. Now
-- any work Hum took counts, whenever it was linked: only a normal reading taken
-- after that work was finished verifies the finding. Changes functions only,
-- and no stored row.

-- The latest made of a step's waivers, its readings outside the limits and the
-- normal readings that count, by its id; null while that is outside the limits
-- or there is none. A normal reading counts when taken after the finding, and
-- no work was ever linked, or some of it stands and all of that was finished
-- before the reading. Work that no longer stands, linked after the reading,
-- still ends it. With `later` false only the work linked by each reading is
-- asked, which tells in what order answers made with no signal were made.
CREATE FUNCTION hum_checklist_finding_latest(step uuid, later boolean) RETURNS uuid
LANGUAGE sql STABLE AS $$
  WITH link AS MATERIALIZED (
    SELECT * FROM hum_checklist_finding_links(step)
  ), made AS (
    SELECT c.id, c.kind, c.recorded_at, coalesce(
             c.reading > s.reading_max OR c.reading < s.reading_min, false) AS outside
    FROM checklist_finding_recheck c JOIN checklist_step s ON s.id = c.step_id
    WHERE c.step_id = step
  )
  SELECT CASE WHEN latest.outside THEN NULL ELSE latest.id END FROM (
    SELECT m.id, m.outside FROM made m
    WHERE m.kind = 'waiver' OR m.outside OR (
      m.recorded_at > (
        SELECT r.recorded_at FROM checklist_result r JOIN checklist_step s ON s.id = r.step_id
        WHERE r.step_id = step AND (r.reading > s.reading_max OR r.reading < s.reading_min)
        ORDER BY r.sync_seq LIMIT 1)
      AND (
        SELECT count(*) = 0 OR bool_or(link.standing) AND bool_and(
                 CASE WHEN link.standing THEN hum_work_order_finished_at(link.id, m.recorded_at)
                      ELSE link.made <= m.recorded_at END)
        FROM link WHERE later OR link.made <= m.recorded_at))
    ORDER BY m.recorded_at DESC, m.outside DESC, m.kind, m.id DESC LIMIT 1
  ) latest
$$;

-- The recheck that settles a step's abnormal reading now.
CREATE OR REPLACE FUNCTION hum_checklist_finding_settled_by(step uuid) RETURNS uuid
LANGUAGE sql STABLE AS $$
  SELECT hum_checklist_finding_latest(step, true)
$$;

-- As in 0266: why a step's finding takes no more work now, or null. Work
-- answers it already, or it was decided. Neither stops an answer made before a
-- normal reading that the work there was linked only after; and an answer made
-- with no signal is kept whatever settled the finding.
CREATE OR REPLACE FUNCTION hum_checklist_finding_refusal(step uuid, made timestamptz, offline boolean)
RETURNS text LANGUAGE sql STABLE AS $$
  SELECT CASE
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
