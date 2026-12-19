-- Allocated orders use the same explicit, fixture-only dispatch boundary.
ALTER TABLE purchase_allocated_order DROP CONSTRAINT purchase_allocated_order_status_check;
ALTER TABLE purchase_allocated_order ADD CONSTRAINT purchase_allocated_order_status_check
  CHECK (status IN ('pending', 'approved', 'rejected', 'dispatched'));

-- Receipts are served through live purchasing, outside the sync registry.
CREATE TABLE purchase_receipt (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  site_id uuid NOT NULL REFERENCES site (id),
  operation_id uuid NOT NULL,
  order_id uuid,
  allocation_id uuid,
  request_id uuid NOT NULL,
  packs bigint NOT NULL CHECK (packs >= 0),
  loose_units bigint NOT NULL CHECK (loose_units >= 0),
  damaged_units bigint NOT NULL CHECK (damaged_units >= 0),
  delivered_units bigint NOT NULL CHECK (delivered_units > 0),
  accepted_units bigint NOT NULL CHECK (accepted_units >= 0),
  excess_units bigint NOT NULL CHECK (excess_units >= 0),
  remaining_units bigint NOT NULL CHECK (remaining_units >= 0),
  receipt_value numeric(16, 4) NOT NULL CHECK (receipt_value >= 0),
  variance numeric(16, 4) NOT NULL,
  CHECK (delivered_units = damaged_units + accepted_units + excess_units),
  UNIQUE (site_id, operation_id),
  CHECK ((order_id IS NULL) <> (allocation_id IS NULL)),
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
SELECT hum_attach_record_table('purchase_receipt');
CREATE INDEX purchase_receipt_order_idx ON purchase_receipt (site_id, order_id);

CREATE INDEX purchase_receipt_allocation_idx ON purchase_receipt (site_id, allocation_id);

CREATE FUNCTION hum_purchase_receipt_immutable() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'purchase_receipt_is_immutable';
END;
$$;
CREATE TRIGGER purchase_receipt_immutable BEFORE UPDATE OR DELETE ON purchase_receipt
FOR EACH ROW EXECUTE FUNCTION hum_purchase_receipt_immutable();
