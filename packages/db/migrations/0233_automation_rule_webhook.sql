-- An automation rule calls a webhook (#1503; Automation rule 3, Webhook rules
-- 5, 6 and 8). The call is an ordinary webhook_delivery, so one event reaches
-- a webhook once, under one ID, whether a rule, its own events or both ask.
ALTER TABLE webhook_delivery
  -- A rule asked for it, so it goes whatever events the webhook asks for.
  ADD COLUMN by_rule boolean NOT NULL DEFAULT false,
  -- The automation_rule_run rows that say it was called. If it is stopped
  -- before its first try, they are corrected and this is emptied.
  ADD COLUMN rule_runs uuid[] NOT NULL DEFAULT '{}';
CREATE INDEX webhook_delivery_rule_stopped ON webhook_delivery (id)
  WHERE rule_runs <> '{}' AND attempts = 0 AND due_at IS NULL;

-- The webhooks that rules on for the event name, as `subscribed` is for the
-- webhooks' own events: one paused before the rules have run stays skipped.
ALTER TABLE webhook_event ADD COLUMN called uuid[] NOT NULL DEFAULT '{}';

-- As 0206 made it, and now for the webhooks a rule calls too. A rule's call
-- needs no subscription, but the webhook must still be of the rule's site and
-- one that may hear of the event. Ids are compared as text, so an action that
-- doesn't read never fails the change that wrote the event.
CREATE OR REPLACE FUNCTION hum_webhook_subscribers() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  named text[] := ARRAY(
    SELECT lower(action ->> 'webhook')
    FROM automation_rule r
    CROSS JOIN LATERAL jsonb_array_elements(
      CASE WHEN jsonb_typeof(r.actions) = 'array' THEN r.actions ELSE '[]' END) action
    WHERE r.site_id = NEW.site_id AND r.switch_id = ANY (NEW.rules_on)
      AND action ->> 'kind' = 'webhook' AND action ->> 'webhook' IS NOT NULL);
BEGIN
  INSERT INTO webhook_event (event_id, epoch, subscribed, called, switched_off)
  SELECT NEW.id, (SELECT id FROM sync_epoch),
         coalesce(array_agg(w.id) FILTER (WHERE NEW.kind = ANY (w.events)), '{}'),
         coalesce(array_agg(w.id) FILTER (WHERE w.site_id = NEW.site_id AND w.id::text = ANY (named)), '{}'),
         coalesce(array_agg(w.id) FILTER (WHERE w.off_reason IS NOT NULL), '{}')
  FROM webhook w JOIN site s ON s.id = w.site_id
  WHERE w.deleted_at IS NULL
    AND (NEW.kind = ANY (w.events) OR (w.site_id = NEW.site_id AND w.id::text = ANY (named)))
    AND s.organisation_id = NEW.organisation_id AND s.deleted_at IS NULL
    AND hum_webhook_hears(w.site_id, w.account_id, NEW.site_id, NEW.record_table, NEW.record_id)
  HAVING count(*) > 0;

  -- A clean restore target must have no reader rows of its own. Register
  -- on first use. hum_event_to_readers ran before this trigger, so give
  -- this event its mark too, even for concurrent first events.
  IF EXISTS (SELECT FROM webhook_event WHERE event_id = NEW.id AND subscribed <> '{}')
     AND NOT EXISTS (SELECT FROM hum_event_read
                     WHERE event_id = NEW.id AND reader = 'webhooks') THEN
    INSERT INTO hum_event_reader (name) VALUES ('webhooks') ON CONFLICT DO NOTHING;
    INSERT INTO hum_event_read (event_id, reader) VALUES (NEW.id, 'webhooks');
  END IF;
  RETURN NULL;
END;
$$;

CREATE OR REPLACE FUNCTION hum_webhook_stop() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  UPDATE webhook_delivery
    SET state = CASE WHEN NEW.off_reason = 'paused' THEN 'skipped' ELSE 'failed' END,
        skipped = CASE WHEN NEW.off_reason = 'paused' THEN 'off' END,
        stopped_by = NEW.off_reason, due_at = NULL
    WHERE webhook_id = NEW.id AND due_at IS NOT NULL;
  UPDATE webhook_event SET switched_off = array_append(switched_off, NEW.id),
    paused = CASE WHEN NEW.off_reason = 'paused' THEN array_append(paused, NEW.id) ELSE paused END
    WHERE NEW.id = ANY(subscribed || called) AND NOT NEW.id = ANY(switched_off)
      AND EXISTS (SELECT FROM hum_event_read r WHERE r.event_id = webhook_event.event_id
                  AND r.reader IN ('webhooks', 'automation_rules') AND r.read_at IS NULL);
  RETURN NULL;
END;
$$;
