-- Purchasing (#1110). These records are served through live purchasing
-- access checks. They are outside the offline sync registry.
ALTER TABLE part_bin ADD UNIQUE (site_id, id, part_id);
ALTER TABLE part_vendor ADD UNIQUE (site_id, id, part_id, vendor_id);
ALTER TABLE work_order ADD UNIQUE (site_id, id);

CREATE TABLE purchase_terms (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  site_id uuid NOT NULL REFERENCES site (id),
  part_id uuid NOT NULL REFERENCES part (id),
  part_vendor_id uuid NOT NULL,
  vendor_id uuid NOT NULL REFERENCES vendor (id),
  currency text NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
  pack_size integer NOT NULL CHECK (pack_size > 0),
  whole_pack_only boolean NOT NULL,
  pack_price numeric(12, 2) NOT NULL CHECK (pack_price >= 0),
  lead_time_days integer CHECK (lead_time_days BETWEEN 0 AND 3650),
  stock_units bigint NOT NULL CHECK (stock_units BETWEEN 1 AND 99999999999),
  total_minor numeric(24, 0) NOT NULL CHECK (
    total_minor = div(2 * pack_price * 100 * stock_units + pack_size, 2::bigint * pack_size)
  ),
  expected_date date,
  CHECK (NOT whole_pack_only OR stock_units % pack_size = 0),
  UNIQUE (site_id, id, part_id),
  FOREIGN KEY (site_id, part_vendor_id, part_id, vendor_id)
    REFERENCES part_vendor (site_id, id, part_id, vendor_id),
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
SELECT hum_attach_record_table('purchase_terms');

CREATE TABLE purchase_request (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  site_id uuid NOT NULL REFERENCES site (id),
  part_bin_id uuid NOT NULL,
  part_id uuid NOT NULL,
  terms_id uuid NOT NULL,
  requested_units bigint NOT NULL CHECK (requested_units BETWEEN 1 AND 99999999999),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  UNIQUE (site_id, id),
  UNIQUE (site_id, id, part_id),
  FOREIGN KEY (site_id, part_bin_id, part_id) REFERENCES part_bin (site_id, id, part_id),
  FOREIGN KEY (site_id, terms_id, part_id) REFERENCES purchase_terms (site_id, id, part_id),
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
SELECT hum_attach_record_table('purchase_request');

CREATE TABLE purchase_request_job (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  site_id uuid NOT NULL REFERENCES site (id),
  request_id uuid NOT NULL,
  work_order_id uuid NOT NULL,
  units bigint NOT NULL CHECK (units BETWEEN 1 AND 99999999999),
  UNIQUE (request_id, work_order_id),
  FOREIGN KEY (site_id, request_id) REFERENCES purchase_request (site_id, id),
  FOREIGN KEY (site_id, work_order_id) REFERENCES work_order (site_id, id),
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
SELECT hum_attach_record_table('purchase_request_job');

CREATE TABLE purchase_order (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  site_id uuid NOT NULL REFERENCES site (id),
  request_id uuid NOT NULL UNIQUE,
  part_id uuid NOT NULL,
  terms_id uuid NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'dispatched')),
  UNIQUE (site_id, id, request_id),
  FOREIGN KEY (site_id, request_id, part_id) REFERENCES purchase_request (site_id, id, part_id),
  FOREIGN KEY (site_id, terms_id, part_id) REFERENCES purchase_terms (site_id, id, part_id),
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
SELECT hum_attach_record_table('purchase_order');

CREATE TABLE purchase_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  site_id uuid NOT NULL REFERENCES site (id),
  request_id uuid NOT NULL,
  order_id uuid,
  part_id uuid NOT NULL,
  terms_id uuid NOT NULL,
  record_version integer NOT NULL CHECK (record_version >= 1),
  action text NOT NULL CHECK (action IN ('submitted', 'created', 'edited', 'approved', 'rejected', 'dispatched')),
  status text NOT NULL CHECK (status IN ('pending', 'approved', 'rejected', 'dispatched')),
  reason text CHECK (length(reason) BETWEEN 1 AND 2000),
  limits_enabled boolean,
  ceiling_minor numeric(24, 0) CHECK (ceiling_minor >= 0),
  FOREIGN KEY (site_id, request_id, part_id) REFERENCES purchase_request (site_id, id, part_id),
  FOREIGN KEY (site_id, order_id, request_id) REFERENCES purchase_order (site_id, id, request_id),
  FOREIGN KEY (site_id, terms_id, part_id) REFERENCES purchase_terms (site_id, id, part_id),
  UNIQUE NULLS NOT DISTINCT (request_id, order_id, record_version),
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
SELECT hum_attach_record_table('purchase_history');

CREATE INDEX purchase_request_site_history_idx ON purchase_request (site_id, created_at DESC, id);
CREATE INDEX purchase_request_part_idx ON purchase_request (site_id, part_id, part_bin_id);

CREATE FUNCTION hum_purchase_keep() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.status <> 'pending' THEN
      RAISE EXCEPTION 'purchase_starts_pending';
    END IF;
    IF TG_TABLE_NAME = 'purchase_order' THEN
      IF NOT EXISTS (
        SELECT 1 FROM purchase_request q
        WHERE q.site_id = NEW.site_id AND q.id = NEW.request_id AND q.status = 'approved'
      ) THEN
        RAISE EXCEPTION 'purchase_request_not_approved';
      END IF;
    END IF;
    RETURN NEW;
  END IF;
  IF TG_TABLE_NAME IN ('purchase_terms', 'purchase_request_job', 'purchase_history')
     OR NEW.deleted_at IS NOT NULL
     OR NEW.site_id IS DISTINCT FROM OLD.site_id THEN
    RAISE EXCEPTION 'purchase_record_kept';
  END IF;
  IF TG_TABLE_NAME = 'purchase_request' THEN
    IF (NEW.part_bin_id, NEW.part_id, NEW.terms_id, NEW.requested_units)
        IS DISTINCT FROM (OLD.part_bin_id, OLD.part_id, OLD.terms_id, OLD.requested_units)
       OR OLD.status <> 'pending' OR NEW.status NOT IN ('approved', 'rejected') THEN
      RAISE EXCEPTION 'purchase_request_kept';
    END IF;
  ELSIF TG_TABLE_NAME = 'purchase_order' THEN
    IF (NEW.request_id, NEW.part_id) IS DISTINCT FROM (OLD.request_id, OLD.part_id)
       OR OLD.status IN ('rejected', 'dispatched')
       OR (NEW.status = 'dispatched' AND OLD.status <> 'approved')
       OR (NEW.status = 'rejected' AND OLD.status <> 'pending')
       OR (NEW.terms_id IS DISTINCT FROM OLD.terms_id AND NEW.status IN ('rejected', 'dispatched')) THEN
      RAISE EXCEPTION 'purchase_order_kept';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER hum_a_purchase_terms_keep BEFORE UPDATE ON purchase_terms
  FOR EACH ROW EXECUTE FUNCTION hum_purchase_keep();
CREATE TRIGGER hum_a_purchase_request_keep BEFORE INSERT OR UPDATE ON purchase_request
  FOR EACH ROW EXECUTE FUNCTION hum_purchase_keep();
CREATE TRIGGER hum_a_purchase_request_job_keep BEFORE UPDATE ON purchase_request_job
  FOR EACH ROW EXECUTE FUNCTION hum_purchase_keep();
CREATE TRIGGER hum_a_purchase_order_keep BEFORE INSERT OR UPDATE ON purchase_order
  FOR EACH ROW EXECUTE FUNCTION hum_purchase_keep();
CREATE TRIGGER hum_a_purchase_history_keep BEFORE UPDATE ON purchase_history
  FOR EACH ROW EXECUTE FUNCTION hum_purchase_keep();
