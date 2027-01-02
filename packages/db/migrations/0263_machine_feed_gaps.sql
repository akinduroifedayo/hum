-- Feed gaps and late data (#1737): how often a machine feed's sender shows that
-- it is there, what it says of a period it lost, and what evidence each event is,
-- apart from what its sender was answered. When a mapping was approved, and a
-- feed on, is read from their audit trail, which has every step since 0259, so
-- nothing is filled in here. None of it is in the sync registry, and no table here holds a credential.

-- The longest time between heartbeats an Admin expects. Null is none expected,
-- which every feed from before this has: Hum then can't tell silence from a
-- lost connection.
ALTER TABLE machine_feed ADD COLUMN heartbeat_seconds integer
  CHECK (heartbeat_seconds BETWEEN 10 AND 86400);

-- What evidence an event is, read with the mapping that was approved when it
-- happened. `result`, `reason` and `mapping_id` stay what its sender is answered:
-- version 1 of the API reads every event with the setup of when it came. Only a
-- `live` one may ever start an action, and a `not_eligible` one shows nothing:
-- no approved mapping covers its time, or it came too late. All three are null
-- on an event from before this, which is never live.
ALTER TABLE machine_event
  ADD COLUMN evidence text
    CHECK (evidence IN ('live', 'late', 'held', 'rejected', 'not_eligible')),
  ADD COLUMN evidence_reason text,
  ADD COLUMN evidence_mapping_id uuid REFERENCES machine_mapping (id),
  ADD CONSTRAINT machine_event_evidence CHECK (CASE
    WHEN evidence IS NULL THEN evidence_reason IS NULL AND evidence_mapping_id IS NULL
    WHEN evidence IN ('live', 'late') THEN evidence_reason IS NULL
      AND evidence_mapping_id IS NOT NULL AND observed_at IS NOT NULL
    WHEN evidence = 'not_eligible' THEN evidence_reason IS NOT NULL AND evidence_mapping_id IS NULL
    ELSE evidence_reason IS NOT NULL END),
  ADD CONSTRAINT machine_event_live CHECK (
    evidence IS DISTINCT FROM 'live' OR (result = 'accepted' AND evidence_mapping_id = mapping_id));

-- What happened in a window, whenever it came.
CREATE INDEX machine_event_observed_idx ON machine_event (feed_id, observed_at);
-- The newest valid reading of each mapping, which takes the place of 0259's index
-- of accepted ones.
DROP INDEX machine_event_good_idx;
CREATE INDEX machine_event_valid_idx ON machine_event
  ((coalesce(evidence_mapping_id, mapping_id)), observed_at DESC, event_id COLLATE "C" DESC)
  WHERE evidence IN ('live', 'late') OR (evidence IS NULL AND result = 'accepted');

-- Each stretch in which every heartbeat came in time. A heartbeat moves its ends,
-- so a feed has a row for each time it was lost, not for each heartbeat. Two that
-- a late heartbeat joined both stay, and overlap. None crosses a time the feed was
-- off, or expected no heartbeat.
CREATE TABLE machine_heartbeat (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  site_id uuid NOT NULL REFERENCES site (id),
  feed_id uuid NOT NULL,
  from_at timestamptz NOT NULL,
  until_at timestamptz NOT NULL,
  -- How soon the next was due after the last one.
  seconds integer NOT NULL CHECK (seconds > 0),
  CONSTRAINT machine_heartbeat_feed FOREIGN KEY (feed_id, site_id) REFERENCES machine_feed (id, site_id),
  CONSTRAINT machine_heartbeat_span CHECK (from_at <= until_at)
);
CREATE INDEX machine_heartbeat_feed_idx ON machine_heartbeat (feed_id, until_at DESC);

-- The heartbeats of the last 2 days, each by the time its sender gave it, so one
-- sent again changes nothing. Hum counts none sent more than a day ago or 5
-- minutes ahead, so an older one can't count again and is deleted.
CREATE TABLE machine_heartbeat_sent (
  feed_id uuid NOT NULL,
  site_id uuid NOT NULL REFERENCES site (id),
  sent_at timestamptz NOT NULL,
  received_at timestamptz NOT NULL,
  answer text NOT NULL CHECK (answer IN ('counted', 'late', 'ahead', 'not_expected')),
  PRIMARY KEY (feed_id, sent_at),
  CONSTRAINT machine_heartbeat_sent_feed FOREIGN KEY (feed_id, site_id)
    REFERENCES machine_feed (id, site_id)
);
CREATE INDEX machine_heartbeat_sent_received_idx ON machine_heartbeat_sent (feed_id, received_at);

-- The app may not delete, so this does.
CREATE FUNCTION hum_prune_machine_heartbeats(feed uuid)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$
  DELETE FROM machine_heartbeat_sent
  WHERE feed_id = feed AND received_at <= now() - interval '2 days';
$$;

-- What a sender said of a period, once for each ID the feed gave: everything from
-- it was `sent`, or it is `lost` for good.
CREATE TABLE machine_period (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  site_id uuid NOT NULL REFERENCES site (id),
  feed_id uuid NOT NULL,
  period_id text NOT NULL,
  from_at timestamptz NOT NULL,
  until_at timestamptz NOT NULL,
  says text NOT NULL CHECK (says IN ('sent', 'lost')),
  received_at timestamptz NOT NULL,
  sync_seq bigint NOT NULL DEFAULT nextval('hum_sync_seq'),
  sync_txid xid8 NOT NULL DEFAULT pg_current_xact_id(),
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by text NOT NULL DEFAULT hum_current_actor(),
  CONSTRAINT machine_period_once UNIQUE (feed_id, period_id),
  CONSTRAINT machine_period_feed FOREIGN KEY (feed_id, site_id) REFERENCES machine_feed (id, site_id),
  CONSTRAINT machine_period_span CHECK (from_at < until_at)
);
CREATE INDEX machine_period_feed_idx ON machine_period (feed_id, until_at);

CREATE TRIGGER hum_add_only_no_change BEFORE UPDATE OR DELETE ON machine_period
  FOR EACH ROW EXECUTE FUNCTION hum_add_only_no_change();
CREATE TRIGGER hum_add_only_no_truncate BEFORE TRUNCATE ON machine_period
  FOR EACH STATEMENT EXECUTE FUNCTION hum_add_only_no_change();
CREATE TRIGGER hum_add_only_stamp BEFORE INSERT ON machine_period
  FOR EACH ROW EXECUTE FUNCTION hum_add_only_stamp();
