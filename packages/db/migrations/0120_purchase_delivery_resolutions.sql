-- A closure removes outstanding units without recording a delivery or changing cost.
CREATE TABLE purchase_balance_closure (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  site_id uuid NOT NULL REFERENCES site (id),
  operation_id uuid NOT NULL,
  order_id uuid,
  allocation_id uuid,
  request_id uuid NOT NULL,
  units bigint NOT NULL CHECK (units BETWEEN 1 AND 99999999999),
  reason text NOT NULL CHECK (char_length(btrim(reason)) BETWEEN 1 AND 1000),
  CHECK ((order_id IS NULL) <> (allocation_id IS NULL)),
  UNIQUE (site_id, operation_id),
  UNIQUE NULLS NOT DISTINCT (site_id, order_id, allocation_id),
  FOREIGN KEY (site_id, allocation_id, request_id) REFERENCES purchase_order_allocation (site_id, id, request_id),
  FOREIGN KEY (site_id, order_id, request_id) REFERENCES purchase_order (site_id, id, request_id),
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
SELECT hum_attach_record_table('purchase_balance_closure');

CREATE FUNCTION hum_purchase_delivery_resolution_immutable() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'purchase_delivery_resolution_is_immutable';
END;
$$;
CREATE TRIGGER purchase_balance_closure_immutable BEFORE UPDATE OR DELETE ON purchase_balance_closure
FOR EACH ROW EXECUTE FUNCTION hum_purchase_delivery_resolution_immutable();

-- Record a supplier return against the receipt that put the extra units on hold.
ALTER TABLE purchase_receipt ADD UNIQUE (site_id, id);
CREATE TABLE purchase_held_return (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  site_id uuid NOT NULL REFERENCES site (id),
  operation_id uuid NOT NULL,
  receipt_id uuid NOT NULL,
  units bigint NOT NULL CHECK (units > 0),
  FOREIGN KEY (site_id, receipt_id) REFERENCES purchase_receipt (site_id, id),
  UNIQUE (site_id, operation_id),
  UNIQUE (site_id, receipt_id),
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
SELECT hum_attach_record_table('purchase_held_return');
CREATE TRIGGER purchase_held_return_immutable BEFORE UPDATE OR DELETE ON purchase_held_return
FOR EACH ROW EXECUTE FUNCTION hum_purchase_delivery_resolution_immutable();

-- Approved extras are a distinct posting against the original delivery, with
-- their own approval and posting audit. They never increase incoming stock.
CREATE TABLE purchase_held_amendment (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  site_id uuid NOT NULL REFERENCES site (id),
  receipt_id uuid NOT NULL,
  operation_id uuid NOT NULL,
  units bigint NOT NULL CHECK (units BETWEEN 1 AND 99999999999),
  order_total_minor numeric(24, 0) NOT NULL CHECK (order_total_minor >= 0),
  request_total_minor numeric(24, 0) NOT NULL CHECK (request_total_minor >= 0),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'accepted')),
  decided_by uuid REFERENCES person (id),
  decided_at timestamptz,
  decision_reason text,
  acceptance_operation_id uuid,
  UNIQUE (site_id, receipt_id),
  UNIQUE (site_id, operation_id),
  UNIQUE (site_id, acceptance_operation_id),
  FOREIGN KEY (site_id, receipt_id) REFERENCES purchase_receipt (site_id, id),
  CHECK ((status = 'pending') = (decided_by IS NULL)),
  CHECK ((decided_at IS NULL) = (decided_by IS NULL)),
  CHECK ((status = 'accepted') = (acceptance_operation_id IS NOT NULL)),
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
SELECT hum_attach_record_table('purchase_held_amendment');

ALTER TABLE purchase_receipt ADD COLUMN held_source_receipt_id uuid;
ALTER TABLE purchase_receipt ADD FOREIGN KEY (site_id, held_source_receipt_id)
  REFERENCES purchase_held_amendment (site_id, receipt_id);
ALTER TABLE purchase_receipt ADD UNIQUE (site_id, held_source_receipt_id);
ALTER TABLE purchase_receipt DROP CONSTRAINT purchase_receipt_delivered_units_check;
ALTER TABLE purchase_receipt DROP CONSTRAINT purchase_receipt_check;
ALTER TABLE purchase_receipt ADD CHECK (
  (held_source_receipt_id IS NULL AND delivered_units > 0
    AND delivered_units = damaged_units + accepted_units + excess_units)
  OR (held_source_receipt_id IS NOT NULL AND delivered_units = 0)
);
ALTER TABLE purchase_receipt ADD CHECK (
  held_source_receipt_id IS NULL OR (
    packs = 0 AND loose_units = accepted_units AND damaged_units = 0 AND excess_units = 0
  )
);
