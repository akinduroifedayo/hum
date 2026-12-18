-- A posted cycle count records the observation and its stock valuation.
CREATE TABLE part_bin_count (
  id uuid PRIMARY KEY,
  site_id uuid NOT NULL REFERENCES site (id),
  part_bin_id uuid NOT NULL REFERENCES part_bin (id),
  counted_at timestamptz NOT NULL,
  observed_balance_version integer NOT NULL CHECK (observed_balance_version >= 0),
  previous_on_hand numeric(14, 3) NOT NULL,
  counted_on_hand numeric(14, 3) NOT NULL CHECK (counted_on_hand >= 0),
  unit_cost numeric(14, 4) NOT NULL CHECK (unit_cost >= 0),
  variance numeric(16, 4) NOT NULL,
  reason text NOT NULL CHECK (length(reason) BETWEEN 1 AND 500 AND reason = btrim(reason)),
  version integer NOT NULL DEFAULT 1,
  field_versions jsonb NOT NULL DEFAULT '{}'::jsonb,
  sync_seq bigint NOT NULL DEFAULT 0,
  sync_txid xid8 NOT NULL DEFAULT pg_current_xact_id(),
  deleted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by text NOT NULL DEFAULT '',
  UNIQUE (id, site_id, part_bin_id)
);
CREATE INDEX part_bin_count_bin_time_idx ON part_bin_count (part_bin_id, counted_at DESC);
SELECT hum_attach_record_table('part_bin_count');

CREATE FUNCTION hum_part_bin_count_rules() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP <> 'INSERT' THEN
    RAISE EXCEPTION 'part_bin_count_immutable';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM part_bin b WHERE b.id = NEW.part_bin_id
      AND b.site_id = NEW.site_id AND b.deleted_at IS NULL) THEN
    RAISE EXCEPTION 'part_bin_count_scope';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER hum_a_part_bin_count_rules
  BEFORE INSERT OR UPDATE OR DELETE ON part_bin_count
  FOR EACH ROW EXECUTE FUNCTION hum_part_bin_count_rules();

-- Links consecutive on-hand versions only for issue and return movements.
-- Other stock writes break the chain and require a recount.
CREATE TABLE part_bin_count_movement (
  movement_id uuid PRIMARY KEY REFERENCES part_movement (id),
  site_id uuid NOT NULL REFERENCES site (id),
  part_bin_id uuid NOT NULL REFERENCES part_bin (id),
  previous_version integer NOT NULL CHECK (previous_version >= 0),
  balance_version integer NOT NULL CHECK (balance_version > previous_version),
  delta numeric(14, 3) NOT NULL CHECK (delta <> 0),
  sync_seq bigint NOT NULL DEFAULT nextval('hum_sync_seq'),
  sync_txid xid8 NOT NULL DEFAULT pg_current_xact_id(),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  created_by text NOT NULL DEFAULT hum_current_actor(),
  UNIQUE (part_bin_id, balance_version)
);

ALTER TABLE sync_conflict DROP CONSTRAINT sync_conflict_late_reason_check;
ALTER TABLE sync_conflict ADD CONSTRAINT sync_conflict_late_reason_check
  CHECK (late_reason IN ('retired', 'access_ended', 'closed', 'cancelled',
                         'completed', 'signed_off', 'count_discrepancy', 'count_timing', 'count_replayed'));

-- A pre-count offline movement retains its charge and links the count whose
-- variance it offsets. Its physical delta is already reflected in that count.
ALTER TABLE part_movement
  ADD COLUMN counted_in_id uuid,
  ADD FOREIGN KEY (counted_in_id, site_id, part_bin_id)
    REFERENCES part_bin_count (id, site_id, part_bin_id);

-- A reversal is a second, immutable stock entry tied to its original count.
CREATE TABLE part_bin_count_reversal (
  count_id uuid PRIMARY KEY,
  site_id uuid NOT NULL REFERENCES site (id),
  part_bin_id uuid NOT NULL,
  adjustment numeric(14, 3) NOT NULL,
  variance numeric(16, 4) NOT NULL,
  reason text NOT NULL CHECK (length(btrim(reason)) BETWEEN 1 AND 500),
  reviewer_id text NOT NULL,
  reversed_at timestamptz NOT NULL DEFAULT now(),
  sync_seq bigint NOT NULL DEFAULT nextval('hum_sync_seq'),
  sync_txid xid8 NOT NULL DEFAULT pg_current_xact_id(),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  created_by text NOT NULL DEFAULT hum_current_actor(),
  FOREIGN KEY (count_id, site_id, part_bin_id)
    REFERENCES part_bin_count (id, site_id, part_bin_id)
);
CREATE TRIGGER hum_a_part_bin_count_reversal_rules
  BEFORE INSERT ON part_bin_count_reversal
  FOR EACH ROW EXECUTE FUNCTION hum_part_bin_count_rules();

