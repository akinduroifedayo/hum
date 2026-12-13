ALTER TABLE pm
  ADD COLUMN switched_off_reason text,
  ADD COLUMN switched_off_by text,
  ADD COLUMN switched_off_by_name text,
  ADD COLUMN switched_off_at timestamptz,
  ADD COLUMN switched_off_by_import boolean NOT NULL DEFAULT false;

-- Until now only an import switched a PM off. Only the record stamp runs, so
-- the new columns sync without an audit entry for each row (as in 0075).
SELECT set_config('hum.actor', 'system:migration', true);
ALTER TABLE pm DISABLE TRIGGER USER;
ALTER TABLE pm ENABLE TRIGGER hum_record_stamp;
UPDATE pm SET switched_off_reason = 'import', switched_off_by = created_by,
  switched_off_by_name = hum_actor_name(created_by), switched_off_at = created_at,
  switched_off_by_import = true
WHERE switched_off;
ALTER TABLE pm ENABLE TRIGGER USER;

ALTER TABLE pm ADD CONSTRAINT pm_switched_off_reason
  CHECK (switched_off = (switched_off_reason IS NOT NULL));

CREATE OR REPLACE FUNCTION hum_pm_import_state() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF current_setting('hum.source', true) = 'import' THEN
    NEW.switched_off := true;
    NEW.switched_off_reason := 'import';
    NEW.schedule := NULL;
    NEW.next_due_on := NULL;
    NEW.next_check_on := NULL;
  END IF;
  RETURN NEW;
END;
$$;

CREATE FUNCTION hum_pm_switch() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT NEW.switched_off THEN
    NEW.switched_off_by := NULL;
    NEW.switched_off_by_name := NULL;
    NEW.switched_off_at := NULL;
    NEW.switched_off_by_import := false;
  ELSIF TG_OP = 'UPDATE' AND OLD.switched_off THEN
    NEW.switched_off_by := OLD.switched_off_by;
    NEW.switched_off_by_name := OLD.switched_off_by_name;
    NEW.switched_off_at := OLD.switched_off_at;
    NEW.switched_off_by_import := OLD.switched_off_by_import;
  ELSE
    NEW.switched_off_by := hum_current_actor();
    NEW.switched_off_by_name := hum_actor_name(hum_current_actor());
    NEW.switched_off_at := clock_timestamp();
    NEW.switched_off_by_import :=
      coalesce(current_setting('hum.source', true) = 'import', false);
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER hum_b_pm_switch BEFORE INSERT OR UPDATE ON pm
  FOR EACH ROW EXECUTE FUNCTION hum_pm_switch();

ALTER TABLE pm_cycle_outcome
  ADD COLUMN switched_off_by text,
  ADD COLUMN switched_off_by_name text,
  ADD COLUMN switched_off_at timestamptz;

CREATE FUNCTION hum_pm_outcome_switch() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  SELECT p.switched_off_by, p.switched_off_by_name, p.switched_off_at
    INTO NEW.switched_off_by, NEW.switched_off_by_name, NEW.switched_off_at
    FROM pm p WHERE p.id = NEW.pm_id;
  RETURN NEW;
END;
$$;
CREATE TRIGGER hum_a_pm_outcome_switch BEFORE INSERT ON pm_cycle_outcome
  FOR EACH ROW WHEN (NEW.outcome = 'switched_off')
  EXECUTE FUNCTION hum_pm_outcome_switch();

CREATE OR REPLACE FUNCTION hum_event_reason_key() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.reason_message_key := CASE
    WHEN NEW.kind = 'closed' AND hum_current_actor() = 'system:auto-close'
      THEN 'session.records.automaticClose'
    WHEN NEW.kind = 'cancelled' AND hum_current_actor() = 'system:pm'
      THEN 'session.records.assetRetired'
    WHEN NEW.kind = 'reopened' AND current_setting('hum.late_reopen', true) = 'true'
      THEN 'session.review.LATE_ENTRY_REOPEN_REASON'
    END;
  RETURN NEW;
END;
$$;
