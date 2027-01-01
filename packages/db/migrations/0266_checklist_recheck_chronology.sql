-- What settles an abnormal reading, by when each thing was made (#1703).
--
-- Three changes to 0264's rules, and none to a stored row:
--
-- 1. A finding no repair was ever linked to is settled by a normal reading
--    taken after it. Once one is linked, a later normal reading still counts
--    only when taken after that repair was finished. Work cancelled, removed or
--    undone since was linked all the same.
-- 2. Hum judges an answer made with no signal by when it was made, and keeps it
--    though the finding looks settled when it arrives: an abnormal reading made
--    in between may still be on another phone. One made with signal is refused
--    as before.
-- 3. A link counts from when it was made, so one that arrives late gives the
--    same answer.

-- The work linked to a step's finding at any time: raised from the step, or
-- named in an answer. `made` is when, by the device's clock but never later
-- than Hum's. `standing` is whether it still answers the finding.
CREATE FUNCTION hum_checklist_finding_links(step uuid)
RETURNS TABLE (id uuid, made timestamptz, standing boolean)
LANGUAGE sql STABLE AS $$
  SELECT w.id, min(link.made),
         w.status <> 'cancelled' AND w.deleted_at IS NULL AND w.undone_at IS NULL
  FROM (
    SELECT f.id, least(f.created_at, (
             SELECT least(e.made_at, e.created_at) FROM work_order_event e
             WHERE e.work_order_id = f.id AND e.to_status IS NOT NULL
             ORDER BY e.sync_seq LIMIT 1)) AS made
    FROM work_order f WHERE f.follow_up_step_id = step
    UNION ALL
    SELECT r.linked_work_order_id, r.decided_at FROM checklist_finding_response r
    WHERE r.step_id = step AND r.linked_work_order_id IS NOT NULL
  ) link JOIN work_order w ON w.id = link.id
  GROUP BY w.id
$$;

-- The recheck that settles a step's abnormal reading now: the latest made of
-- its waivers, its readings outside the limits and the normal readings that
-- count. One counts when taken after the finding, and either no work was
-- linked by then, or all that was and still stands was finished. Null while
-- that latest is outside the limits, or there is none.
CREATE OR REPLACE FUNCTION hum_checklist_finding_settled_by(step uuid) RETURNS uuid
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
        NOT EXISTS (SELECT 1 FROM link WHERE link.made <= m.recorded_at)
        OR (
          EXISTS (SELECT 1 FROM link WHERE link.made <= m.recorded_at AND link.standing)
          AND NOT EXISTS (
            SELECT 1 FROM link WHERE link.made <= m.recorded_at AND link.standing
              AND NOT hum_work_order_finished_at(link.id, m.recorded_at)))))
    ORDER BY m.recorded_at DESC, m.outside DESC, m.kind, m.id DESC LIMIT 1
  ) latest
$$;

-- As in 0264, and a normal reading that settles a finding with no work is a
-- decision as a waiver is: another answer needs a new reading outside the
-- limits first.
CREATE OR REPLACE FUNCTION hum_checklist_finding_decision(step uuid) RETURNS uuid
LANGUAGE sql STABLE AS $$
  SELECT CASE WHEN hum_checklist_finding_work(step) IS NULL THEN coalesce((
    SELECT r.id FROM checklist_finding_response r
    WHERE r.step_id = step AND r.kind = 'no_action'
      AND NOT EXISTS (
        SELECT 1 FROM checklist_finding_response l
        WHERE l.step_id = step AND l.kind = 'link' AND l.sync_seq > r.sync_seq)
      AND NOT EXISTS (
        SELECT 1 FROM work_order f
        WHERE f.follow_up_step_id = step AND f.created_at > r.created_at
          AND f.deleted_at IS NULL AND f.undone_at IS NULL)
    ORDER BY r.sync_seq DESC LIMIT 1
  ), hum_checklist_finding_settled_by(step)) END
$$;

