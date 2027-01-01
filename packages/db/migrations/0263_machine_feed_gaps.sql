-- Feed gaps and late data (#1737): how often a machine feed's sender shows that
-- it is there, what it says of a period it lost, and whether each event was live
-- or late when it came. When a mapping was approved, and a feed on, is read from
-- their audit trail, which has every step since 0259, so nothing is filled in
-- here. None of it is in the sync registry, and no table here holds a credential.

-- The longest time between heartbeats an Admin expects. Null is none expected,
-- which every feed from before this has: Hum then can't tell silence from a
-- lost connection.
ALTER TABLE machine_feed ADD COLUMN heartbeat_seconds integer
  CHECK (heartbeat_seconds BETWEEN 10 AND 86400);

-- Whether an accepted event was its signal's newest and recent when it came. Only
-- a `live` one may ever start an action. Null on an accepted one means it is from
-- before this, and never live.
ALTER TABLE machine_event ADD COLUMN arrival text CHECK (arrival IN ('live', 'late')),
  ADD CONSTRAINT machine_event_arrival CHECK (arrival IS NULL OR result = 'accepted');

-- What happened in a window, whenever it came.
CREATE INDEX machine_event_observed_idx ON machine_event (feed_id, observed_at);

-- Each stretch in which every heartbeat came in time. A heartbeat moves its ends,
-- so a feed has a row for each time it was lost, not for each heartbeat. Two that
-- a late heartbeat joined both stay, and overlap.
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
