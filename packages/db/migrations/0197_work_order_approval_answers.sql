-- Submitting rejected work again, and starts made with no signal that arrive
-- after a rejection (#1488, Approval rules 5 to 8), on the approvals of 0177
-- and the decisions of 0186.

-- The order the approvals of one work order were asked in. `created_at` is
-- when the transaction began, so one that waited for the work order's row can
-- be dated before the approval it follows.
CREATE SEQUENCE work_order_approval_asked_order;
ALTER TABLE work_order_approval ADD COLUMN asked_order bigint;
ALTER TABLE work_order_approval DISABLE TRIGGER USER;
UPDATE work_order_approval a SET asked_order = o.place
  FROM (SELECT id, row_number() OVER (ORDER BY created_at, id) AS place
        FROM work_order_approval) o
  WHERE o.id = a.id;
ALTER TABLE work_order_approval ENABLE TRIGGER USER;
SELECT setval('work_order_approval_asked_order',
              (SELECT count(*) + 1 FROM work_order_approval), false);
ALTER TABLE work_order_approval
  ALTER COLUMN asked_order SET DEFAULT nextval('work_order_approval_asked_order'),
  ALTER COLUMN asked_order SET NOT NULL,
  -- The rejected approval this one was submitted again from (rule 8). Once
  -- only, so pressing it twice asks once.
  ADD COLUMN resubmitted_from uuid UNIQUE REFERENCES work_order_approval (id),
  -- What the rule asked for and what the work was when it matched, as
  -- `ApprovalMatch`. Null on a row from before this migration: unknown, and
  -- never read from the rule, which may have changed since.
  ADD COLUMN matched jsonb,
  DROP CONSTRAINT work_order_approval_end_cause_check,
  ADD CONSTRAINT work_order_approval_end_cause_check CHECK (end_cause IN
    ('cancelled', 'rule_off', 'rule_removed', 'site_off', 'replaced', 'no_longer_needed'));
ALTER SEQUENCE work_order_approval_asked_order OWNED BY work_order_approval.asked_order;
CREATE INDEX work_order_approval_latest_idx
  ON work_order_approval (work_order_id, asked_order DESC);

CREATE FUNCTION hum_work_order_approval_order_rules() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF (NEW.asked_order, NEW.resubmitted_from, NEW.matched)
       IS DISTINCT FROM (OLD.asked_order, OLD.resubmitted_from, OLD.matched) THEN
      RAISE EXCEPTION 'work_order_approval_fixed';
    END IF;
  ELSIF NEW.resubmitted_from IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM work_order_approval a
       WHERE a.id = NEW.resubmitted_from AND a.work_order_id = NEW.work_order_id
         AND a.state = 'rejected') THEN
    RAISE EXCEPTION 'work_order_approval_not_rejected';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER hum_a_work_order_approval_order_rules
  BEFORE INSERT OR UPDATE ON work_order_approval
  FOR EACH ROW EXECUTE FUNCTION hum_work_order_approval_order_rules();

-- What has to change before rejected work can be submitted again (rule 8).
-- Of its parts, how many were asked for: a pick or a delivery changes nothing.
CREATE FUNCTION hum_work_order_decided_on(work_order uuid) RETURNS jsonb
LANGUAGE sql STABLE AS $$
  SELECT jsonb_build_object(
    'title', w.title, 'description', w.description, 'work_type', w.work_type,
    'asset_id', w.asset_id, 'location_id', w.location_id,
    'estimated_cost', w.estimated_cost,
    'parts', (SELECT coalesce(jsonb_object_agg(p.part_id, p.requested), '{}'::jsonb)
              FROM (SELECT b.part_id, sum(r.requested) AS requested
                    FROM work_order_part_reservation r JOIN part_bin b ON b.id = r.part_bin_id
                    WHERE r.work_order_id = w.id AND r.deleted_at IS NULL
                    GROUP BY b.part_id) p))
  FROM work_order w WHERE w.id = work_order;
$$;

-- Null on a decision made before this migration, which then holds nothing back.
ALTER TABLE work_order_approval_decision ADD COLUMN decided_on jsonb;
CREATE FUNCTION hum_work_order_approval_decided_on() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  NEW.decided_on := hum_work_order_decided_on(NEW.work_order_id);
  RETURN NEW;
END;
$$;
-- After hum_a_work_order_approval_decision_rules, which names the work order.
CREATE TRIGGER hum_b_work_order_approval_decided_on
  BEFORE INSERT ON work_order_approval_decision
  FOR EACH ROW EXECUTE FUNCTION hum_work_order_approval_decided_on();

-- Who Hum has told of a rejection that stops a start, from the first answer
-- that carried it to them. A phone's word on when it was offline proves
-- nothing, so this decides whether its late start stands (rule 7).
CREATE TABLE work_order_approval_told (
  approval_id uuid NOT NULL REFERENCES work_order_approval (id),
  person_id uuid NOT NULL REFERENCES person (id),
  told_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (approval_id, person_id)
);
