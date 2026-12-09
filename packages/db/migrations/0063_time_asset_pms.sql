ALTER TABLE site ADD COLUMN pm_tolerance_share double precision NOT NULL DEFAULT 0.1
  CHECK (pm_tolerance_share >= 0 AND pm_tolerance_share < 1);

CREATE TABLE pm (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  site_id uuid NOT NULL REFERENCES site(id),
  asset_id uuid NOT NULL REFERENCES asset(id),
  title text NOT NULL CHECK (length(btrim(title)) BETWEEN 1 AND 200),
  work_type text NOT NULL DEFAULT 'preventive' CHECK (work_type = 'preventive'),
  sub_type_id uuid REFERENCES work_sub_type(id),
  mode text NOT NULL DEFAULT 'fixed' CHECK (mode IN ('fixed', 'floating')),
  interval_days integer NOT NULL CHECK (interval_days > 0),
  start_on date NOT NULL,
  lead_days integer NOT NULL CHECK (lead_days >= 0 AND lead_days < interval_days),
  estimated_hours numeric(6, 2) CHECK (estimated_hours > 0 AND estimated_hours <= 9999),
  default_crew_id uuid REFERENCES site_crew(id),
  urgency text NOT NULL DEFAULT 'normal' CHECK (urgency IN ('low', 'normal', 'high', 'emergency')),
  tolerance_share double precision CHECK (tolerance_share >= 0 AND tolerance_share < 1),
  switched_off boolean NOT NULL DEFAULT false,
  schedule jsonb,
  next_due_on date,
  next_check_on date,
  cycle_index integer NOT NULL DEFAULT 1 CHECK (cycle_index > 0),
  version integer NOT NULL DEFAULT 1,
  field_versions jsonb NOT NULL DEFAULT '{}'::jsonb,
  sync_seq bigint NOT NULL DEFAULT 0,
  sync_txid xid8 NOT NULL DEFAULT pg_current_xact_id(),
  deleted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by text NOT NULL DEFAULT '',
  UNIQUE (site_id, id)
);
CREATE INDEX pm_site_sync ON pm(site_id, sync_seq);
CREATE INDEX pm_next_check ON pm(next_check_on) WHERE deleted_at IS NULL;

CREATE FUNCTION hum_pm_import_state() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF current_setting('hum.source', true) = 'import' THEN
    NEW.switched_off := true;
    NEW.schedule := NULL;
    NEW.next_due_on := NULL;
    NEW.next_check_on := NULL;
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER hum_a_pm_import_state BEFORE INSERT ON pm
  FOR EACH ROW EXECUTE FUNCTION hum_pm_import_state();
SELECT hum_attach_record_table('pm');

ALTER TABLE work_order
  ADD COLUMN pm_id uuid,
  ADD COLUMN pm_cycle_index integer,
  ADD COLUMN pm_due_on date,
  ADD COLUMN pm_version integer,
  ADD COLUMN pm_tolerance_days double precision,
  ADD COLUMN pm_cycle_ended boolean NOT NULL DEFAULT false,
  ADD FOREIGN KEY (site_id, pm_id) REFERENCES pm(site_id, id),
  ADD CONSTRAINT work_order_pm_shape CHECK (
    (pm_id IS NULL AND pm_cycle_index IS NULL AND pm_due_on IS NULL
      AND pm_version IS NULL AND pm_tolerance_days IS NULL AND NOT pm_cycle_ended)
    OR (pm_id IS NOT NULL AND pm_cycle_index IS NOT NULL AND pm_cycle_index > 0
      AND pm_due_on IS NOT NULL AND pm_version IS NOT NULL AND pm_version > 0
      AND pm_tolerance_days IS NOT NULL AND pm_tolerance_days >= 0 AND work_type = 'preventive')
  );

CREATE UNIQUE INDEX work_order_pm_cycle ON work_order(pm_id, pm_cycle_index)
  WHERE pm_id IS NOT NULL;
-- Complete ends the PM cycle permanently, even if the order is reopened for rework.
CREATE UNIQUE INDEX work_order_one_open_pm ON work_order(pm_id)
  WHERE pm_id IS NOT NULL AND NOT pm_cycle_ended AND deleted_at IS NULL
    AND status NOT IN ('complete', 'closed', 'cancelled');

CREATE FUNCTION hum_work_order_pm_stamp() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND
    (NEW.pm_id, NEW.pm_cycle_index, NEW.pm_due_on, NEW.pm_version, NEW.pm_tolerance_days)
    IS DISTINCT FROM
    (OLD.pm_id, OLD.pm_cycle_index, OLD.pm_due_on, OLD.pm_version, OLD.pm_tolerance_days)
  THEN
    RAISE EXCEPTION 'work_order_pm_origin_fixed';
  END IF;
  IF NEW.pm_id IS NOT NULL THEN
    IF NEW.work_type <> 'preventive' THEN
      RAISE EXCEPTION 'work_order_locked';
    END IF;
    NEW.pm_cycle_ended := (TG_OP = 'UPDATE' AND OLD.pm_cycle_ended)
      OR NEW.status IN ('complete', 'closed', 'cancelled');
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER hum_a_work_order_pm_stamp BEFORE INSERT OR UPDATE ON work_order
  FOR EACH ROW EXECUTE FUNCTION hum_work_order_pm_stamp();

CREATE TABLE pm_cycle_outcome (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  site_id uuid NOT NULL REFERENCES site(id),
  pm_id uuid NOT NULL,
  cycle_index integer NOT NULL CHECK (cycle_index > 0),
  due_on date NOT NULL,
  ended_on date NOT NULL,
  work_order_id uuid REFERENCES work_order(id),
  outcome text NOT NULL CHECK (outcome IN ('on_time', 'early', 'late', 'overdue', 'skipped', 'paused', 'switched_off')),
  reason text,
  sync_seq bigint NOT NULL DEFAULT nextval('hum_sync_seq'),
  sync_txid xid8 NOT NULL DEFAULT pg_current_xact_id(),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  created_by text NOT NULL DEFAULT hum_current_actor(),
  FOREIGN KEY (site_id, pm_id) REFERENCES pm(site_id, id),
  UNIQUE (pm_id, cycle_index),
  UNIQUE (pm_id, due_on)
);
CREATE INDEX pm_cycle_outcome_site_sync ON pm_cycle_outcome(site_id, sync_seq);
CREATE TRIGGER hum_add_only_no_change BEFORE UPDATE OR DELETE ON pm_cycle_outcome
  FOR EACH ROW EXECUTE FUNCTION hum_add_only_no_change();
CREATE TRIGGER hum_add_only_no_truncate BEFORE TRUNCATE ON pm_cycle_outcome
  FOR EACH STATEMENT EXECUTE FUNCTION hum_add_only_no_change();
CREATE TRIGGER hum_add_only_stamp BEFORE INSERT ON pm_cycle_outcome
  FOR EACH ROW EXECUTE FUNCTION hum_add_only_stamp();
CREATE TRIGGER pm_cycle_outcome_audit AFTER INSERT ON pm_cycle_outcome
  FOR EACH ROW EXECUTE FUNCTION hum_meter_fact_audit();
