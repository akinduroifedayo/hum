-- Complete stops every running timer (#383; WO rules 8 and 10, #161).
-- `applyWorkOrderCommand` writes a `completed` stop for each person whose
-- timer runs when the work order moves into Complete, in the same
-- transaction, written by the person completing (as a hold's stops are
-- written by whoever put it on hold). The rules below restate 0030's and
-- add only that: a `completed` stop is for Complete work, and one for
-- someone else is the completer's, in the move's transaction, for a timer
-- that runs.

CREATE OR REPLACE FUNCTION hum_work_order_time_rules() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  actor text := hum_current_actor();
  w work_order%ROWTYPE;
  h work_order_hold%ROWTYPE;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    RAISE EXCEPTION 'work_order_time_kept';
  END IF;
  SELECT * INTO w FROM work_order WHERE id = NEW.work_order_id;
  IF NOT FOUND OR w.site_id <> NEW.site_id THEN
    RAISE EXCEPTION 'work_order_time_invalid';
  END IF;
  IF NEW.hold_id IS NOT NULL THEN
    SELECT * INTO h FROM work_order_hold WHERE id = NEW.hold_id;
    IF NOT FOUND OR h.work_order_id <> NEW.work_order_id THEN
      RAISE EXCEPTION 'work_order_time_invalid';
    END IF;
  END IF;
  -- Locked work takes only accepted late time and the historical hold
  -- stop derived from an accepted start in this transaction (WO rule 18).
  IF w.status IN ('closed', 'cancelled') AND NOT EXISTS (
    SELECT 1 FROM sync_conflict c
    WHERE c.route = 'review_queue' AND c.table_name = 'work_order_time'
      AND c.client_person_id = NEW.person_id::text
      AND (c.record_id = NEW.id OR (
        NEW.kind = 'stop' AND h.end_kind IS DISTINCT FROM 'undone'
        AND NEW.ended_at = h.started_at AND EXISTS (
          SELECT 1 FROM work_order_time t
          WHERE t.id = c.record_id AND t.kind = 'start'
            AND t.work_order_id = NEW.work_order_id AND t.person_id = NEW.person_id
            AND t.sync_txid = pg_current_xact_id() AND t.started_at < h.started_at
        )
      ))
  ) THEN
    RAISE EXCEPTION 'work_order_locked';
  END IF;
  IF coalesce(NEW.ended_at, NEW.started_at) > clock_timestamp() + interval '5 minutes' THEN
    RAISE EXCEPTION 'work_order_time_invalid';
  END IF;
  -- Complete stops timers only on work that is Complete (#383).
  IF NEW.stop_reason = 'completed' AND w.status <> 'complete' THEN
    RAISE EXCEPTION 'work_order_time_invalid';
  END IF;
  -- Each person logs their own time (WO rule 8); a hold stops anyone's, and
  -- so does whoever moves the work order into Complete in this transaction,
  -- for a timer that runs: a start at or before the stop with no counted
  -- stop since (an undone hold's stops don't count).
  IF NEW.person_id::text <> actor
     AND NOT (NEW.kind = 'stop' AND NEW.hold_id IS NOT NULL AND h.created_by = actor)
     AND NOT (NEW.kind = 'stop' AND NEW.stop_reason = 'completed'
       AND EXISTS (
         SELECT 1 FROM work_order_event e
         WHERE e.work_order_id = NEW.work_order_id AND e.to_status = 'complete'
           AND e.created_by = actor AND e.sync_txid = pg_current_xact_id()
       )
       AND EXISTS (
         SELECT 1 FROM work_order_time s
         WHERE s.work_order_id = NEW.work_order_id AND s.person_id = NEW.person_id
           AND s.kind = 'start' AND s.started_at <= NEW.ended_at
           AND NOT EXISTS (
             SELECT 1 FROM work_order_time t
             LEFT JOIN work_order_hold th ON th.id = t.hold_id
             WHERE t.work_order_id = s.work_order_id AND t.person_id = s.person_id
               AND t.kind = 'stop' AND t.ended_at <= NEW.ended_at
               AND (t.ended_at > s.started_at OR (
                 t.ended_at = s.started_at AND t.created_at > s.created_at
               ))
               AND th.end_kind IS DISTINCT FROM 'undone'
           )
       )) THEN
    RAISE EXCEPTION 'work_order_time_not_own';
  END IF;
  IF NEW.person_id::text = actor AND NOT hum_site_worker(NEW.site_id, actor) THEN
    RAISE EXCEPTION 'work_order_not_assigned';
  END IF;
  RETURN NEW;
END;
$$;
