-- Rechecks of an abnormal reading (#1703, Hum M6.5).
--
-- A reading outside its step's limits stays open after the work linked to it
-- is finished, until a person records a normal reading after the repair, or a
-- person who may Close gives a reason to skip that. Both are kept here, beside
-- the original result, which never changes. A later reading outside the
-- limits is kept here too, so it never makes another finding. The table is
-- add-only and takes writes made with no signal.
--
-- What settles a finding is read from these rows by when each was made, not by
-- when it arrived (`hum_checklist_finding_settled_by`), so a late one gives the
-- same answer. Apps work it out the same way (`checklistFindings`).

CREATE TABLE checklist_finding_recheck (
  -- Made by the sender, so a replay names the same recheck.
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  site_id uuid NOT NULL REFERENCES site (id),
  -- The inspection the finding is on, and the reading that found it.
  work_order_id uuid NOT NULL REFERENCES work_order (id),
  result_id uuid NOT NULL REFERENCES checklist_result (id),
  -- That reading's step, stamped by Hum.
  step_id uuid NOT NULL REFERENCES checklist_step (id),
  kind text NOT NULL CHECK (kind IN ('reading', 'waiver')),
  reading numeric CHECK (reading BETWEEN -1e12 AND 1e12),
  reason text CHECK (
    reason = btrim(reason,
      U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF')
    AND length(reason) BETWEEN 1 AND 2000
  ),
  CONSTRAINT checklist_finding_recheck_shape CHECK (
    CASE kind WHEN 'reading' THEN reading IS NOT NULL AND reason IS NULL
              ELSE reading IS NULL AND reason IS NOT NULL END),
  -- When the person read or waived it, by the device's clock (never later than Hum's).
  recorded_at timestamptz NOT NULL,
  recorded_by_name text NOT NULL DEFAULT '',
  made_offline boolean NOT NULL DEFAULT false,
  sync_seq bigint NOT NULL DEFAULT nextval('hum_sync_seq'),
  sync_txid xid8 NOT NULL DEFAULT pg_current_xact_id(),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  created_by text NOT NULL DEFAULT hum_current_actor()
);
CREATE INDEX checklist_finding_recheck_site_sync_idx
  ON checklist_finding_recheck (site_id, sync_seq);
CREATE INDEX checklist_finding_recheck_step_idx
  ON checklist_finding_recheck (step_id, recorded_at);
CREATE INDEX checklist_finding_recheck_work_order_idx
  ON checklist_finding_recheck (work_order_id);

CREATE TRIGGER hum_add_only_no_change
  BEFORE UPDATE OR DELETE ON checklist_finding_recheck
  FOR EACH ROW EXECUTE FUNCTION hum_add_only_no_change();
CREATE TRIGGER hum_add_only_no_truncate
  BEFORE TRUNCATE ON checklist_finding_recheck
  FOR EACH STATEMENT EXECUTE FUNCTION hum_add_only_no_change();
CREATE TRIGGER hum_add_only_stamp BEFORE INSERT ON checklist_finding_recheck
  FOR EACH ROW EXECUTE FUNCTION hum_add_only_stamp();

-- Whether a person is making this change themselves: not Hum, an agent, an
-- integration, a machine feed, an import or an automation rule.
CREATE FUNCTION hum_acts_as_person() RETURNS boolean
LANGUAGE plpgsql STABLE AS $$
BEGIN
  RETURN coalesce(nullif(current_setting('hum.source', true), ''), 'person') = 'person'
    AND hum_actor_source(hum_current_actor()) = 'person'
    AND EXISTS (SELECT 1 FROM person p WHERE p.id::text = hum_current_actor());
END;
$$;

-- Whether a work order stood Complete or Closed at a time. A reopening since
-- doesn't undo what was read while it was finished.
CREATE FUNCTION hum_work_order_finished_at(work_order uuid, moment timestamptz) RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT coalesce((
    SELECT e.to_status IN ('complete', 'closed') FROM work_order_event e
    WHERE e.work_order_id = work_order AND e.to_status IS NOT NULL
      AND least(e.made_at, e.created_at) < moment
    ORDER BY e.sync_seq DESC LIMIT 1), false)
$$;

-- The recheck that settles a step's abnormal reading now: the latest made of
-- its waivers, its readings outside the limits and its normal readings taken
-- after the finding, while every work order that answers it was finished.
-- Null while that latest is outside the limits, or there is none.
CREATE FUNCTION hum_checklist_finding_settled_by(step uuid) RETURNS uuid
LANGUAGE sql STABLE AS $$
  WITH work AS (
    SELECT w.id FROM (
      SELECT f.id FROM work_order f WHERE f.follow_up_step_id = step
      UNION
      SELECT r.linked_work_order_id FROM checklist_finding_response r
      WHERE r.step_id = step AND r.linked_work_order_id IS NOT NULL
    ) link JOIN work_order w ON w.id = link.id
    WHERE w.status <> 'cancelled' AND w.deleted_at IS NULL AND w.undone_at IS NULL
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
      AND EXISTS (SELECT 1 FROM work)
      AND NOT EXISTS (
        SELECT 1 FROM work WHERE NOT hum_work_order_finished_at(work.id, m.recorded_at)))
    ORDER BY m.recorded_at DESC, m.outside DESC, m.kind, m.id DESC LIMIT 1
  ) latest
$$;

-- As in 0260, and a waiver in force with no work is a decision too: another
-- answer needs a new reading outside the limits first.
CREATE OR REPLACE FUNCTION hum_checklist_finding_decision(step uuid) RETURNS uuid
LANGUAGE sql STABLE AS $$
  SELECT coalesce((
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
  ), (
    SELECT c.id FROM checklist_finding_recheck c
    WHERE c.id = hum_checklist_finding_settled_by(step) AND c.kind = 'waiver'
      AND hum_checklist_finding_work(step) IS NULL
  ))
$$;

-- Every writer of a recheck. The inspection's row lock orders two of them, and
-- one against an answer to the same finding. It takes them after the
-- inspection is finished, and changes nothing on it.
CREATE FUNCTION hum_checklist_finding_recheck_rules() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  w work_order%ROWTYPE;
  r checklist_result%ROWTYPE;
  s checklist_step%ROWTYPE;
  role text := nullif(current_setting('hum.actor_role', true), '');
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
  IF NEW.kind = 'waiver' AND hum_checklist_finding_settled_by(s.id) IS NOT NULL THEN
    RAISE EXCEPTION 'checklist_finding_settled';
  END IF;
  NEW.recorded_at := least(coalesce(NEW.recorded_at, NEW.created_at), NEW.created_at);
  NEW.recorded_by_name := hum_actor_name(hum_current_actor());
  RETURN NEW;
END;
$$;

CREATE TRIGGER hum_a_checklist_finding_recheck_rules BEFORE INSERT ON checklist_finding_recheck
  FOR EACH ROW EXECUTE FUNCTION hum_checklist_finding_recheck_rules();
CREATE TRIGGER hum_undone_work_order
  BEFORE INSERT OR UPDATE OF work_order_id ON checklist_finding_recheck
  FOR EACH ROW EXECUTE FUNCTION hum_undone_work_order('work_order_id');
CREATE TRIGGER hum_checklist_finding_recheck_audit AFTER INSERT ON checklist_finding_recheck
  FOR EACH ROW EXECUTE FUNCTION hum_checklist_add_only_audit();
