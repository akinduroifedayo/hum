-- Notifications (#413, Notifications rules 2, 6, 7, 11, 12).
--
-- These three tables are the notifications class (AGENTS.md, Data model):
-- outside the audit trail and the keep-forever rule. They carry no record
-- stamps or audit triggers, a notification or a read mark is not a change
-- (rule 11), and rows past the keep time are deleted by
-- hum_prune_notifications(). The schema contract lists them as exempt.
--
-- hum_event is the one event list (rule 2): an authority function writes a
-- row inside its own transaction, so the event exists exactly when the change
-- does. A dispatcher fans each event out to the people it tells. The payload
-- holds ids and short codes only: never notes, costs, photos or a requester's
-- details (rule 8).

CREATE TABLE hum_event (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organisation_id uuid NOT NULL REFERENCES organisation(id),
  site_id uuid REFERENCES site(id),
  kind text NOT NULL,
  record_table text NOT NULL,
  record_id uuid NOT NULL,
  -- The writer as hum.actor had it (a person's id, `request:<id>` or
  -- `system:<name>`), and the person when it is one.
  actor text NOT NULL,
  actor_person_id uuid REFERENCES person(id),
  actor_role text,
  source text NOT NULL,
  made_offline boolean NOT NULL DEFAULT false,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  dispatch_after timestamptz NOT NULL DEFAULT now(),
  dispatched_at timestamptz
);

-- The dispatcher's claim: earliest eligible attempt first.
CREATE INDEX hum_event_undispatched ON hum_event (dispatch_after, created_at, id)
  WHERE dispatched_at IS NULL;
CREATE INDEX hum_event_created ON hum_event (created_at);

-- One row per person per record group: further events on the same record for
-- the same person within 2 minutes of the latest join it (rule 6).
CREATE TABLE notification (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organisation_id uuid NOT NULL REFERENCES organisation(id),
  person_id uuid NOT NULL REFERENCES person(id),
  site_id uuid REFERENCES site(id),
  -- The kind of the latest event in the group.
  kind text NOT NULL,
  record_table text NOT NULL,
  record_id uuid NOT NULL,
  first_event_at timestamptz NOT NULL,
  last_event_at timestamptz NOT NULL,
  update_count integer NOT NULL DEFAULT 1 CHECK (update_count >= 1),
  read_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- The inbox: a person's newest first, paged by (last_event_at, id).
CREATE INDEX notification_inbox
  ON notification (person_id, last_event_at DESC, id DESC);
CREATE INDEX notification_unread
  ON notification (person_id, last_event_at DESC, id DESC)
  WHERE read_at IS NULL;
-- Coalescing: the person's latest group on a record.
CREATE INDEX notification_record
  ON notification (person_id, record_table, record_id, last_event_at DESC);
CREATE INDEX notification_last_event ON notification (last_event_at);

-- Which events a notification holds. The unique key makes a retried dispatch
-- tell nobody twice.
CREATE TABLE notification_item (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  notification_id uuid NOT NULL REFERENCES notification(id) ON DELETE CASCADE,
  event_id uuid NOT NULL REFERENCES hum_event(id) ON DELETE CASCADE,
  person_id uuid NOT NULL REFERENCES person(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (event_id, person_id)
);
CREATE INDEX notification_item_notification
  ON notification_item (notification_id, created_at);

-- The server's login may select, insert and update but never delete, so the
-- daily prune runs as the owner. The keep time is fixed here (90 days, rule
-- 11) so the caller cannot remove anything younger.
CREATE FUNCTION hum_prune_notifications()
RETURNS TABLE (notifications integer, events integer)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  cutoff timestamptz := now() - interval '90 days';
BEGIN
  DELETE FROM notification WHERE last_event_at < cutoff;
  GET DIAGNOSTICS notifications = ROW_COUNT;
  DELETE FROM hum_event WHERE created_at < cutoff;
  GET DIAGNOSTICS events = ROW_COUNT;
  RETURN NEXT;
END;
$$;
