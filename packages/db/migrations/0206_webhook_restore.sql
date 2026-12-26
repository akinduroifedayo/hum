-- Webhooks after a restore, and who paused one (#1490, #1499; Webhook rules 8 and 9).
--
-- An address may hold a token, and so may a label of its host, so a full
-- export leaves both out and the audit trail redacts both. 0183 says an export
-- holds the address: it no longer does. A restored webhook has none until an
-- Admin gives it one, and the restore switched it off. Any other has one.
ALTER TABLE webhook
  ALTER COLUMN address DROP NOT NULL,
  ALTER COLUMN address_host DROP NOT NULL,
  ADD CONSTRAINT webhook_address_host CHECK ((address IS NULL) = (address_host IS NULL)),
  ADD CONSTRAINT webhook_address_missing CHECK (
    address IS NOT NULL OR deleted_at IS NOT NULL OR off_reason IS NOT DISTINCT FROM 'restore'),
  -- Who paused it last. updated_by is whoever changed anything after that.
  ADD COLUMN paused_by uuid REFERENCES person (id);

-- Replaced whole, so every table is listed. import_person comes with 0182
-- (#1483), whose line 0183 left out.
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
    WHEN 'webhook' THEN ARRAY['address', 'address_host']
    WHEN 'webhook_secret' THEN ARRAY['secret_ciphertext']
    ELSE ARRAY[]::text[]
  END
$$;
