ALTER TABLE part ADD COLUMN tracks_serial_spares boolean NOT NULL DEFAULT false;

CREATE TABLE serial_spare_repair_cycle (
  id uuid PRIMARY KEY,
  site_id uuid NOT NULL REFERENCES site (id),
  part_id uuid NOT NULL REFERENCES part (id),
  part_bin_id uuid NOT NULL REFERENCES part_bin (id),
  repair_work_order_id uuid NOT NULL REFERENCES work_order (id),
  repair_cost_id uuid UNIQUE REFERENCES work_order_other_cost (id),
  original_issue_id uuid NOT NULL UNIQUE REFERENCES part_movement (id),
  serial_number text NOT NULL CHECK (serial_number = btrim(serial_number) AND length(serial_number) BETWEEN 1 AND 120),
  superseded_at timestamptz,
  version integer NOT NULL DEFAULT 1,
  field_versions jsonb NOT NULL DEFAULT '{}'::jsonb,
  sync_seq bigint NOT NULL DEFAULT 0,
  sync_txid xid8 NOT NULL DEFAULT pg_current_xact_id(),
  deleted_at timestamptz CHECK (deleted_at IS NULL),
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by text NOT NULL DEFAULT '',
  UNIQUE (id, site_id)
);
CREATE INDEX serial_spare_repair_cycle_site_sync ON serial_spare_repair_cycle (site_id, sync_seq);
CREATE UNIQUE INDEX serial_spare_repair_cycle_current
  ON serial_spare_repair_cycle (part_id, serial_number) WHERE superseded_at IS NULL;

CREATE FUNCTION hum_serial_spare_repair_scope() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF OLD.superseded_at IS NOT NULL OR NEW.superseded_at IS NULL
       OR (NEW.id, NEW.site_id, NEW.part_id, NEW.part_bin_id, NEW.repair_work_order_id, NEW.repair_cost_id, NEW.original_issue_id, NEW.serial_number)
         IS DISTINCT FROM (OLD.id, OLD.site_id, OLD.part_id, OLD.part_bin_id, OLD.repair_work_order_id, OLD.repair_cost_id, OLD.original_issue_id, OLD.serial_number) THEN
      RAISE EXCEPTION 'serial_spare_repair_fixed';
    END IF;
  ELSIF NOT EXISTS (
    SELECT 1 FROM part_bin b JOIN work_order w ON w.site_id = b.site_id
    WHERE b.id = NEW.part_bin_id AND w.id = NEW.repair_work_order_id
      AND b.site_id = NEW.site_id AND b.part_id = NEW.part_id AND b.deleted_at IS NULL AND w.deleted_at IS NULL
  ) THEN
    RAISE EXCEPTION 'serial_spare_repair_scope';
  END IF;
  IF NEW.repair_cost_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM work_order_other_cost cost WHERE cost.id = NEW.repair_cost_id AND cost.kind = 'added'
      AND (cost.site_id, cost.work_order_id) = (NEW.site_id, NEW.repair_work_order_id)
  ) THEN
    RAISE EXCEPTION 'serial_spare_repair_cost_scope';
  END IF;
  IF TG_OP = 'INSERT' THEN
    PERFORM pg_advisory_xact_lock(hashtextextended('part-reservations:' || NEW.site_id::text, 0));
    IF NOT EXISTS (
      SELECT 1 FROM part_movement i
      WHERE i.id = NEW.original_issue_id AND i.issue_id IS NULL AND i.quantity = 1
        AND (i.site_id, i.part_id, i.part_bin_id) = (NEW.site_id, NEW.part_id, NEW.part_bin_id)
        AND NOT i.pending
        AND NOT EXISTS (SELECT 1 FROM part_movement r WHERE r.issue_id = i.id)
    ) THEN
      RAISE EXCEPTION 'serial_spare_original_issue';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER hum_a_serial_spare_repair_scope BEFORE INSERT OR UPDATE ON serial_spare_repair_cycle
  FOR EACH ROW EXECUTE FUNCTION hum_serial_spare_repair_scope();
