-- Webhook rules 3, 5, 6 and 8. Exclude all three tables from exports.
ALTER TABLE webhook DROP CONSTRAINT webhook_off_reason_check,
  ADD CONSTRAINT webhook_off_reason_check CHECK (off_reason IN ('restore','paused','failures'));

-- Freeze membership only, never payloads or access. A delayed reader can run
-- after registration, a subscription edit, or a switch back on. Event times
-- (including a sweep's own clock) cannot establish that ordering.
CREATE TABLE webhook_event (
  event_id uuid PRIMARY KEY REFERENCES hum_event(id) ON DELETE CASCADE,
  epoch uuid NOT NULL,
  subscribed uuid[] NOT NULL,
  switched_off uuid[] NOT NULL,
  captured_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX webhook_event_captured ON webhook_event (captured_at);

CREATE FUNCTION hum_webhook_subscribers() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO webhook_event (event_id, epoch, subscribed, switched_off)
  SELECT NEW.id, (SELECT id FROM sync_epoch), array_agg(w.id),
         coalesce(array_agg(w.id) FILTER (WHERE w.off_reason IS NOT NULL), '{}')
  FROM webhook w
  WHERE w.site_id = NEW.site_id AND w.deleted_at IS NULL AND NEW.kind = ANY(w.events)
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
CREATE TRIGGER hum_webhook_subscribers AFTER INSERT ON hum_event
  FOR EACH ROW WHEN (NEW.site_id IS NOT NULL AND NEW.kind <> 'work_due_sweep')
  EXECUTE FUNCTION hum_webhook_subscribers();

CREATE TABLE webhook_delivery (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  webhook_id uuid NOT NULL REFERENCES webhook(id),
  event_id uuid NOT NULL REFERENCES webhook_event(event_id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL,
  due_at timestamptz,
  claim uuid,
  claimed_until timestamptz,
  attempts integer NOT NULL DEFAULT 0,
  state text NOT NULL CHECK (state IN ('waiting','retry','accepted','skipped','failed')),
  skipped text,
  UNIQUE (event_id, webhook_id),
  CHECK ((claim IS NULL) = (claimed_until IS NULL)),
  CHECK ((state IN ('waiting','retry')) = (due_at IS NOT NULL)),
  CHECK ((state = 'skipped') = (skipped IS NOT NULL))
);
CREATE INDEX webhook_delivery_due ON webhook_delivery (webhook_id, due_at) WHERE due_at IS NOT NULL;
CREATE INDEX webhook_delivery_created ON webhook_delivery (created_at);
CREATE UNIQUE INDEX webhook_delivery_busy ON webhook_delivery (webhook_id) WHERE claim IS NOT NULL;

CREATE TABLE webhook_try (
  delivery_id uuid NOT NULL REFERENCES webhook_delivery(id) ON DELETE CASCADE,
  attempt integer NOT NULL,
  tried_at timestamptz NOT NULL,
  manual boolean NOT NULL,
  outcome text NOT NULL CHECK (outcome IN ('accepted','not_accepted','refused','no_answer')),
  status integer,
  PRIMARY KEY (delivery_id, attempt)
);

-- Stop outstanding retries even if an Admin switches back on between drains.
CREATE FUNCTION hum_webhook_stop() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  UPDATE webhook_delivery SET state = 'skipped', skipped = 'off', due_at = NULL
    WHERE webhook_id = NEW.id AND due_at IS NOT NULL;
  UPDATE webhook_event SET switched_off = array_append(switched_off, NEW.id)
    WHERE NEW.id = ANY(subscribed) AND NOT NEW.id = ANY(switched_off)
      AND EXISTS (SELECT FROM hum_event_read r WHERE r.event_id = webhook_event.event_id
                  AND reader = 'webhooks' AND read_at IS NULL);
  RETURN NULL;
END;
$$;
CREATE TRIGGER hum_webhook_stop AFTER UPDATE ON webhook
  FOR EACH ROW WHEN (NEW.off_reason IS NOT NULL AND OLD.off_reason IS NULL)
  EXECUTE FUNCTION hum_webhook_stop();

CREATE FUNCTION hum_prune_webhook_deliveries()
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$
  DELETE FROM webhook_delivery WHERE created_at <= now() - interval '720 hours';
  DELETE FROM webhook_event s WHERE captured_at <= now() - interval '720 hours'
    AND NOT EXISTS (SELECT FROM webhook_delivery d WHERE d.event_id = s.event_id);
$$;
