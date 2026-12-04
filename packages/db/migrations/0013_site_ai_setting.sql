CREATE TABLE site_ai_setting (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  site_id uuid NOT NULL REFERENCES site (id),
  mode text NOT NULL CHECK (mode IN ('on', 'own_key', 'own_agent', 'local', 'off')),
  resume_mode text CHECK (resume_mode IN ('on', 'own_key', 'own_agent', 'local')),
  slot_mode text CHECK (slot_mode IN ('own_key', 'own_agent', 'local')),
  profile_id text CHECK (profile_id ~ '^[a-z0-9][a-z0-9-]{0,39}$'),
  profile_label text CHECK (length(profile_label) BETWEEN 1 AND 200),
  secret text,
  secret_last4 text CHECK (length(secret_last4) = 4),
  secret_replaced_at timestamptz,
  features jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(features) = 'object'),
  version integer NOT NULL DEFAULT 1,
  field_versions jsonb NOT NULL DEFAULT '{}'::jsonb,
  sync_seq bigint NOT NULL DEFAULT 0,
  sync_txid xid8 NOT NULL DEFAULT pg_current_xact_id(),
  deleted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by text NOT NULL DEFAULT '',
  CONSTRAINT site_ai_setting_slot
    CHECK ((slot_mode IS NULL) = (profile_id IS NULL) AND (profile_id IS NULL) = (profile_label IS NULL)),
  CONSTRAINT site_ai_setting_routes_to_slot
    CHECK (mode NOT IN ('own_key', 'own_agent', 'local') OR slot_mode IS NOT DISTINCT FROM mode),
  CONSTRAINT site_ai_setting_secret_needed
    CHECK (slot_mode NOT IN ('own_key', 'own_agent') OR secret IS NOT NULL),
  CONSTRAINT site_ai_setting_secret_in_slot
    CHECK (secret IS NULL OR slot_mode IS NOT NULL),
  CONSTRAINT site_ai_setting_last4_with_secret
    CHECK (secret_last4 IS NULL OR secret IS NOT NULL)
);
CREATE UNIQUE INDEX site_ai_setting_once ON site_ai_setting (site_id)
  WHERE deleted_at IS NULL;
SELECT hum_attach_record_table('site_ai_setting');

CREATE OR REPLACE FUNCTION hum_redacted_columns(table_name text) RETURNS text[]
LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE table_name
    WHEN 'login' THEN ARRAY['password_hash', 'link_hash']
    WHEN 'auth_session' THEN ARRAY['token_hash']
    WHEN 'audit_export' THEN ARRAY['content']
    WHEN 'site_ai_setting' THEN ARRAY['secret', 'secret_last4']
    ELSE ARRAY[]::text[]
  END
$$;