-- Why a step's finding takes no more work now, or null. `made` is when a device
-- made the answer, and null for one made online. Work answers it already, or
-- it was decided. Neither stops an answer that came before what settled it;
-- and an answer made with no signal is kept whatever settled it.
CREATE FUNCTION hum_checklist_finding_refusal(step uuid, made timestamptz, offline boolean)
RETURNS text LANGUAGE sql STABLE AS $$
  WITH settled AS (
    SELECT c.recorded_at, c.kind = 'reading' AND NOT EXISTS (
             SELECT 1 FROM hum_checklist_finding_links(step) l WHERE l.made <= c.recorded_at
           ) AS unrepaired
    FROM checklist_finding_recheck c WHERE c.id = hum_checklist_finding_settled_by(step)
  )
  SELECT CASE
    WHEN hum_checklist_finding_work(step) IS NOT NULL THEN
      -- The work there was linked after the reading, and this before it.
      CASE WHEN EXISTS (SELECT 1 FROM settled s WHERE s.unrepaired AND made <= s.recorded_at)
           THEN NULL ELSE 'checklist_finding_linked' END
    WHEN hum_checklist_finding_decision(step) IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM settled s WHERE offline OR made <= s.recorded_at)
      THEN 'checklist_finding_decided'
  END
$$;

-- Every writer of a response, as in 0260, with the refusals above. An abnormal
-- reading also takes work that was closed, cancelled or deleted only after a
-- device linked it: dropping that link would leave no sign of a repair.
CREATE OR REPLACE FUNCTION hum_checklist_finding_response_rules() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  w work_order%ROWTYPE;
  r checklist_result%ROWTYPE;
  s checklist_step%ROWTYPE;
  made timestamptz;
  refused text;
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
  NEW.decided_at := least(coalesce(NEW.decided_at, clock_timestamp()), clock_timestamp());
  -- Only a change from a device has a time of its own.
  IF nullif(current_setting('hum.made_at', true), '') IS NOT NULL THEN
    made := NEW.decided_at;
  END IF;
  IF NEW.kind = 'link' AND NOT EXISTS (
    SELECT 1 FROM work_order l
    WHERE l.id = NEW.linked_work_order_id AND l.site_id = NEW.site_id
      AND l.id <> NEW.work_order_id AND l.undone_at IS NULL
      AND (l.status NOT IN ('cancelled', 'closed') AND l.deleted_at IS NULL
        OR s.kind = 'reading' AND coalesce(l.deleted_at > made, true) AND (
          SELECT e.to_status NOT IN ('cancelled', 'closed') FROM work_order_event e
          WHERE e.work_order_id = l.id AND e.to_status IS NOT NULL
            AND least(e.made_at, e.created_at) <= made
          ORDER BY e.sync_seq DESC LIMIT 1))
  ) THEN
    RAISE EXCEPTION 'checklist_finding_work_missing';
  END IF;
  refused := hum_checklist_finding_refusal(s.id, made, NEW.made_offline);
  IF refused IS NOT NULL THEN
    RAISE EXCEPTION '%', refused;
  END IF;
  NEW.decided_by_name := hum_actor_name(hum_current_actor());
  RETURN NEW;
END;
$$;

-- Every writer of a recheck, as in 0264, but a waiver made with no signal, or
-- before what settled the finding, is kept: when each was made decides.
CREATE OR REPLACE FUNCTION hum_checklist_finding_recheck_rules() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  w work_order%ROWTYPE;
  r checklist_result%ROWTYPE;
  s checklist_step%ROWTYPE;
  role text := nullif(current_setting('hum.actor_role', true), '');
  from_device boolean := nullif(current_setting('hum.made_at', true), '') IS NOT NULL;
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
  IF NOT coalesce(r.reading > s.reading_max OR r.reading < s.reading_min, false) THEN
    RAISE EXCEPTION 'checklist_finding_invalid';
  END IF;
  NEW.step_id := s.id;
  IF NOT hum_acts_as_person() THEN
    RAISE EXCEPTION 'checklist_finding_person_required';
  END IF;
  -- The role the person acted in: one that may Close, or may record.
  IF NEW.kind = 'waiver' AND coalesce(role, '') NOT IN ('Supervisor', 'Manager', 'Admin')
     OR NEW.kind = 'reading' AND coalesce(role, '') NOT IN
          ('Technician', 'Team lead', 'Planner', 'Supervisor') THEN
    RAISE EXCEPTION 'role_refused';
  END IF;
  NEW.recorded_at := least(coalesce(NEW.recorded_at, NEW.created_at), NEW.created_at);
  IF NEW.kind = 'waiver' AND NOT NEW.made_offline AND EXISTS (
    SELECT 1 FROM checklist_finding_recheck c
    WHERE c.id = hum_checklist_finding_settled_by(s.id)
      AND NOT (from_device AND NEW.recorded_at <= c.recorded_at)
  ) THEN
    RAISE EXCEPTION 'checklist_finding_settled';
  END IF;
  NEW.recorded_by_name := hum_actor_name(hum_current_actor());
  RETURN NEW;
END;
$$;