SELECT hum_attach_record_table('serial_spare_repair_cycle');

CREATE TABLE serial_spare_action (
  id uuid PRIMARY KEY,
  site_id uuid NOT NULL REFERENCES site (id),
  cycle_id uuid NOT NULL,
  kind text NOT NULL CHECK (kind IN ('inspect', 'release')),
  outcome text CHECK (outcome IN ('pass', 'fail')),
  passing_inspection_id uuid,
  passing_kind text GENERATED ALWAYS AS ('inspect') STORED,
  passing_outcome text GENERATED ALWAYS AS ('pass') STORED,
  version integer NOT NULL DEFAULT 1,
  field_versions jsonb NOT NULL DEFAULT '{}'::jsonb,
  sync_seq bigint NOT NULL DEFAULT 0,
  sync_txid xid8 NOT NULL DEFAULT pg_current_xact_id(),
  deleted_at timestamptz CHECK (deleted_at IS NULL),
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by text NOT NULL DEFAULT '',
  FOREIGN KEY (cycle_id, site_id) REFERENCES serial_spare_repair_cycle (id, site_id),
  UNIQUE (cycle_id, kind),
  UNIQUE (cycle_id, id, kind, outcome),
  FOREIGN KEY (cycle_id, passing_inspection_id, passing_kind, passing_outcome)
    REFERENCES serial_spare_action (cycle_id, id, kind, outcome),
  CHECK (
    (kind = 'inspect' AND outcome IS NOT NULL AND passing_inspection_id IS NULL)
    OR (kind = 'release' AND outcome IS NULL AND passing_inspection_id IS NOT NULL)
  )
);
CREATE INDEX serial_spare_action_site_sync ON serial_spare_action (site_id, sync_seq);
CREATE TRIGGER hum_a_serial_spare_action_fixed
  BEFORE UPDATE ON serial_spare_action FOR EACH ROW EXECUTE FUNCTION hum_record_no_delete();
SELECT hum_attach_record_table('serial_spare_action');


CREATE FUNCTION hum_serial_spare_stock_movement() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.issue_id IS NOT NULL THEN
    PERFORM pg_advisory_xact_lock(hashtextextended('part-reservations:' || NEW.site_id::text, 0));
    IF EXISTS (SELECT 1 FROM serial_spare_repair_cycle c WHERE c.original_issue_id = NEW.issue_id)
       AND NOT EXISTS (
         SELECT 1 FROM serial_spare_repair_cycle c JOIN serial_spare_action a ON a.cycle_id = c.id
         WHERE c.original_issue_id = NEW.issue_id AND c.superseded_at IS NULL
           AND a.kind = 'release' AND a.id = NEW.id
           AND a.created_by = current_setting('hum.actor', true)
           AND NEW.quantity = 1 AND NOT NEW.pending AND NOT NEW.no_cost
       ) THEN
      RAISE EXCEPTION 'serial_spare_requires_release';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER hum_z_serial_spare_stock_movement BEFORE INSERT ON part_movement
  FOR EACH ROW EXECUTE FUNCTION hum_serial_spare_stock_movement();

CREATE FUNCTION hum_serial_spare_release_posted() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM part_movement m JOIN serial_spare_repair_cycle c ON c.id = NEW.cycle_id
    WHERE m.id = NEW.id AND m.issue_id = c.original_issue_id AND m.created_by = NEW.created_by
  ) THEN
    RAISE EXCEPTION 'serial_spare_release_unposted';
  END IF;
  RETURN NULL;
END;
$$;
CREATE CONSTRAINT TRIGGER hum_serial_spare_release_posted
  AFTER INSERT ON serial_spare_action DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW WHEN (NEW.kind = 'release') EXECUTE FUNCTION hum_serial_spare_release_posted();
