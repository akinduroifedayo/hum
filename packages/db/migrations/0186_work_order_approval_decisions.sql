-- Deciding and reassigning a work order approval (#1488, Approval rules 2, 6,
-- 8 and 10 to 13), on the approvals of 0177. Adding a decision is what moves
-- its approval out of waiting, so the two never disagree and one approval has
-- one decision. A decision is add-only: a work order submitted again is asked
-- about in a new approval. No work order changes status here.
ALTER TABLE work_order_approval
  DROP CONSTRAINT work_order_approval_state_check,
  ADD CONSTRAINT work_order_approval_state_check
    CHECK (state IN ('waiting', 'approved', 'rejected', 'ended'));

CREATE TABLE work_order_approval_decision (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  approval_id uuid NOT NULL UNIQUE REFERENCES work_order_approval (id),
  decision text NOT NULL CHECK (decision IN ('approved', 'rejected')),
  reason text CHECK (reason = btrim(reason) AND length(reason) BETWEEN 1 AND 500),
  decided_as text NOT NULL CHECK (decided_as IN ('approver', 'backup')),
  -- They asked for the work themselves, and the rule allowed it (rule 11).
  own_request boolean NOT NULL,
  -- Stamped below from the approval and the work order at that moment.
  site_id uuid NOT NULL REFERENCES site (id),
  work_order_id uuid NOT NULL REFERENCES work_order (id),
  rule_id uuid NOT NULL REFERENCES approval_rule (id),
  rule_name text NOT NULL,
  estimated_cost numeric,
  sync_seq bigint NOT NULL DEFAULT nextval('hum_sync_seq'),
  sync_txid xid8 NOT NULL DEFAULT pg_current_xact_id(),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  created_by text NOT NULL DEFAULT hum_current_actor(),
  CONSTRAINT work_order_approval_decision_reason
    CHECK ((decision = 'rejected') = (reason IS NOT NULL))
);

-- Only a person decides or reassigns, writing as themselves (rule 12).
CREATE FUNCTION hum_approval_needs_person() RETURNS void
LANGUAGE plpgsql STABLE AS $$
BEGIN
  IF NOT hum_actor_is_person(hum_current_actor()) OR hum_is_agent(hum_current_actor()) THEN
    RAISE EXCEPTION 'work_order_approval_needs_person';
  END IF;
END;
$$;

CREATE FUNCTION hum_work_order_approval_decision_rules() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  asked work_order_approval%ROWTYPE;
BEGIN
  PERFORM hum_approval_needs_person();
  SELECT * INTO asked FROM work_order_approval WHERE id = NEW.approval_id FOR NO KEY UPDATE;
  IF asked.state IS DISTINCT FROM 'waiting' THEN
    RAISE EXCEPTION 'work_order_approval_over';
  END IF;
  NEW.site_id := asked.site_id;
  NEW.work_order_id := asked.work_order_id;
  NEW.rule_id := asked.rule_id;
  NEW.rule_name := asked.rule_name;
  NEW.estimated_cost := (SELECT w.estimated_cost FROM work_order w WHERE w.id = asked.work_order_id);
  NEW.created_at := clock_timestamp();
  RETURN NEW;
END;
$$;
CREATE TRIGGER hum_a_work_order_approval_decision_rules
  BEFORE INSERT ON work_order_approval_decision
  FOR EACH ROW EXECUTE FUNCTION hum_work_order_approval_decision_rules();

CREATE FUNCTION hum_work_order_approval_decided() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  UPDATE work_order_approval SET state = NEW.decision WHERE id = NEW.approval_id;
  INSERT INTO audit_entry (organisation_id, site_id, table_name, record_id, action,
                           after_value, sync_seq, created_at, created_by)
    SELECT s.organisation_id, NEW.site_id, TG_TABLE_NAME, NEW.id, 'create',
           to_jsonb(NEW), NEW.sync_seq, NEW.created_at, NEW.created_by
    FROM site s WHERE s.id = NEW.site_id;
  RETURN NULL;
