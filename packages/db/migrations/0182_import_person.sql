-- History names are people, but the import site is not a membership. The
-- contact and pending rate stay off person, out of sync and out of the audit.
CREATE TABLE import_person (
  id uuid PRIMARY KEY REFERENCES person (id),
  organisation_id uuid NOT NULL REFERENCES organisation (id),
  site_id uuid NOT NULL REFERENCES site (id),
  batch_id uuid NOT NULL,
  FOREIGN KEY (organisation_id, site_id) REFERENCES site (organisation_id, id),
  FOREIGN KEY (batch_id, site_id) REFERENCES import_batch (id, site_id),
  email text CHECK (email = lower(btrim(email)) AND email ~ '^[^@\s]+@[^@\s]+$'
                    AND length(email) <= 254),
  rate numeric(12,2) CHECK (rate >= 0),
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
CREATE UNIQUE INDEX import_person_email_once ON import_person (organisation_id, email)
  WHERE deleted_at IS NULL;
CREATE INDEX import_person_site ON import_person (site_id);
SELECT hum_attach_record_table('import_person');

CREATE OR REPLACE FUNCTION hum_redacted_columns(table_name text) RETURNS text[]
LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE table_name
    WHEN 'import_person' THEN ARRAY['email', 'rate']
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
    WHEN 'agent_key' THEN ARRAY['key_hash']
    WHEN 'report_run' THEN ARRAY['content']
    WHEN 'report_draft' THEN ARRAY['name', 'definition']
    WHEN 'report_export' THEN ARRAY['content', 'handover_digest']
    WHEN 'report_handover' THEN ARRAY['commentary']
    WHEN 'report_handover_line' THEN ARRAY['figure', 'note']
    WHEN 'chart_insight_dismissal' THEN ARRAY['observation']
    ELSE ARRAY[]::text[]
  END
$$;