CREATE TRIGGER hum_add_only_stamp BEFORE INSERT ON part_bin_count_movement
  FOR EACH ROW EXECUTE FUNCTION hum_add_only_stamp();
CREATE TRIGGER hum_add_only_no_change BEFORE UPDATE OR DELETE ON part_bin_count_movement
  FOR EACH ROW EXECUTE FUNCTION hum_add_only_no_change();
CREATE TRIGGER hum_add_only_no_truncate BEFORE TRUNCATE ON part_bin_count_movement
  FOR EACH STATEMENT EXECUTE FUNCTION hum_add_only_no_change();

CREATE TRIGGER hum_add_only_stamp BEFORE INSERT ON part_bin_count_reversal
  FOR EACH ROW EXECUTE FUNCTION hum_add_only_stamp();
CREATE TRIGGER hum_add_only_no_change BEFORE UPDATE OR DELETE ON part_bin_count_reversal
  FOR EACH ROW EXECUTE FUNCTION hum_add_only_no_change();
CREATE TRIGGER hum_add_only_no_truncate BEFORE TRUNCATE ON part_bin_count_reversal
  FOR EACH STATEMENT EXECUTE FUNCTION hum_add_only_no_change();

CREATE FUNCTION hum_part_bin_count_reversal_audit() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO audit_entry (organisation_id, site_id, table_name, record_id, action,
                           before_value, after_value, sync_seq, created_at, created_by)
  SELECT s.organisation_id, NEW.site_id, TG_TABLE_NAME, NEW.count_id, 'create', NULL,
         to_jsonb(NEW), NEW.sync_seq, NEW.created_at, NEW.created_by
  FROM site s WHERE s.id = NEW.site_id;
  RETURN NULL;
END;
$$;

CREATE TRIGGER hum_part_bin_count_reversal_audit AFTER INSERT ON part_bin_count_reversal
  FOR EACH ROW EXECUTE FUNCTION hum_part_bin_count_reversal_audit();

-- One explicit count assignment grants only this guest, bin and work order.
-- Use a fresh assignment ID for reassignment so old offline work cannot transfer.
CREATE TABLE work_order_bin_count_assignment (
  id uuid PRIMARY KEY,
  site_id uuid NOT NULL REFERENCES site (id),
  work_order_id uuid NOT NULL REFERENCES work_order (id),
  part_bin_id uuid NOT NULL REFERENCES part_bin (id),
  guest_id uuid NOT NULL REFERENCES person (id),
  version integer NOT NULL DEFAULT 1,
  field_versions jsonb NOT NULL DEFAULT '{}'::jsonb,
  sync_seq bigint NOT NULL DEFAULT 0,
  sync_txid xid8 NOT NULL DEFAULT pg_current_xact_id(),
  deleted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by text NOT NULL DEFAULT ''
);
CREATE INDEX work_order_bin_count_assignment_guest_idx
  ON work_order_bin_count_assignment (site_id, guest_id, work_order_id)
  WHERE deleted_at IS NULL;
SELECT hum_attach_record_table('work_order_bin_count_assignment');

CREATE FUNCTION hum_work_order_bin_count_assignment_scope() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF (NEW.id, NEW.site_id, NEW.work_order_id, NEW.part_bin_id, NEW.guest_id)
       IS DISTINCT FROM
       (OLD.id, OLD.site_id, OLD.work_order_id, OLD.part_bin_id, OLD.guest_id)
       OR (OLD.deleted_at IS NOT NULL AND NEW.deleted_at IS NULL) THEN
      RAISE EXCEPTION 'bin_count_assignment_immutable';
    END IF;
    RETURN NEW;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM work_order w
    JOIN part_bin b ON b.id = NEW.part_bin_id AND b.site_id = w.site_id
      AND b.deleted_at IS NULL
    WHERE w.id = NEW.work_order_id AND w.site_id = NEW.site_id
      AND w.deleted_at IS NULL AND w.assignee_ids ? NEW.guest_id::text
      AND hum_site_guest(w.site_id, NEW.guest_id::text)
  ) THEN
    RAISE EXCEPTION 'bin_count_assignment_scope';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER hum_a_bin_count_assignment_scope BEFORE INSERT OR UPDATE
  ON work_order_bin_count_assignment
  FOR EACH ROW EXECUTE FUNCTION hum_work_order_bin_count_assignment_scope();
