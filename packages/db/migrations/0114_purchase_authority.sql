-- Site purchase approval settings are live-only and audit-stamped.
CREATE TABLE purchase_authority (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  site_id uuid NOT NULL UNIQUE REFERENCES site (id),
  currency text NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
  escalation_person_id uuid REFERENCES person (id),
  limits jsonb CHECK (jsonb_typeof(limits) = 'object'),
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
SELECT hum_attach_record_table('purchase_authority');
