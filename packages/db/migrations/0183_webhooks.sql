-- Webhooks (#1490; Webhook rules 1 to 4 and 7 to 9): what an Admin set up at a
-- site, its signing secrets, and whether the site may send to private
-- addresses. None of it is in the sync registry.
--
-- For #1487: an export holds `webhook`, its address included, and
-- `site_webhook_setting`, and leaves `webhook_secret` out. Its settle() turns
-- `webhook`'s user triggers off with the others, because there is no actor
-- yet, and runs
--   UPDATE webhook SET off_reason = 'restore', off_since = now() WHERE deleted_at IS NULL
-- Those webhooks then send nothing until an Admin switches each on, which
-- issues its only secret. Without this one would read as on with no secret,
-- and couldn't be switched on. Its update that makes every agent read-only is
-- safe as it is.

-- An account made for one webhook is an agent of kind 'webhook'. It is never
-- called with, so it has no key, no grant and nobody it acts for, and
-- `audit_entry_source_check` refuses any change made as it.
ALTER TABLE agent
  DROP CONSTRAINT agent_kind_check,
  ADD CONSTRAINT agent_kind_check CHECK (kind IN ('agent', 'integration', 'webhook')),
  ADD CONSTRAINT agent_webhook_alone CHECK (kind <> 'webhook' OR acts_for_id IS NULL);

CREATE FUNCTION hum_not_webhook_account() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM agent a WHERE a.id = NEW.agent_id AND a.kind = 'webhook') THEN
    RAISE EXCEPTION 'webhook_account_refused';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER hum_a_not_webhook_account BEFORE INSERT ON agent_key
  FOR EACH ROW EXECUTE FUNCTION hum_not_webhook_account();
CREATE TRIGGER hum_a_not_webhook_account BEFORE INSERT ON agent_grant
  FOR EACH ROW EXECUTE FUNCTION hum_not_webhook_account();

CREATE TABLE webhook (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  site_id uuid NOT NULL REFERENCES site (id),
  name text NOT NULL CHECK (name = btrim(name) AND name <> ''),
  address text NOT NULL,
  -- The address is redacted in the audit trail, so this says where it sends.
  address_host text NOT NULL,
  address_needs text NOT NULL CHECK (address_needs IN ('nothing', 'private', 'private_http')),
  -- Kinds from NOTIFICATION_EVENTS (@hum/session); the server refuses others.
  events text[] NOT NULL DEFAULT '{}' CHECK (array_position(events, NULL) IS NULL),
  account_id uuid NOT NULL REFERENCES agent (id),
  last_intent uuid NOT NULL,
  off_reason text CHECK (off_reason IN ('restore')),
  off_since timestamptz,
  version integer NOT NULL DEFAULT 1,
  field_versions jsonb NOT NULL DEFAULT '{}'::jsonb,
  sync_seq bigint NOT NULL DEFAULT 0,
  sync_txid xid8 NOT NULL DEFAULT pg_current_xact_id(),
  deleted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by text NOT NULL DEFAULT '',
  CONSTRAINT webhook_off CHECK ((off_reason IS NULL) = (off_since IS NULL)),
  CONSTRAINT webhook_at_site UNIQUE (id, site_id)
);
CREATE INDEX webhook_site_idx ON webhook (site_id) WHERE deleted_at IS NULL;
CREATE INDEX webhook_account_idx ON webhook (account_id);
CREATE UNIQUE INDEX webhook_intent ON webhook (last_intent);

CREATE TABLE webhook_secret (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  site_id uuid NOT NULL REFERENCES site (id),
  webhook_id uuid NOT NULL,
  secret_ciphertext text,
  -- When a replaced secret stops working. The current one has no end.
  works_until timestamptz,
  version integer NOT NULL DEFAULT 1,
  field_versions jsonb NOT NULL DEFAULT '{}'::jsonb,
  sync_seq bigint NOT NULL DEFAULT 0,
  sync_txid xid8 NOT NULL DEFAULT pg_current_xact_id(),
  deleted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by text NOT NULL DEFAULT '',
  CONSTRAINT webhook_secret_webhook FOREIGN KEY (webhook_id, site_id)
    REFERENCES webhook (id, site_id),
  CONSTRAINT webhook_secret_cleared CHECK (
    (secret_ciphertext IS NULL) = (deleted_at IS NOT NULL))
);
CREATE INDEX webhook_secret_webhook_idx ON webhook_secret (webhook_id);
CREATE UNIQUE INDEX webhook_secret_current ON webhook_secret (webhook_id)
  WHERE works_until IS NULL AND deleted_at IS NULL;

