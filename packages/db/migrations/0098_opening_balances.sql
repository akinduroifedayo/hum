-- Opening stock balances and site-level moving-average cost books (#1105, Parts 9, Import 1 & 7).
-- Each site keeps its own cost book and currency per part (`part_site_cost`).
-- Each posted opening balance row (`part_opening_balance`) records exact bin quantity,
-- explicit unit cost (0 allowed; missing cost is withheld before posting), total value,
-- and optional `source_ref` for idempotent re-posting.

CREATE TABLE part_site_cost (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  site_id uuid NOT NULL REFERENCES site (id),
  part_id uuid NOT NULL REFERENCES part (id),
  currency char(3) NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
  on_hand numeric(14, 3) NOT NULL DEFAULT 0,
  stock_value numeric(16, 4) NOT NULL DEFAULT 0,
  average_cost numeric(14, 4) NOT NULL DEFAULT 0 CHECK (average_cost >= 0),
  opening_value numeric(16, 4) NOT NULL DEFAULT 0 CHECK (opening_value >= 0),
  has_cost_basis boolean NOT NULL DEFAULT false,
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

CREATE INDEX part_site_cost_site_sync_idx ON part_site_cost (site_id, sync_seq);
CREATE UNIQUE INDEX part_site_cost_unique_active_idx
  ON part_site_cost (site_id, part_id) WHERE deleted_at IS NULL;

CREATE FUNCTION hum_part_site_cost_rules() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  s site%ROWTYPE;
  p part%ROWTYPE;
BEGIN
  IF TG_OP = 'UPDATE' AND (NEW.site_id IS DISTINCT FROM OLD.site_id
                           OR NEW.part_id IS DISTINCT FROM OLD.part_id) THEN
    RAISE EXCEPTION 'part_site_cost_scope_fixed';
  END IF;

  SELECT * INTO s FROM site WHERE id = NEW.site_id FOR SHARE;
  IF NOT FOUND OR (TG_OP = 'INSERT' AND s.deleted_at IS NOT NULL) THEN
    RAISE EXCEPTION 'site_missing';
  END IF;
  IF NEW.currency IS DISTINCT FROM s.currency THEN
    RAISE EXCEPTION 'part_site_cost_currency_mismatch';
  END IF;

  SELECT * INTO p FROM part WHERE id = NEW.part_id FOR SHARE;
  IF NOT FOUND OR (TG_OP = 'INSERT' AND p.deleted_at IS NOT NULL) THEN
    RAISE EXCEPTION 'part_missing';
  END IF;
  IF p.organisation_id IS DISTINCT FROM s.organisation_id THEN
    RAISE EXCEPTION 'part_other_organisation';
  END IF;
  IF p.site_id IS NOT NULL AND p.site_id IS DISTINCT FROM NEW.site_id THEN
    RAISE EXCEPTION 'part_other_site';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER hum_a_part_site_cost_rules BEFORE INSERT OR UPDATE ON part_site_cost
  FOR EACH ROW EXECUTE FUNCTION hum_part_site_cost_rules();
SELECT hum_attach_record_table('part_site_cost');

CREATE TABLE part_opening_balance (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  site_id uuid NOT NULL REFERENCES site (id),
  storeroom_id uuid NOT NULL REFERENCES storeroom (id),
  bin_id uuid NOT NULL REFERENCES storeroom_bin (id),
  part_id uuid NOT NULL REFERENCES part (id),
  part_bin_id uuid NOT NULL REFERENCES part_bin (id),
  batch_id uuid NOT NULL,
  source_ref text CHECK (
    source_ref IS NULL
    OR (source_ref = btrim(source_ref) AND length(source_ref) BETWEEN 1 AND 200)
  ),
  quantity numeric(14, 3) NOT NULL CHECK (quantity > 0),
  unit_cost numeric(14, 4) NOT NULL CHECK (unit_cost >= 0),
  total_value numeric(16, 4) NOT NULL CHECK (total_value >= 0),
  currency char(3) NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
  note text CHECK (
    note IS NULL
    OR (note = btrim(note) AND length(note) BETWEEN 1 AND 500)
  ),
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

CREATE INDEX part_opening_balance_site_sync_idx ON part_opening_balance (site_id, sync_seq);
CREATE INDEX part_opening_balance_part_site_idx ON part_opening_balance (site_id, part_id);
CREATE INDEX part_opening_balance_bin_idx ON part_opening_balance (bin_id);
CREATE INDEX part_opening_balance_batch_idx ON part_opening_balance (site_id, batch_id);
CREATE UNIQUE INDEX part_opening_balance_source_ref_idx
  ON part_opening_balance (site_id, source_ref)
  WHERE source_ref IS NOT NULL AND deleted_at IS NULL;

CREATE FUNCTION hum_part_opening_balance_rules() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  s site%ROWTYPE;
  pb part_bin%ROWTYPE;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW.site_id IS DISTINCT FROM OLD.site_id
       OR NEW.storeroom_id IS DISTINCT FROM OLD.storeroom_id
       OR NEW.bin_id IS DISTINCT FROM OLD.bin_id
       OR NEW.part_id IS DISTINCT FROM OLD.part_id
       OR NEW.part_bin_id IS DISTINCT FROM OLD.part_bin_id
       OR NEW.batch_id IS DISTINCT FROM OLD.batch_id
       OR NEW.source_ref IS DISTINCT FROM OLD.source_ref
       OR NEW.quantity IS DISTINCT FROM OLD.quantity
       OR NEW.unit_cost IS DISTINCT FROM OLD.unit_cost
       OR NEW.total_value IS DISTINCT FROM OLD.total_value
       OR NEW.currency IS DISTINCT FROM OLD.currency THEN
      RAISE EXCEPTION 'opening_balance_fixed';
    END IF;
  END IF;

  SELECT * INTO s FROM site WHERE id = NEW.site_id FOR SHARE;
  IF NOT FOUND OR (TG_OP = 'INSERT' AND s.deleted_at IS NOT NULL) THEN
    RAISE EXCEPTION 'site_missing';
  END IF;
  IF NEW.currency IS DISTINCT FROM s.currency THEN
    RAISE EXCEPTION 'opening_balance_currency_mismatch';
  END IF;

  SELECT * INTO pb FROM part_bin WHERE id = NEW.part_bin_id FOR SHARE;
  IF NOT FOUND OR (TG_OP = 'INSERT' AND pb.deleted_at IS NOT NULL) THEN
    RAISE EXCEPTION 'part_bin_missing';
  END IF;
  IF pb.site_id IS DISTINCT FROM NEW.site_id
     OR pb.storeroom_id IS DISTINCT FROM NEW.storeroom_id
     OR pb.bin_id IS DISTINCT FROM NEW.bin_id
     OR pb.part_id IS DISTINCT FROM NEW.part_id THEN
    RAISE EXCEPTION 'opening_balance_bin_mismatch';
  END IF;

  IF NEW.total_value IS DISTINCT FROM round(NEW.quantity * NEW.unit_cost, 4) THEN
    RAISE EXCEPTION 'opening_balance_total_mismatch';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER hum_a_part_opening_balance_rules BEFORE INSERT OR UPDATE ON part_opening_balance
  FOR EACH ROW EXECUTE FUNCTION hum_part_opening_balance_rules();
SELECT hum_attach_record_table('part_opening_balance');
