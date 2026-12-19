-- #1114. Targets belong to the site storeroom, including for shared parts.
ALTER TABLE storeroom ADD UNIQUE (site_id, id);

CREATE TABLE part_stock_target (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  site_id uuid NOT NULL REFERENCES site (id),
  part_id uuid NOT NULL REFERENCES part (id),
  storeroom_id uuid NOT NULL,
  minimum numeric(14, 3) CHECK (minimum >= 0),
  maximum numeric(14, 3) CHECK (maximum >= 0),
  CHECK (minimum <= maximum),
  UNIQUE (site_id, id),
  UNIQUE (site_id, part_id, storeroom_id),
  FOREIGN KEY (site_id, storeroom_id) REFERENCES storeroom (site_id, id),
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

CREATE FUNCTION hum_part_stock_target_scope() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND (NEW.site_id, NEW.part_id, NEW.storeroom_id)
      IS DISTINCT FROM (OLD.site_id, OLD.part_id, OLD.storeroom_id) THEN
    RAISE EXCEPTION 'stock_target_scope_fixed';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM part p JOIN site s ON s.organisation_id = p.organisation_id
    WHERE p.id = NEW.part_id AND s.id = NEW.site_id
      AND (p.site_id IS NULL OR p.site_id = s.id) AND p.deleted_at IS NULL
  ) THEN
    RAISE EXCEPTION 'stock_target_part_scope';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER hum_a_part_stock_target_scope BEFORE INSERT OR UPDATE ON part_stock_target
  FOR EACH ROW EXECUTE FUNCTION hum_part_stock_target_scope();
SELECT hum_attach_record_table('part_stock_target');

CREATE VIEW part_stock_below_minimum AS
SELECT t.id AS target_id, t.site_id
FROM part_stock_target t
JOIN site s ON s.id = t.site_id AND s.deleted_at IS NULL
JOIN part p ON p.id = t.part_id AND p.deleted_at IS NULL
JOIN storeroom r ON r.id = t.storeroom_id AND r.deleted_at IS NULL
JOIN part_bin pb ON pb.site_id = t.site_id AND pb.part_id = t.part_id
  AND pb.storeroom_id = t.storeroom_id AND pb.deleted_at IS NULL
JOIN storeroom_bin b ON b.id = pb.bin_id AND b.deleted_at IS NULL
WHERE t.minimum IS NOT NULL AND t.maximum IS NOT NULL
GROUP BY t.id
HAVING sum(pb.on_hand - pb.reserved) < t.minimum;

CREATE TABLE part_stock_alert (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  site_id uuid NOT NULL REFERENCES site (id),
  target_id uuid NOT NULL,
  resolved_at timestamptz,
  version integer NOT NULL DEFAULT 1,
  field_versions jsonb NOT NULL DEFAULT '{}'::jsonb,
  sync_seq bigint NOT NULL DEFAULT 0,
  sync_txid xid8 NOT NULL DEFAULT pg_current_xact_id(),
  deleted_at timestamptz CHECK (deleted_at IS NULL),
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by text NOT NULL DEFAULT '',
  FOREIGN KEY (site_id, target_id) REFERENCES part_stock_target (site_id, id)
);

CREATE UNIQUE INDEX part_stock_alert_open_target_idx
  ON part_stock_alert (target_id) WHERE resolved_at IS NULL;
SELECT hum_attach_record_table('part_stock_alert');
