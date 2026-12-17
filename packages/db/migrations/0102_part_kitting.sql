-- #1107, Parts rule 5 and WO rule 2: staging reserved parts to a named spot
-- and marking a kit ready. Additive only.

ALTER TABLE work_order
  ADD COLUMN parts_kit_staging_spot text CHECK (
    parts_kit_staging_spot IS NULL OR (
      parts_kit_staging_spot = btrim(parts_kit_staging_spot)
      AND length(parts_kit_staging_spot) BETWEEN 1 AND 120
    )
  ),
  ADD COLUMN parts_kit_ready_at timestamptz,
  ADD COLUMN parts_kit_ready_by text;

CREATE TABLE work_order_part_pick (
  id uuid PRIMARY KEY,
  site_id uuid NOT NULL REFERENCES site (id),
  work_order_id uuid NOT NULL REFERENCES work_order (id),
  reservation_id uuid NOT NULL REFERENCES work_order_part_reservation (id),
  part_bin_id uuid NOT NULL REFERENCES part_bin (id),
  quantity numeric(14, 3) NOT NULL CHECK (quantity > 0),
  staging_spot text NOT NULL CHECK (
    staging_spot = btrim(staging_spot)
    AND length(staging_spot) BETWEEN 1 AND 120
  ),
  version integer NOT NULL DEFAULT 1,
  field_versions jsonb NOT NULL DEFAULT '{}'::jsonb,
  sync_seq bigint NOT NULL DEFAULT 0,
  sync_txid xid8 NOT NULL DEFAULT pg_current_xact_id(),
  deleted_at timestamptz CHECK (deleted_at IS NULL),
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by text NOT NULL DEFAULT ''
);

CREATE INDEX work_order_part_pick_site_sync_idx
  ON work_order_part_pick (site_id, sync_seq);
CREATE INDEX work_order_part_pick_order_idx
  ON work_order_part_pick (work_order_id, created_at, id) WHERE deleted_at IS NULL;
CREATE INDEX work_order_part_pick_reservation_idx
  ON work_order_part_pick (reservation_id, created_at, id) WHERE deleted_at IS NULL;

CREATE FUNCTION hum_part_pick_rules() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    RAISE EXCEPTION 'part_pick_immutable';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM work_order_part_reservation r
    JOIN work_order w ON w.id = r.work_order_id
    WHERE r.id = NEW.reservation_id
      AND r.site_id = NEW.site_id
      AND r.work_order_id = NEW.work_order_id
      AND r.part_bin_id = NEW.part_bin_id
      AND r.deleted_at IS NULL
      AND w.site_id = NEW.site_id
      AND w.deleted_at IS NULL
      AND w.status NOT IN ('closed', 'cancelled')
  ) THEN
    RAISE EXCEPTION 'part_pick_scope';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER hum_a_part_pick_rules BEFORE INSERT OR UPDATE ON work_order_part_pick
  FOR EACH ROW EXECUTE FUNCTION hum_part_pick_rules();
SELECT hum_attach_record_table('work_order_part_pick');

-- Picked units belong exclusively to their kit and never decrease.
CREATE FUNCTION hum_part_reservation_picked_exclusive() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.picked < OLD.picked THEN
    RAISE EXCEPTION 'part_reservation_picked_exclusive';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER hum_b_part_reservation_picked_exclusive
  BEFORE UPDATE ON work_order_part_reservation
  FOR EACH ROW EXECUTE FUNCTION hum_part_reservation_picked_exclusive();

-- Adding a new reservation to an already-ready kit clears the prior kit sign-off
-- under Hum's system actor, alongside the person's reservation change.
CREATE FUNCTION hum_clear_part_kit_ready(order_id uuid) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE
  keys text[] := ARRAY['hum.actor', 'hum.source', 'hum.actor_role', 'hum.actor_company_role'];
  saved text[] := ARRAY(SELECT coalesce(current_setting(k, true), '') FROM unnest(keys) k);
BEGIN
  PERFORM set_config('hum.actor', 'system:part-reservations', true),
          set_config('hum.source', 'hum', true),
          set_config('hum.actor_role', '', true),
          set_config('hum.actor_company_role', '', true);
  UPDATE work_order
  SET parts_kit_marked_ready = false,
      parts_kit_ready_at = NULL,
      parts_kit_ready_by = NULL
  WHERE id = order_id AND deleted_at IS NULL AND status NOT IN ('closed', 'cancelled')
    AND (parts_kit_marked_ready IS DISTINCT FROM false
         OR parts_kit_ready_at IS NOT NULL
         OR parts_kit_ready_by IS NOT NULL);
  FOR i IN 1 .. cardinality(keys) LOOP
    PERFORM set_config(keys[i], saved[i], true);
  END LOOP;
END;
$$;
