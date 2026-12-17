-- #1106, Parts rules 2 and 5. A moved line keeps its original queue position.
CREATE SEQUENCE part_reservation_queue_position;

ALTER TABLE site ADD COLUMN allow_reserved_as_kitted boolean NOT NULL DEFAULT false;
-- Server-owned override of the manual Parts kitted mark. NULL keeps the mark
-- for work orders that have no managed kit requirements.
ALTER TABLE work_order ADD COLUMN parts_kitted_stock_met boolean;
-- Separate confirmed facts for the picking and purchasing slices to set.
ALTER TABLE work_order ADD COLUMN parts_kit_marked_ready boolean NOT NULL DEFAULT false;
ALTER TABLE work_order ADD COLUMN parts_non_stock_pending boolean NOT NULL DEFAULT false;

CREATE TABLE work_order_part_reservation (
  id uuid PRIMARY KEY,
  site_id uuid NOT NULL REFERENCES site (id),
  work_order_id uuid NOT NULL REFERENCES work_order (id),
  part_bin_id uuid NOT NULL REFERENCES part_bin (id),
  moved_from_id uuid REFERENCES work_order_part_reservation (id),
  queue_position bigint NOT NULL DEFAULT nextval('part_reservation_queue_position'),
  requested numeric(14, 3) NOT NULL CHECK (requested > 0),
  picked numeric(14, 3) NOT NULL DEFAULT 0 CHECK (picked >= 0),
  reserved numeric(14, 3) NOT NULL DEFAULT 0 CHECK (reserved >= 0),
  shortage numeric(14, 3) NOT NULL,
  CHECK (picked + reserved <= requested),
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

CREATE INDEX work_order_part_reservation_site_sync_idx
  ON work_order_part_reservation (site_id, sync_seq);
CREATE INDEX work_order_part_reservation_bin_idx
  ON work_order_part_reservation (part_bin_id, queue_position, id) WHERE deleted_at IS NULL;
CREATE INDEX work_order_part_reservation_order_idx
  ON work_order_part_reservation (work_order_id) WHERE deleted_at IS NULL;

CREATE FUNCTION hum_part_reservation_rules() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF (NEW.site_id, NEW.work_order_id, NEW.part_bin_id, NEW.moved_from_id,
        NEW.queue_position, NEW.requested) IS DISTINCT FROM
       (OLD.site_id, OLD.work_order_id, OLD.part_bin_id, OLD.moved_from_id,
        OLD.queue_position, OLD.requested) THEN
      RAISE EXCEPTION 'part_reservation_identity_fixed';
    END IF;
  ELSIF NOT EXISTS (SELECT 1 FROM work_order w
                    WHERE w.id = NEW.work_order_id AND w.site_id = NEW.site_id
                      AND w.deleted_at IS NULL)
     OR NOT EXISTS (SELECT 1 FROM part_bin b
                    WHERE b.id = NEW.part_bin_id AND b.site_id = NEW.site_id
                      AND b.deleted_at IS NULL)
     OR (NEW.moved_from_id IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM work_order_part_reservation r
       WHERE r.id = NEW.moved_from_id AND r.site_id = NEW.site_id
         AND r.part_bin_id = NEW.part_bin_id AND r.queue_position = NEW.queue_position
         AND r.work_order_id <> NEW.work_order_id AND r.deleted_at IS NULL
     )) THEN
    RAISE EXCEPTION 'part_reservation_scope';
  END IF;
  NEW.shortage := NEW.requested - NEW.picked - NEW.reserved;
  RETURN NEW;
END;
$$;

CREATE TRIGGER hum_a_part_reservation_rules BEFORE INSERT OR UPDATE ON work_order_part_reservation
  FOR EACH ROW EXECUTE FUNCTION hum_part_reservation_rules();
SELECT hum_attach_record_table('work_order_part_reservation');

-- The derived value is an audit change by Hum, alongside the original
-- person's reservation audit entry in the same transaction.
CREATE FUNCTION hum_set_part_readiness(order_id uuid, met boolean) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE
  keys text[] := ARRAY['hum.actor', 'hum.source', 'hum.actor_role', 'hum.actor_company_role'];
  saved text[] := ARRAY(SELECT coalesce(current_setting(k, true), '') FROM unnest(keys) k);
BEGIN
  PERFORM set_config('hum.actor', 'system:part-reservations', true),
          set_config('hum.source', 'hum', true),
          set_config('hum.actor_role', '', true),
          set_config('hum.actor_company_role', '', true);
  UPDATE work_order SET parts_kitted_stock_met = met
  WHERE id = order_id AND deleted_at IS NULL AND status NOT IN ('closed', 'cancelled')
    AND parts_kitted_stock_met IS DISTINCT FROM met;
  FOR i IN 1 .. cardinality(keys) LOOP
    PERFORM set_config(keys[i], saved[i], true);
  END LOOP;
END;
$$;
