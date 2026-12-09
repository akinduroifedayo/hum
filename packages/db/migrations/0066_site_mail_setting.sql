-- SMTP configuration is site-scoped, audited, and never in the sync registry.
CREATE TABLE site_mail_setting (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  site_id uuid NOT NULL REFERENCES site (id),
  host text,
  port integer CHECK (port BETWEEN 1 AND 65535),
  security text CHECK (security IN ('tls', 'starttls', 'none')),
  username text,
  password_ciphertext text,
  password_generation integer CHECK (password_generation > 0),
  from_name text,
  from_address text,
  version integer NOT NULL DEFAULT 1,
  field_versions jsonb NOT NULL DEFAULT '{}'::jsonb,
  sync_seq bigint NOT NULL DEFAULT 0,
  sync_txid xid8 NOT NULL DEFAULT pg_current_xact_id(),
  deleted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by text NOT NULL DEFAULT '',
  CONSTRAINT site_mail_setting_sign_in CHECK (
    (username IS NULL) = (password_ciphertext IS NULL) AND
    (password_generation IS NULL) = (password_ciphertext IS NULL)
  ),
  CONSTRAINT site_mail_setting_live_fields CHECK (
    (host IS NOT NULL) = (deleted_at IS NULL) AND
    (port IS NOT NULL) = (deleted_at IS NULL) AND
    (security IS NOT NULL) = (deleted_at IS NULL) AND
    (from_name IS NOT NULL) = (deleted_at IS NULL) AND
    (from_address IS NOT NULL) = (deleted_at IS NULL) AND
    (deleted_at IS NULL OR username IS NULL)
  )
);
CREATE UNIQUE INDEX site_mail_setting_once ON site_mail_setting (site_id)
  WHERE deleted_at IS NULL;
SELECT hum_attach_record_table('site_mail_setting');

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
    ELSE ARRAY[]::text[]
  END
$$;

-- One stable row per logical send. NULL outcome is queued and hidden from the log.
CREATE TABLE mail_delivery (
  id uuid PRIMARY KEY,
  site_id uuid NOT NULL REFERENCES site (id),
  created_at timestamptz NOT NULL DEFAULT now(),
  event text NOT NULL CHECK (event <> ''),
  recipient_person_id uuid REFERENCES person (id),
  recipient_address text NOT NULL CHECK (
    recipient_address = btrim(recipient_address) AND length(recipient_address) BETWEEN 1 AND 254
  ),
  record_table text,
  record_id uuid,
  outcome text CHECK (outcome IN ('sent', 'delivered', 'failed', 'not_sent')),
  attempt_count integer NOT NULL DEFAULT 0 CHECK (attempt_count >= 0),
  last_attempt_at timestamptz,
  failure_reason text CHECK (
    failure_reason IN ('connect', 'timeout', 'starttls', 'tls', 'certificate', 'sign_in', 'sender', 'send')
  ),
  failure_code integer CHECK (failure_code BETWEEN 400 AND 599),
  failure_host text CHECK (length(failure_host) BETWEEN 1 AND 253),
  failure_port integer CHECK (failure_port BETWEEN 1 AND 65535),
  CHECK ((record_table IS NULL) = (record_id IS NULL)),
  CHECK (event NOT IN ('invite', 'password_reset') OR record_id IS NULL),
  CHECK ((attempt_count = 0) = (last_attempt_at IS NULL)),
  CHECK (outcome IS NOT NULL OR attempt_count = 0),
  CHECK (outcome IS NULL OR outcome = 'not_sent' OR attempt_count > 0),
  CHECK ((outcome IS NOT DISTINCT FROM 'failed') = (failure_reason IS NOT NULL)),
  CHECK (failure_code IS NULL OR (failure_reason IS NOT NULL AND failure_reason IN ('sign_in', 'sender', 'send'))),
  CHECK ((failure_host IS NULL) = (failure_port IS NULL)),
  CHECK (failure_host IS NULL OR (failure_reason IS NOT NULL AND failure_reason IN ('connect', 'starttls', 'tls')))
);
CREATE INDEX mail_delivery_log ON mail_delivery (site_id, created_at DESC, id DESC)
  WHERE outcome IS NOT NULL;
CREATE INDEX mail_delivery_retention ON mail_delivery (created_at);

-- Neither message text nor the queue schedule belongs in the delivery read projection.
CREATE TABLE mail_queue (
  delivery_id uuid PRIMARY KEY REFERENCES mail_delivery (id) ON DELETE CASCADE,
  setting_id uuid NOT NULL REFERENCES site_mail_setting (id),
  payload_ciphertext text,
  next_attempt_at timestamptz,
  CHECK (next_attempt_at IS NULL OR payload_ciphertext IS NOT NULL)
);
CREATE INDEX mail_queue_ready ON mail_queue (next_attempt_at)
  WHERE next_attempt_at IS NOT NULL;

CREATE OR REPLACE FUNCTION hum_prune_notifications()
RETURNS TABLE (notifications integer, events integer)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  cutoff timestamptz := now() - interval '90 days';
BEGIN
  DELETE FROM notification WHERE last_event_at < cutoff;
  GET DIAGNOSTICS notifications = ROW_COUNT;
  DELETE FROM hum_event WHERE created_at < cutoff;
  GET DIAGNOSTICS events = ROW_COUNT;
  DELETE FROM mail_delivery WHERE created_at < cutoff;
  RETURN NEXT;
END;
$$;