-- No row means private addresses are refused.
CREATE TABLE site_webhook_setting (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  site_id uuid NOT NULL REFERENCES site (id),
  private_addresses text NOT NULL CHECK (private_addresses IN ('refused', 'https', 'http')),
  last_intent uuid NOT NULL,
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
CREATE UNIQUE INDEX site_webhook_setting_once ON site_webhook_setting (site_id)
  WHERE deleted_at IS NULL;
CREATE UNIQUE INDEX site_webhook_setting_intent ON site_webhook_setting (last_intent);

-- A webhook stays at its site, runs as an outside account of that
-- organisation, and once removed stays removed, with no secret left. A
-- dedicated account belongs to one webhook.
CREATE FUNCTION hum_webhook_rules() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  account_kind text;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF OLD.deleted_at IS NOT NULL THEN
      RAISE EXCEPTION 'webhook_removed';
    END IF;
    IF NEW.site_id IS DISTINCT FROM OLD.site_id THEN
      RAISE EXCEPTION 'webhook_fixed';
    END IF;
    IF NEW.deleted_at IS NOT NULL AND EXISTS (
         SELECT 1 FROM webhook_secret s
         WHERE s.webhook_id = NEW.id AND s.deleted_at IS NULL) THEN
      RAISE EXCEPTION 'webhook_secret_still_works';
    END IF;
    IF NEW.account_id = OLD.account_id THEN
      RETURN NEW;
    END IF;
  END IF;
  SELECT a.kind INTO account_kind
  FROM agent a JOIN site s ON s.organisation_id = a.organisation_id
  WHERE a.id = NEW.account_id AND s.id = NEW.site_id AND a.acts_for_id IS NULL;
  IF account_kind IS NULL THEN
    RAISE EXCEPTION 'webhook_account_invalid';
  END IF;
  IF account_kind = 'webhook' THEN
    -- Locked, so two webhooks can't take it at once.
    PERFORM 1 FROM agent WHERE id = NEW.account_id FOR NO KEY UPDATE;
    IF EXISTS (SELECT 1 FROM webhook w
               WHERE w.account_id = NEW.account_id AND w.id <> NEW.id) THEN
      RAISE EXCEPTION 'webhook_account_taken';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER hum_a_webhook_rules BEFORE INSERT OR UPDATE ON webhook
  FOR EACH ROW EXECUTE FUNCTION hum_webhook_rules();

-- A secret belongs to one live webhook. It can be given an end and be
-- cleared, each once, and never changed.
CREATE FUNCTION hum_webhook_secret_rules() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NOT EXISTS (SELECT 1 FROM webhook w
                   WHERE w.id = NEW.webhook_id AND w.deleted_at IS NULL) THEN
      RAISE EXCEPTION 'webhook_removed';
    END IF;
  ELSIF OLD.deleted_at IS NOT NULL
     OR (NEW.site_id, NEW.webhook_id) IS DISTINCT FROM (OLD.site_id, OLD.webhook_id)
     OR (NEW.secret_ciphertext IS NOT NULL
         AND NEW.secret_ciphertext IS DISTINCT FROM OLD.secret_ciphertext)
     OR (OLD.works_until IS NOT NULL AND NEW.works_until IS DISTINCT FROM OLD.works_until) THEN
    RAISE EXCEPTION 'webhook_secret_fixed';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER hum_a_webhook_secret_rules BEFORE INSERT OR UPDATE ON webhook_secret
  FOR EACH ROW EXECUTE FUNCTION hum_webhook_secret_rules();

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
    WHEN 'agent_key' THEN ARRAY['key_hash']
    WHEN 'report_run' THEN ARRAY['content']
    WHEN 'report_draft' THEN ARRAY['name', 'definition']
    WHEN 'report_export' THEN ARRAY['content', 'handover_digest']
    WHEN 'report_handover' THEN ARRAY['commentary']
    WHEN 'report_handover_line' THEN ARRAY['figure', 'note']
    WHEN 'chart_insight_dismissal' THEN ARRAY['observation']
    WHEN 'webhook' THEN ARRAY['address']
    WHEN 'webhook_secret' THEN ARRAY['secret_ciphertext']
    ELSE ARRAY[]::text[]
  END
$$;

SELECT hum_attach_record_table('webhook');
SELECT hum_attach_record_table('webhook_secret');
SELECT hum_attach_record_table('site_webhook_setting');
