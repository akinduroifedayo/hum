-- #1108. An issue or return is a physical fact. Its accounting disposition can
-- change after review without changing the fact, quantity or original charge.
ALTER TABLE part_bin ADD COLUMN needs_count boolean NOT NULL DEFAULT false;

CREATE FUNCTION hum_part_bin_count_flag() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  -- A later receipt can recover the balance but does not verify the shelf.
  -- The count slice may clear the flag explicitly after checking the bin.
  NEW.needs_count := NEW.needs_count OR NEW.on_hand < 0;
  RETURN NEW;
END;
$$;
CREATE TRIGGER hum_b_part_bin_count_flag BEFORE INSERT OR UPDATE ON part_bin
  FOR EACH ROW EXECUTE FUNCTION hum_part_bin_count_flag();

ALTER TABLE part_site_cost
  ADD COLUMN variance numeric(16, 4) NOT NULL DEFAULT 0;

ALTER TABLE work_order_part_reservation
  ADD COLUMN issued numeric(14, 3) NOT NULL DEFAULT 0 CHECK (issued >= 0),
  ADD COLUMN issued_from_picks numeric(14, 3) NOT NULL DEFAULT 0,
  ADD CHECK (issued_from_picks BETWEEN 0 AND least(issued, picked)),
  ADD CHECK (picked + reserved + issued - issued_from_picks <= requested);

CREATE FUNCTION hum_part_reservation_issue_coverage() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND (NEW.issued < OLD.issued OR NEW.issued_from_picks < OLD.issued_from_picks) THEN
    RAISE EXCEPTION 'part_reservation_issued_exclusive';
  END IF;
  NEW.shortage := NEW.requested - NEW.picked - NEW.reserved - NEW.issued + NEW.issued_from_picks;
  RETURN NEW;
END;
$$;
CREATE TRIGGER hum_c_part_reservation_issue_coverage
  BEFORE INSERT OR UPDATE ON work_order_part_reservation
  FOR EACH ROW EXECUTE FUNCTION hum_part_reservation_issue_coverage();

CREATE TABLE part_movement (
  id uuid PRIMARY KEY,
  site_id uuid NOT NULL REFERENCES site (id),
  part_id uuid NOT NULL REFERENCES part (id),
  part_bin_id uuid NOT NULL REFERENCES part_bin (id),
  issue_id uuid REFERENCES part_movement (id),
  work_order_id uuid REFERENCES work_order (id),
  checkpoint_id uuid REFERENCES work_order_checkpoint (id),
  asset_id uuid REFERENCES asset (id),
  location_id uuid REFERENCES location (id),
  cost_centre text CHECK (length(btrim(cost_centre)) BETWEEN 1 AND 120),
  reason text CHECK (length(btrim(reason)) BETWEEN 1 AND 500),
  quantity numeric(14, 3) NOT NULL CHECK (quantity > 0),
  unit_cost numeric(14, 4) NOT NULL CHECK (unit_cost >= 0),
  amount numeric(16, 4) NOT NULL CHECK (amount >= 0),
  variance numeric(16, 4) NOT NULL DEFAULT 0,
  receipt_unit_cost numeric(14, 4) CHECK (receipt_unit_cost >= 0),
  currency char(3) NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
  no_cost boolean NOT NULL CHECK (NOT no_cost OR (unit_cost = 0 AND amount = 0)),
  made_at timestamptz NOT NULL,
  pending boolean NOT NULL DEFAULT false,
  recharged_asset_id uuid REFERENCES asset (id),
  recharged_location_id uuid REFERENCES location (id),
  recharged_cost_centre text,
  version integer NOT NULL DEFAULT 1,
  field_versions jsonb NOT NULL DEFAULT '{}'::jsonb,
  sync_seq bigint NOT NULL DEFAULT 0,
  sync_txid xid8 NOT NULL DEFAULT pg_current_xact_id(),
  deleted_at timestamptz CHECK (deleted_at IS NULL),
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by text NOT NULL DEFAULT '',
  CHECK ((issue_id IS NULL) = (receipt_unit_cost IS NULL)),
  CHECK (checkpoint_id IS NULL OR (work_order_id IS NOT NULL AND asset_id IS NOT NULL)),
  CHECK (cost_centre IS NULL OR (asset_id IS NULL AND work_order_id IS NULL)),
  CHECK (work_order_id IS NOT NULL OR (reason IS NOT NULL AND num_nonnulls(asset_id, cost_centre) = 1)),
  CHECK (num_nonnulls(recharged_asset_id, recharged_cost_centre) <= 1)
);
CREATE INDEX part_movement_site_sync_idx ON part_movement (site_id, sync_seq);
CREATE INDEX part_movement_part_idx ON part_movement (site_id, part_id, created_at);
CREATE INDEX part_movement_work_idx ON part_movement (work_order_id);
CREATE INDEX part_movement_issue_idx ON part_movement (issue_id) WHERE issue_id IS NOT NULL;
CREATE INDEX part_movement_asset_idx ON part_movement (asset_id);
CREATE INDEX part_movement_location_idx ON part_movement (location_id);

