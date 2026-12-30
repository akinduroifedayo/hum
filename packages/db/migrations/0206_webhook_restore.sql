-- Webhooks after a restore, who paused one, and events that name no site
-- (#1490, #1499; Webhook rules 2, 3, 8 and 9).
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

-- Whether a webhook may hear of an event (Event rules 1 and 3). One that names
-- a site is that site's. An agent's names none: it goes only where the agent
-- works. With its grants, it goes only to accounts that are Admin there, so
-- that no other has even a skipped row to say the agent exists. A part, vendor
-- or document that every site shares goes to each of them, and the payload
-- decides the rest. Any other goes nowhere until it is placed here.
CREATE FUNCTION hum_webhook_hears(
  site uuid, account uuid, event_site uuid, record_table text, record uuid)
RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT CASE WHEN record_table NOT IN ('agent', 'agent_grant')
    THEN event_site = site OR event_site IS NULL AND record_table IN ('part', 'vendor', 'document')
    ELSE (event_site = site OR event_site IS NULL AND EXISTS (
        SELECT FROM person p
        LEFT JOIN site_member m ON m.person_id = p.id::text AND m.site_id = site AND m.deleted_at IS NULL
        WHERE p.id = record AND (p.company_role IS NOT NULL OR cardinality(m.roles) > 0)))
      AND EXISTS (
        SELECT FROM person p
        LEFT JOIN site_member m ON m.person_id = p.id::text AND m.site_id = site AND m.deleted_at IS NULL
        WHERE p.id = account AND p.deleted_at IS NULL AND p.access_ended_at IS NULL
          AND 'Admin' = ANY (m.roles || p.company_role))
  END
$$;

-- As 0194 made it, and now for an event that names no site too.
CREATE OR REPLACE FUNCTION hum_webhook_subscribers() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO webhook_event (event_id, epoch, subscribed, switched_off)
  SELECT NEW.id, (SELECT id FROM sync_epoch), array_agg(w.id),
         coalesce(array_agg(w.id) FILTER (WHERE w.off_reason IS NOT NULL), '{}')
  FROM webhook w JOIN site s ON s.id = w.site_id
  WHERE w.deleted_at IS NULL AND NEW.kind = ANY(w.events)
    AND s.organisation_id = NEW.organisation_id AND s.deleted_at IS NULL
    AND hum_webhook_hears(w.site_id, w.account_id, NEW.site_id, NEW.record_table, NEW.record_id)
  HAVING count(*) > 0;

  -- A clean restore target must have no reader rows of its own. Register
  -- on first use. hum_event_to_readers ran before this trigger, so give
  -- this event its mark too, even for concurrent first events.
  IF FOUND AND NOT EXISTS (SELECT FROM hum_event_read
                           WHERE event_id = NEW.id AND reader = 'webhooks') THEN
    INSERT INTO hum_event_reader (name) VALUES ('webhooks') ON CONFLICT DO NOTHING;
    INSERT INTO hum_event_read (event_id, reader) VALUES (NEW.id, 'webhooks');
  END IF;
  RETURN NULL;
END;
$$;
DROP TRIGGER hum_webhook_subscribers ON hum_event;
CREATE TRIGGER hum_webhook_subscribers AFTER INSERT ON hum_event
  FOR EACH ROW WHEN (NEW.kind <> 'work_due_sweep')
  EXECUTE FUNCTION hum_webhook_subscribers();
