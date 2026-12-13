-- A public requester's address for updates (#288): audited, redacted, and never in the sync registry.
CREATE TABLE request_email (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  site_id uuid NOT NULL REFERENCES site (id),
  request_id uuid NOT NULL UNIQUE REFERENCES request (id),
  address text NOT NULL CHECK (address = btrim(address) AND length(address) BETWEEN 3 AND 254),
  stopped_at timestamptz,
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
SELECT hum_attach_record_table('request_email');

CREATE OR REPLACE FUNCTION hum_redacted_columns(table_name text) RETURNS text[]
LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE table_name
    WHEN 'login' THEN ARRAY['password_hash', 'link_hash']
    WHEN 'auth_session' THEN ARRAY['token_hash']
    WHEN 'audit_export' THEN ARRAY['content']
    WHEN 'site_ai_setting' THEN ARRAY['secret', 'secret_last4']
    WHEN 'equipment_flag_photo' THEN ARRAY['data']
    WHEN 'media_part' THEN ARRAY['data']
    WHEN 'document_part' THEN ARRAY['data']
    WHEN 'request' THEN ARRAY['token_hash', 'device_hash', 'ip_hash']
    WHEN 'media' THEN ARRAY['peaks']
    WHEN 'site_mail_setting' THEN ARRAY['password_ciphertext']
    WHEN 'time_sheet_export' THEN ARRAY['content']
    WHEN 'request_email' THEN ARRAY['address']
    ELSE ARRAY[]::text[]
  END
$$;
