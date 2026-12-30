-- Local delivery bookkeeping only. A test has no event on the shared list.
ALTER TABLE webhook_delivery
  ALTER COLUMN event_id DROP NOT NULL,
  ADD COLUMN test_epoch uuid,
  ADD COLUMN stopped_by text,
  ADD CHECK ((event_id IS NULL) = (test_epoch IS NOT NULL));
ALTER TABLE webhook_try
  ADD COLUMN person_id uuid REFERENCES person(id),
  ADD COLUMN refusal text;

-- Reserve an Admin's send before releasing the transaction for network I/O.
-- Keep only ids, version and safe results, never request bodies or secrets.
CREATE TABLE webhook_command (
  intent uuid PRIMARY KEY,
  site_id uuid NOT NULL REFERENCES site(id),
  person_id uuid NOT NULL REFERENCES person(id),
  epoch uuid NOT NULL,
  operation text NOT NULL CHECK (operation IN ('pause','resume','test','resend')),
  ids uuid[] NOT NULL,
  version integer,
  answer jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX webhook_command_created ON webhook_command (created_at);
CREATE INDEX webhook_delivery_log ON webhook_delivery (webhook_id,created_at DESC,id DESC);

-- Keep the reason when a pause ends before the event reader catches up.
ALTER TABLE webhook_event ADD COLUMN paused uuid[] NOT NULL DEFAULT '{}';
CREATE FUNCTION hum_webhook_paused() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.paused := ARRAY(SELECT id FROM webhook
                      WHERE id = ANY(NEW.switched_off) AND off_reason = 'paused');
  RETURN NEW;
END;
$$;
CREATE TRIGGER hum_webhook_paused BEFORE INSERT ON webhook_event
  FOR EACH ROW WHEN (cardinality(NEW.switched_off) > 0)
  EXECUTE FUNCTION hum_webhook_paused();

CREATE OR REPLACE FUNCTION hum_webhook_stop() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  UPDATE webhook_delivery
    SET state = CASE WHEN NEW.off_reason = 'paused' THEN 'skipped' ELSE 'failed' END,
        skipped = CASE WHEN NEW.off_reason = 'paused' THEN 'off' END,
        stopped_by = NEW.off_reason, due_at = NULL
    WHERE webhook_id = NEW.id AND due_at IS NOT NULL;
  UPDATE webhook_event SET switched_off = array_append(switched_off, NEW.id),
    paused = CASE WHEN NEW.off_reason = 'paused' THEN array_append(paused, NEW.id) ELSE paused END
    WHERE NEW.id = ANY(subscribed) AND NOT NEW.id = ANY(switched_off)
      AND EXISTS (SELECT FROM hum_event_read r WHERE r.event_id = webhook_event.event_id
                  AND reader = 'webhooks' AND read_at IS NULL);
  RETURN NULL;
END;
$$;

CREATE OR REPLACE FUNCTION hum_prune_webhook_deliveries()
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$
  DELETE FROM webhook_command WHERE created_at <= now() - interval '720 hours';
  DELETE FROM webhook_delivery WHERE created_at <= now() - interval '720 hours';
  DELETE FROM webhook_event s WHERE captured_at <= now() - interval '720 hours'
    AND NOT EXISTS (SELECT FROM webhook_delivery d WHERE d.event_id = s.event_id);
$$;
