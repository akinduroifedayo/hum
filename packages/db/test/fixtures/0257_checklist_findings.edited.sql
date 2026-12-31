-- What people decide about a finding on an inspection (#1701, Hum M6.5).
--
-- A finding is a recorded checklist result: a Fail, or a reading outside its
-- step's limits. Steps freeze at the first result (0041), so the result and
-- its limits already hold the condition as it was, and nothing copies them.
-- This table keeps the answers beside it: a link to the work that fixes it,
-- or, for a failed step, a reason why nothing is needed. It is add-only and
-- written from phones with no signal. A follow-up raised from a step
-- (`work_order.follow_up_step_id`) is a link of its own.

CREATE TABLE checklist_finding_response (
  -- Made on the phone, so a replay names the same response.
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  site_id uuid NOT NULL REFERENCES site (id),
  -- The inspection the result is on.
  work_order_id uuid NOT NULL REFERENCES work_order (id),
  result_id uuid NOT NULL REFERENCES checklist_result (id),
  -- The result's step, stamped by Hum.
  step_id uuid NOT NULL REFERENCES checklist_step (id),
  kind text NOT NULL CHECK (kind IN ('link', 'no_action')),
  linked_work_order_id uuid REFERENCES work_order (id),
  reason text CHECK (
    reason = btrim(reason,
      U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF')
    AND length(reason) BETWEEN 1 AND 2000
  ),
  CONSTRAINT checklist_finding_response_shape CHECK (
    CASE kind WHEN 'link' THEN linked_work_order_id IS NOT NULL AND reason IS NULL
              ELSE linked_work_order_id IS NULL AND reason IS NOT NULL END),
  CONSTRAINT checklist_finding_response_other_work CHECK (linked_work_order_id <> work_order_id),
  -- When the person decided, by the device's clock (never later than Hum's).
  decided_at timestamptz NOT NULL,
  decided_by_name text NOT NULL DEFAULT '',
  made_offline boolean NOT NULL DEFAULT false,
  sync_seq bigint NOT NULL DEFAULT nextval('hum_sync_seq'),
  sync_txid xid8 NOT NULL DEFAULT pg_current_xact_id(),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  created_by text NOT NULL DEFAULT hum_current_actor()
);
CREATE INDEX checklist_finding_response_site_sync_idx
  ON checklist_finding_response (site_id, sync_seq);
CREATE INDEX checklist_finding_response_step_idx
  ON checklist_finding_response (step_id, sync_seq);
CREATE INDEX checklist_finding_response_work_order_idx
  ON checklist_finding_response (work_order_id);
CREATE INDEX checklist_finding_response_linked_idx
  ON checklist_finding_response (linked_work_order_id) WHERE linked_work_order_id IS NOT NULL;
-- The follow-ups raised from a step, asked before every new link.
CREATE INDEX work_order_follow_up_step_idx ON work_order (follow_up_step_id)
  WHERE follow_up_step_id IS NOT NULL;

CREATE TRIGGER hum_add_only_no_change
  BEFORE UPDATE OR DELETE ON checklist_finding_response
  FOR EACH ROW EXECUTE FUNCTION hum_add_only_no_change();
CREATE TRIGGER hum_add_only_no_truncate
  BEFORE TRUNCATE ON checklist_finding_response
  FOR EACH STATEMENT EXECUTE FUNCTION hum_add_only_no_change();
CREATE TRIGGER hum_add_only_stamp BEFORE INSERT ON checklist_finding_response
  FOR EACH ROW EXECUTE FUNCTION hum_add_only_stamp();

-- The work that answers a step's finding now: a follow-up raised from it, or
-- work linked to it. Cancelled work answers nothing.
CREATE FUNCTION hum_checklist_finding_work(step uuid) RETURNS uuid
LANGUAGE sql STABLE AS $$
  SELECT w.id FROM (
    SELECT f.id FROM work_order f WHERE f.follow_up_step_id = step
    UNION ALL
    SELECT r.linked_work_order_id FROM checklist_finding_response r
    WHERE r.step_id = step AND r.linked_work_order_id IS NOT NULL
  ) link JOIN work_order w ON w.id = link.id
  WHERE w.status <> 'cancelled' AND w.deleted_at IS NULL AND w.undone_at IS NULL
  ORDER BY w.status IN ('complete', 'closed'), w.created_at, w.id LIMIT 1
$$;

-- The reason in force that a failed step needs no action. A link or a
-- follow-up that came after it replaced it for good, even once that work is
-- cancelled, as the finding's status shows.
CREATE FUNCTION hum_checklist_finding_decision(step uuid) RETURNS uuid
LANGUAGE sql STABLE AS $$
  SELECT r.id FROM checklist_finding_response r
  WHERE r.step_id = step AND r.kind = 'no_action'
    AND hum_checklist_finding_work(step) IS NULL
    AND NOT EXISTS (
      SELECT 1 FROM checklist_finding_response l
      WHERE l.step_id = step AND l.kind = 'link' AND l.created_at > r.created_at)
    AND NOT EXISTS (
      SELECT 1 FROM work_order f
      WHERE f.follow_up_step_id = step AND f.created_at > r.created_at
        AND f.deleted_at IS NULL AND f.undone_at IS NULL)
  ORDER BY r.created_at DESC, r.id LIMIT 1
$$;

-- Every writer of a response. The inspection's row lock orders two answers to
-- one finding, and an answer against a follow-up raised from its step.
CREATE FUNCTION hum_checklist_finding_response_rules() RETURNS trigger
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

CREATE TRIGGER hum_a_checklist_finding_response_rules BEFORE INSERT ON checklist_finding_response
  FOR EACH ROW EXECUTE FUNCTION hum_checklist_finding_response_rules();
CREATE TRIGGER hum_undone_work_order
  BEFORE INSERT OR UPDATE OF linked_work_order_id, work_order_id ON checklist_finding_response
  FOR EACH ROW EXECUTE FUNCTION hum_undone_work_order('linked_work_order_id', 'work_order_id');
CREATE TRIGGER hum_checklist_finding_response_audit AFTER INSERT ON checklist_finding_response
  FOR EACH ROW EXECUTE FUNCTION hum_checklist_add_only_audit();