END;
$$;
CREATE TRIGGER hum_work_order_approval_decided
  AFTER INSERT ON work_order_approval_decision
  FOR EACH ROW EXECUTE FUNCTION hum_work_order_approval_decided();

CREATE TRIGGER hum_add_only_no_change
  BEFORE UPDATE OR DELETE ON work_order_approval_decision
  FOR EACH ROW EXECUTE FUNCTION hum_add_only_no_change();
CREATE TRIGGER hum_add_only_no_truncate
  BEFORE TRUNCATE ON work_order_approval_decision
  FOR EACH STATEMENT EXECUTE FUNCTION hum_add_only_no_change();
CREATE TRIGGER hum_add_only_stamp
  BEFORE INSERT ON work_order_approval_decision
  FOR EACH ROW EXECUTE FUNCTION hum_add_only_stamp();

-- As 0177, except: a waiting approval can be reassigned to another person, a
-- decided state needs its decision, a rejected approval can end, and a decided
-- one takes a start made with no signal that arrives after the decision (rule 7).
CREATE OR REPLACE FUNCTION hum_work_order_approval_rules() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF OLD.state <> 'waiting'
       AND NOT (OLD.state = 'rejected' AND NEW.state = 'ended'
                AND NEW.started_event_id IS NOT DISTINCT FROM OLD.started_event_id)
       AND NOT (OLD.state IN ('approved', 'rejected')
                AND OLD.started_event_id IS NULL AND NEW.started_event_id IS NOT NULL
                AND to_jsonb(NEW) - 'started_event_id' = to_jsonb(OLD) - 'started_event_id') THEN
      RAISE EXCEPTION 'work_order_approval_over';
    END IF;
    IF (NEW.site_id, NEW.work_order_id, NEW.rule_id, NEW.rule_name,
        NEW.backup_person_id, NEW.forbid_own_request)
       IS DISTINCT FROM
       (OLD.site_id, OLD.work_order_id, OLD.rule_id, OLD.rule_name,
        OLD.backup_person_id, OLD.forbid_own_request)
       OR (OLD.started_event_id IS NOT NULL
           AND NEW.started_event_id IS DISTINCT FROM OLD.started_event_id) THEN
      RAISE EXCEPTION 'work_order_approval_fixed';
    END IF;
    IF (NEW.approver_person_id, NEW.approver_role)
       IS DISTINCT FROM (OLD.approver_person_id, OLD.approver_role) THEN
      IF OLD.state <> 'waiting' OR NEW.state <> 'waiting' OR NEW.approver_role IS NOT NULL
         OR NEW.approver_person_id = NEW.backup_person_id THEN
        RAISE EXCEPTION 'work_order_approval_fixed';
      END IF;
      PERFORM hum_approval_needs_person();
    END IF;
  ELSIF NOT EXISTS (SELECT 1 FROM work_order w JOIN approval_rule r ON r.site_id = w.site_id
                    WHERE w.id = NEW.work_order_id AND r.id = NEW.rule_id
                      AND w.site_id = NEW.site_id) THEN
    RAISE EXCEPTION 'work_order_approval_other_site';
  END IF;
  IF NEW.state IN ('approved', 'rejected') AND NOT EXISTS (
       SELECT 1 FROM work_order_approval_decision d
       WHERE d.approval_id = NEW.id AND d.decision = NEW.state) THEN
    RAISE EXCEPTION 'work_order_approval_undecided';
  END IF;
  IF NEW.started_event_id IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM work_order_event e
       WHERE e.id = NEW.started_event_id AND e.work_order_id = NEW.work_order_id
         AND e.to_status = 'in_progress') THEN
    RAISE EXCEPTION 'work_order_approval_not_a_start';
  END IF;
  RETURN NEW;
END;
$$;
