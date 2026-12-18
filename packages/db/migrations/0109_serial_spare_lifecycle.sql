ALTER TABLE part_movement ADD COLUMN serial_number text CHECK (
  serial_number IS NULL OR (
    serial_number = btrim(serial_number) AND length(serial_number) BETWEEN 1 AND 120 AND quantity = 1
  )
);
CREATE INDEX part_movement_serial_history ON part_movement (part_id, serial_number, sync_seq DESC)
  WHERE serial_number IS NOT NULL AND issue_id IS NULL;

CREATE OR REPLACE FUNCTION hum_serial_spare_repair_scope() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF OLD.superseded_at IS NOT NULL
       OR (NEW.id, NEW.site_id, NEW.part_id, NEW.part_bin_id, NEW.repair_work_order_id, NEW.original_issue_id, NEW.serial_number)
         IS DISTINCT FROM (OLD.id, OLD.site_id, OLD.part_id, OLD.part_bin_id, OLD.repair_work_order_id, OLD.original_issue_id, OLD.serial_number)
       OR NOT (
         (NEW.superseded_at IS NOT NULL AND NEW.repair_cost_id IS NOT DISTINCT FROM OLD.repair_cost_id)
         OR (NEW.superseded_at IS NULL AND OLD.repair_cost_id IS NULL AND NEW.repair_cost_id IS NOT NULL)
       ) THEN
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
        AND (i.serial_number IS NULL OR i.serial_number = NEW.serial_number)
        AND NOT i.pending
        AND NOT EXISTS (SELECT 1 FROM part_movement r WHERE r.issue_id = i.id)
    ) THEN
      RAISE EXCEPTION 'serial_spare_original_issue';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
