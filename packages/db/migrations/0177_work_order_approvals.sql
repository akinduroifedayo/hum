-- Work order approvals (#1481, Approval rules 4 to 7, 9 and 12): one row for
-- each time a rule asked someone about a work order. No row is made for work
-- already here. Phones don't sync this table, so a work order's own row and
-- version stay as earlier phones read them.
CREATE TABLE work_order_approval (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  site_id uuid NOT NULL REFERENCES site (id),
  work_order_id uuid NOT NULL REFERENCES work_order (id),
  rule_id uuid NOT NULL REFERENCES approval_rule (id),
  -- The rule as it was when it asked: a later edit asks only about later work.
  rule_name text NOT NULL,
  approver_person_id uuid REFERENCES person (id),
  approver_role text,
  backup_person_id uuid NOT NULL REFERENCES person (id),
  forbid_own_request boolean NOT NULL,
  state text NOT NULL DEFAULT 'waiting' CHECK (state IN ('waiting', 'ended')),
  end_cause text CHECK (end_cause IN
    ('cancelled', 'rule_off', 'rule_removed', 'site_off', 'replaced')),
  -- The first start, when it came before a decision. Once set it stays.
  started_event_id uuid REFERENCES work_order_event (id),
  version integer NOT NULL DEFAULT 1,
  field_versions jsonb NOT NULL DEFAULT '{}'::jsonb,
  sync_seq bigint NOT NULL DEFAULT 0,
  sync_txid xid8 NOT NULL DEFAULT pg_current_xact_id(),
  deleted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by text NOT NULL DEFAULT '',
  CONSTRAINT work_order_approval_one_approver
    CHECK (num_nonnulls(approver_person_id, approver_role) = 1),
  CONSTRAINT work_order_approval_end_cause
    CHECK ((state = 'ended') = (end_cause IS NOT NULL)),
  CONSTRAINT work_order_approval_kept CHECK (deleted_at IS NULL)
);
CREATE INDEX work_order_approval_work_order_idx
  ON work_order_approval (work_order_id, created_at);
CREATE UNIQUE INDEX work_order_approval_waiting_once
  ON work_order_approval (work_order_id) WHERE state = 'waiting';
CREATE INDEX work_order_approval_waiting_idx
  ON work_order_approval (site_id, rule_id) WHERE state = 'waiting';

CREATE FUNCTION hum_work_order_approval_rules() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF OLD.state <> 'waiting' THEN
      RAISE EXCEPTION 'work_order_approval_over';
    END IF;
    IF (NEW.site_id, NEW.work_order_id, NEW.rule_id, NEW.rule_name,
        NEW.approver_person_id, NEW.approver_role, NEW.backup_person_id,
        NEW.forbid_own_request)
       IS DISTINCT FROM
       (OLD.site_id, OLD.work_order_id, OLD.rule_id, OLD.rule_name,
        OLD.approver_person_id, OLD.approver_role, OLD.backup_person_id,
        OLD.forbid_own_request)
       OR (OLD.started_event_id IS NOT NULL
           AND NEW.started_event_id IS DISTINCT FROM OLD.started_event_id) THEN
      RAISE EXCEPTION 'work_order_approval_fixed';
    END IF;
  ELSIF NOT EXISTS (SELECT 1 FROM work_order w JOIN approval_rule r ON r.site_id = w.site_id
                    WHERE w.id = NEW.work_order_id AND r.id = NEW.rule_id
                      AND w.site_id = NEW.site_id) THEN
    RAISE EXCEPTION 'work_order_approval_other_site';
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
CREATE TRIGGER hum_a_work_order_approval_rules
  BEFORE INSERT OR UPDATE ON work_order_approval
  FOR EACH ROW EXECUTE FUNCTION hum_work_order_approval_rules();

SELECT hum_attach_record_table('work_order_approval');