-- FIFO site holes retain original cost. These internal balances are derived
-- from the posted movements and never travel independently to devices.
CREATE TABLE part_issue_hole (
  id uuid PRIMARY KEY REFERENCES part_movement (id),
  position bigint GENERATED ALWAYS AS IDENTITY UNIQUE,
  site_id uuid NOT NULL REFERENCES site (id),
  part_id uuid NOT NULL REFERENCES part (id),
  remaining numeric(14, 3) NOT NULL CHECK (remaining >= 0),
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
CREATE INDEX part_issue_hole_fifo_idx ON part_issue_hole (site_id, part_id, position)
  WHERE remaining > 0;
CREATE FUNCTION hum_part_issue_hole_rules() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW.remaining > OLD.remaining OR (NEW.id, NEW.site_id, NEW.part_id, NEW.position)
      IS DISTINCT FROM (OLD.id, OLD.site_id, OLD.part_id, OLD.position) THEN
      RAISE EXCEPTION 'part_issue_hole_fixed';
    END IF;
  ELSIF NOT EXISTS (
    SELECT 1 FROM part_movement WHERE id = NEW.id AND site_id = NEW.site_id
      AND part_id = NEW.part_id AND issue_id IS NULL AND quantity >= NEW.remaining
  ) THEN
    RAISE EXCEPTION 'part_issue_hole_scope';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER hum_a_part_issue_hole_rules BEFORE INSERT OR UPDATE ON part_issue_hole
  FOR EACH ROW EXECUTE FUNCTION hum_part_issue_hole_rules();
SELECT hum_attach_record_table('part_issue_hole');

CREATE FUNCTION hum_part_movement_rules() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NOT OLD.pending OR NEW.pending
       OR (to_jsonb(NEW) - ARRAY['pending','recharged_asset_id','recharged_location_id','recharged_cost_centre'])
           IS DISTINCT FROM
          (to_jsonb(OLD) - ARRAY['pending','recharged_asset_id','recharged_location_id','recharged_cost_centre']) THEN
      RAISE EXCEPTION 'part_movement_immutable';
    END IF;
    RETURN NEW;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM part_bin b JOIN site s ON s.id = b.site_id
                 WHERE (b.id, b.site_id, b.part_id, s.currency) =
                       (NEW.part_bin_id, NEW.site_id, NEW.part_id, NEW.currency))
     OR (NEW.work_order_id IS NOT NULL AND NOT EXISTS (
         SELECT 1 FROM work_order w WHERE w.id = NEW.work_order_id AND w.site_id = NEW.site_id))
     OR (NEW.asset_id IS NOT NULL AND NOT EXISTS (
         SELECT 1 FROM asset a WHERE a.id = NEW.asset_id AND a.site_id = NEW.site_id))
     OR (NEW.checkpoint_id IS NOT NULL AND NOT EXISTS (
         SELECT 1 FROM work_order_checkpoint c
         WHERE (c.id, c.work_order_id, c.asset_id, c.site_id) =
               (NEW.checkpoint_id, NEW.work_order_id, NEW.asset_id, NEW.site_id))) THEN
    RAISE EXCEPTION 'part_movement_scope';
  END IF;
  IF NEW.issue_id IS NOT NULL AND NOT EXISTS (
     SELECT 1 FROM part_movement i WHERE i.id = NEW.issue_id AND i.issue_id IS NULL
       AND (i.site_id, i.part_bin_id, i.part_id) = (NEW.site_id, NEW.part_bin_id, NEW.part_id)
       AND (i.work_order_id, i.checkpoint_id, i.asset_id, i.location_id, i.cost_centre, i.reason)
           IS NOT DISTINCT FROM
           (NEW.work_order_id, NEW.checkpoint_id, NEW.asset_id, NEW.location_id, NEW.cost_centre, NEW.reason)
       AND i.unit_cost = NEW.unit_cost AND i.no_cost = NEW.no_cost
       AND NEW.quantity <= i.quantity - coalesce(
         (SELECT sum(r.quantity) FROM part_movement r WHERE r.issue_id = i.id), 0)
  ) THEN
    RAISE EXCEPTION 'part_return_issue';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER hum_a_part_movement_rules BEFORE INSERT OR UPDATE ON part_movement
  FOR EACH ROW EXECUTE FUNCTION hum_part_movement_rules();
SELECT hum_attach_record_table('part_movement');

-- A confirmed catalogue issue supplies the Parts used field at close-out.
-- The existing required fields, typed confirmation, and draft gates still run.
CREATE FUNCTION hum_has_catalogue_parts(order_id uuid) RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT EXISTS (
    SELECT 1 FROM part_movement m
    WHERE m.work_order_id = order_id AND m.issue_id IS NULL AND NOT m.pending
      AND m.recharged_asset_id IS NULL AND m.recharged_cost_centre IS NULL
  )
$$;

CREATE OR REPLACE FUNCTION hum_closeout_fields_refusal(w work_order) RETURNS text
LANGUAGE plpgsql STABLE AS $$
DECLARE
  required text[] := ARRAY(SELECT jsonb_array_elements_text(
    hum_closeout_rules_at(w.site_id) -> w.work_type -> 'required'));
  c work_order_closeout%ROWTYPE;
BEGIN
  IF 'checklist' = ANY (required) AND NOT hum_checklist_attached(w.id) THEN
    RETURN 'work_order_closeout_no_checklist';
  END IF;
  SELECT * INTO c FROM work_order_closeout WHERE id = w.id;
  IF hum_checklist_blank_required(w.id)
     OR ('problem' = ANY (required) AND c.problem IS NULL)
     OR ('cause' = ANY (required) AND c.cause IS NULL)
     OR ('remedy' = ANY (required) AND c.remedy IS NULL)
     OR ('parts' = ANY (required) AND c.parts_used IS NULL AND NOT hum_has_catalogue_parts(w.id))
     OR ('time' = ANY (required) AND NOT EXISTS (
           SELECT 1 FROM work_order_time t
           WHERE t.work_order_id = w.id AND t.kind IN ('start', 'manual'))) THEN
    RETURN 'work_order_closeout_incomplete';
  END IF;
  IF required && ARRAY['problem', 'cause', 'remedy', 'parts'] AND c.confirmed_at IS NULL THEN
    RETURN 'work_order_closeout_unconfirmed';
  END IF;
  RETURN NULL;
END;
$$;
