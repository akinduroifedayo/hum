-- Live purchasing records. The existing one-request orders retain their IDs and history.
ALTER TABLE purchase_request_job ADD UNIQUE (site_id, request_id, work_order_id);
ALTER TABLE purchase_terms ADD UNIQUE (site_id, id, part_id, vendor_id);

CREATE TABLE purchase_allocated_order (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  site_id uuid NOT NULL REFERENCES site (id),
  vendor_id uuid NOT NULL REFERENCES vendor (id),
  batch_id uuid NOT NULL,
  batch_position integer NOT NULL CHECK (batch_position >= 0),
  batch_fingerprint text NOT NULL CHECK (batch_fingerprint ~ '^[a-f0-9]{64}$'),
  UNIQUE (site_id, batch_id, batch_position),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  decided_by uuid REFERENCES person (id),
  decision_reason text CHECK (length(decision_reason) BETWEEN 1 AND 2000),
  limits_enabled boolean,
  request_ceiling_minor numeric(24, 0) CHECK (request_ceiling_minor >= 0),
  order_ceiling_minor numeric(24, 0) CHECK (order_ceiling_minor >= 0),
  CHECK ((status = 'pending') = (decided_by IS NULL)),
  UNIQUE (site_id, id, vendor_id),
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
SELECT hum_attach_record_table('purchase_allocated_order');

CREATE TABLE purchase_order_allocation (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  site_id uuid NOT NULL REFERENCES site (id),
  order_id uuid NOT NULL,
  request_id uuid NOT NULL,
  part_id uuid NOT NULL,
  vendor_id uuid NOT NULL,
  terms_id uuid NOT NULL,
  assigned_units integer NOT NULL CHECK (assigned_units > 0),
  UNIQUE (site_id, id, request_id),
  UNIQUE (site_id, order_id, request_id),
  FOREIGN KEY (site_id, order_id, vendor_id) REFERENCES purchase_allocated_order (site_id, id, vendor_id) DEFERRABLE INITIALLY DEFERRED,
  FOREIGN KEY (site_id, request_id, part_id) REFERENCES purchase_request (site_id, id, part_id),
  FOREIGN KEY (site_id, terms_id, part_id, vendor_id) REFERENCES purchase_terms (site_id, id, part_id, vendor_id),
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
SELECT hum_attach_record_table('purchase_order_allocation');
CREATE INDEX purchase_order_allocation_request_idx ON purchase_order_allocation (site_id, request_id);

CREATE TABLE purchase_order_allocation_job (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  site_id uuid NOT NULL REFERENCES site (id),
  allocation_id uuid NOT NULL,
  request_id uuid NOT NULL,
  work_order_id uuid NOT NULL,
  units bigint NOT NULL CHECK (units BETWEEN 1 AND 99999999999),
  UNIQUE (allocation_id, work_order_id),
  FOREIGN KEY (site_id, allocation_id, request_id) REFERENCES purchase_order_allocation (site_id, id, request_id),
  FOREIGN KEY (site_id, request_id, work_order_id) REFERENCES purchase_request_job (site_id, request_id, work_order_id),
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
SELECT hum_attach_record_table('purchase_order_allocation_job');
