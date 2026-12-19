-- A direct purchase keeps the original request and vendor terms, with its
-- work order as destination in place of a storeroom bin.
ALTER TABLE purchase_request ALTER COLUMN part_bin_id DROP NOT NULL;
ALTER TABLE purchase_request ADD COLUMN line_kind text NOT NULL DEFAULT 'stock';
ALTER TABLE purchase_request ADD COLUMN destination_work_order_id uuid;
ALTER TABLE purchase_request ADD FOREIGN KEY (site_id, destination_work_order_id)
  REFERENCES work_order (site_id, id);
ALTER TABLE purchase_request ADD CONSTRAINT purchase_request_destination_check CHECK (
  (line_kind = 'stock' AND part_bin_id IS NOT NULL AND destination_work_order_id IS NULL)
  OR (line_kind IN ('item', 'service') AND part_bin_id IS NULL AND destination_work_order_id IS NOT NULL)
);
CREATE INDEX purchase_request_direct_work_idx
  ON purchase_request (site_id, destination_work_order_id)
  WHERE destination_work_order_id IS NOT NULL;

CREATE TABLE purchase_service_date (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  site_id uuid NOT NULL REFERENCES site (id),
  request_id uuid NOT NULL,
  order_id uuid,
  allocation_id uuid,
  vendor_date date,
  CHECK ((order_id IS NULL) <> (allocation_id IS NULL)),
  UNIQUE (site_id, order_id),
  UNIQUE (site_id, allocation_id),
  FOREIGN KEY (site_id, order_id, request_id) REFERENCES purchase_order (site_id, id, request_id),
  FOREIGN KEY (site_id, allocation_id, request_id) REFERENCES purchase_order_allocation (site_id, id, request_id),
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
SELECT hum_attach_record_table('purchase_service_date');

-- NULL leaves the manually marked check in charge when there is no bought service.
ALTER TABLE work_order ADD COLUMN purchase_services_booked boolean;
ALTER TABLE work_order ADD COLUMN parts_direct_purchase_required boolean NOT NULL DEFAULT false;
