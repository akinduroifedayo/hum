-- #1704: one receipt for each time a planner gives a job's hold to a need that
-- is already waiting in the same bin. Both needs stay as they were asked for,
-- so the receipt is what tells a retry from a second fill. Additive only.
CREATE TABLE work_order_part_fill (
  id uuid PRIMARY KEY,
  site_id uuid NOT NULL REFERENCES site (id),
  -- The job whose shortage was filled.
  work_order_id uuid NOT NULL REFERENCES work_order (id),
  demand_id uuid NOT NULL REFERENCES work_order_part_reservation (id),
  source_id uuid NOT NULL REFERENCES work_order_part_reservation (id),
  quantity numeric(14, 3) NOT NULL CHECK (quantity > 0),
  CHECK (source_id <> demand_id),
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

CREATE INDEX work_order_part_fill_order_idx ON work_order_part_fill (work_order_id);

CREATE FUNCTION hum_part_fill_rules() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    RAISE EXCEPTION 'part_fill_immutable';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM work_order_part_reservation demand
    JOIN work_order_part_reservation source
      ON source.part_bin_id = demand.part_bin_id
     AND source.work_order_id <> demand.work_order_id
    JOIN work_order w ON w.id = demand.work_order_id
    WHERE demand.id = NEW.demand_id AND source.id = NEW.source_id
      AND demand.work_order_id = NEW.work_order_id
      AND demand.site_id = NEW.site_id AND source.site_id = NEW.site_id
      AND demand.deleted_at IS NULL AND source.deleted_at IS NULL
      AND w.deleted_at IS NULL AND w.status NOT IN ('closed', 'cancelled')
  ) THEN
    RAISE EXCEPTION 'part_fill_scope';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER hum_a_part_fill_rules BEFORE INSERT OR UPDATE ON work_order_part_fill
  FOR EACH ROW EXECUTE FUNCTION hum_part_fill_rules();
CREATE TRIGGER hum_undone_work_order BEFORE INSERT OR UPDATE OF work_order_id ON work_order_part_fill
  FOR EACH ROW EXECUTE FUNCTION hum_undone_work_order('work_order_id');
SELECT hum_attach_record_table('work_order_part_fill');
