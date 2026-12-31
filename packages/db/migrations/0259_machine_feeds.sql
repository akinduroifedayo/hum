-- Machine feeds (#1735): what an Admin set up for one integration to send from
-- machines at a site, every version of what each signal means, and what arrived.
-- None of it is in the sync registry, and nothing here writes to an asset, a
-- meter, a PM or work. A feed's key is its integration's (`agent_key`), so no
-- table here holds a credential.

-- So a signal, and what it sent, can only name an asset of its own site.
ALTER TABLE asset ADD CONSTRAINT asset_at_site UNIQUE (id, site_id);

CREATE TABLE machine_feed (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  site_id uuid NOT NULL REFERENCES site (id),
  name text NOT NULL CHECK (name = btrim(name) AND name <> ''),
  -- The integration it comes from. Another one is another feed.
  sender_id uuid NOT NULL REFERENCES agent (id),
  -- `on` is a site Admin's permission to save what it sends. A restore writes `restored`.
  state text NOT NULL DEFAULT 'testing' CHECK (state IN ('testing', 'on', 'off', 'restored')),
  state_since timestamptz NOT NULL DEFAULT now(),
  -- Who turned it on or off. Nobody did for a new or a restored one.
  state_by uuid REFERENCES person (id),
  version integer NOT NULL DEFAULT 1,
  field_versions jsonb NOT NULL DEFAULT '{}'::jsonb,
  sync_seq bigint NOT NULL DEFAULT 0,
  sync_txid xid8 NOT NULL DEFAULT pg_current_xact_id(),
  deleted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by text NOT NULL DEFAULT '',
  CONSTRAINT machine_feed_at_site UNIQUE (id, site_id),
  CONSTRAINT machine_feed_removed_off CHECK (deleted_at IS NULL OR state <> 'on')
);
CREATE UNIQUE INDEX machine_feed_name_once ON machine_feed (site_id, lower(name)) WHERE deleted_at IS NULL;
CREATE INDEX machine_feed_sender_idx ON machine_feed (sender_id);

-- One signal of a feed, with what it means now. `approved` is the mapping an
-- Admin turned on: nothing is saved while it isn't the current one.
CREATE TABLE machine_signal (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  site_id uuid NOT NULL REFERENCES site (id),
  feed_id uuid NOT NULL,
  name text NOT NULL CHECK (name = btrim(name) AND name <> ''),
  asset_id uuid NOT NULL,
  meaning text NOT NULL CHECK (meaning IN ('state', 'fault', 'hours', 'cycles', 'condition')),
  measures text,
  unit text,
  -- What each value means: [{"value","means"}] for a state, [{"value","text"}] for a fault.
  words jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(words) = 'array'),
  mapping integer NOT NULL DEFAULT 1 CHECK (mapping > 0),
  approved integer CHECK (approved > 0 AND approved <= mapping),
  version integer NOT NULL DEFAULT 1,
  field_versions jsonb NOT NULL DEFAULT '{}'::jsonb,
  sync_seq bigint NOT NULL DEFAULT 0,
  sync_txid xid8 NOT NULL DEFAULT pg_current_xact_id(),
  deleted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by text NOT NULL DEFAULT '',
  CONSTRAINT machine_signal_feed FOREIGN KEY (feed_id, site_id) REFERENCES machine_feed (id, site_id),
  CONSTRAINT machine_signal_asset FOREIGN KEY (asset_id, site_id) REFERENCES asset (id, site_id),
  CONSTRAINT machine_signal_at_feed UNIQUE (id, feed_id, site_id),
  CONSTRAINT machine_signal_unit CHECK ((unit IS NULL) = (meaning IN ('state', 'fault'))),
  CONSTRAINT machine_signal_measures CHECK ((measures IS NOT NULL) = (meaning = 'condition')),
  CONSTRAINT machine_signal_words CHECK ((words <> '[]'::jsonb) = (meaning IN ('state', 'fault')))
);
CREATE UNIQUE INDEX machine_signal_name_once ON machine_signal (feed_id, name) WHERE deleted_at IS NULL;
CREATE INDEX machine_signal_asset_idx ON machine_signal (asset_id) WHERE deleted_at IS NULL;

-- Every mapping a signal has had, kept as it was, so an event always says what
-- it was read with.
CREATE TABLE machine_mapping (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  site_id uuid NOT NULL REFERENCES site (id),
  feed_id uuid NOT NULL,
  signal_id uuid NOT NULL,
  number integer NOT NULL CHECK (number > 0),
  asset_id uuid NOT NULL,
  meaning text NOT NULL CHECK (meaning IN ('state', 'fault', 'hours', 'cycles', 'condition')),
  measures text,
  unit text,
  words jsonb NOT NULL,
  sync_seq bigint NOT NULL DEFAULT nextval('hum_sync_seq'),
  sync_txid xid8 NOT NULL DEFAULT pg_current_xact_id(),
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by text NOT NULL DEFAULT hum_current_actor(),
  CONSTRAINT machine_mapping_signal FOREIGN KEY (signal_id, feed_id, site_id)
    REFERENCES machine_signal (id, feed_id, site_id),
  CONSTRAINT machine_mapping_asset FOREIGN KEY (asset_id, site_id) REFERENCES asset (id, site_id),
  CONSTRAINT machine_mapping_once UNIQUE (signal_id, number),
  CONSTRAINT machine_mapping_at_feed UNIQUE (id, feed_id, site_id, signal_id, asset_id)
);

-- What a turned-on feed sent, once for each ID the feed gave, and what Hum made
-- of it. `sent` is the event as it came, so another payload under its ID shows.
CREATE TABLE machine_event (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  site_id uuid NOT NULL REFERENCES site (id),
  feed_id uuid NOT NULL,
  event_id text NOT NULL,
  sent jsonb NOT NULL,
  observed_at timestamptz,
  received_at timestamptz NOT NULL,
  result text NOT NULL CHECK (result IN ('accepted', 'held', 'rejected')),
  reason text,
  signal_id uuid,
  mapping_id uuid,
  asset_id uuid,
  sync_seq bigint NOT NULL DEFAULT nextval('hum_sync_seq'),
  sync_txid xid8 NOT NULL DEFAULT pg_current_xact_id(),
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by text NOT NULL DEFAULT hum_current_actor(),
  CONSTRAINT machine_event_once UNIQUE (feed_id, event_id),
  CONSTRAINT machine_event_feed FOREIGN KEY (feed_id, site_id) REFERENCES machine_feed (id, site_id),
  CONSTRAINT machine_event_mapping FOREIGN KEY (mapping_id, feed_id, site_id, signal_id, asset_id)
    REFERENCES machine_mapping (id, feed_id, site_id, signal_id, asset_id),
  CONSTRAINT machine_event_mapped CHECK (
    (mapping_id IS NULL) = (signal_id IS NULL) AND (mapping_id IS NULL) = (asset_id IS NULL)),
  CONSTRAINT machine_event_reason CHECK ((result = 'accepted') = (reason IS NULL)),
  CONSTRAINT machine_event_accepted CHECK (
    result <> 'accepted' OR (observed_at IS NOT NULL AND mapping_id IS NOT NULL))
);
CREATE INDEX machine_event_feed_idx ON machine_event (feed_id, received_at DESC, id DESC);
CREATE INDEX machine_event_good_idx ON machine_event (signal_id, asset_id, observed_at DESC, id DESC)
  WHERE result = 'accepted';
CREATE INDEX machine_event_asset_idx ON machine_event (asset_id, signal_id) WHERE result = 'accepted';

-- How often a saved event came again: the same, or with other values under its ID.
CREATE TABLE machine_event_repeat (
  machine_event_id uuid PRIMARY KEY REFERENCES machine_event (id),
  repeats integer NOT NULL DEFAULT 0 CHECK (repeats >= 0),
  conflicts integer NOT NULL DEFAULT 0 CHECK (conflicts >= 0),
  last_at timestamptz NOT NULL
);

-- A test (#1735), apart from everything above: it points at no asset, signal or
-- saved event, keeps a copy of the mapping it was read with, and is deleted
-- after 7 days. No export holds it.
CREATE TABLE machine_test (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  site_id uuid NOT NULL REFERENCES site (id),
  feed_id uuid NOT NULL,
  sent jsonb NOT NULL,
  received_at timestamptz NOT NULL,
  result text NOT NULL CHECK (result IN ('accepted', 'held', 'rejected')),
  reason text,
  mapping jsonb,
  CONSTRAINT machine_test_feed FOREIGN KEY (feed_id, site_id) REFERENCES machine_feed (id, site_id)
);
CREATE INDEX machine_test_feed_idx ON machine_test (feed_id, received_at DESC, id DESC);

-- A feed stays at its site and with its integration, and a removed one stays removed.
CREATE FUNCTION hum_machine_feed_rules() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF OLD.deleted_at IS NOT NULL THEN
      RAISE EXCEPTION 'machine_feed_removed';
    END IF;
    IF (NEW.site_id, NEW.sender_id) IS DISTINCT FROM (OLD.site_id, OLD.sender_id) THEN
      RAISE EXCEPTION 'machine_feed_fixed';
    END IF;
  ELSIF NEW.state <> 'testing' THEN
    RAISE EXCEPTION 'machine_feed_starts_testing';
  ELSIF NOT EXISTS (
    SELECT 1 FROM agent a JOIN site s ON s.organisation_id = a.organisation_id
    WHERE a.id = NEW.sender_id AND s.id = NEW.site_id AND a.kind = 'integration') THEN
    RAISE EXCEPTION 'machine_feed_sender_invalid';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER hum_a_machine_feed_rules BEFORE INSERT OR UPDATE ON machine_feed
  FOR EACH ROW EXECUTE FUNCTION hum_machine_feed_rules();

-- What a signal means changes only as a new mapping, which isn't approved yet.
CREATE FUNCTION hum_machine_signal_rules() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.deleted_at IS NOT NULL THEN
    RAISE EXCEPTION 'machine_signal_removed';
  END IF;
  IF (NEW.site_id, NEW.feed_id, NEW.name) IS DISTINCT FROM (OLD.site_id, OLD.feed_id, OLD.name) THEN
    RAISE EXCEPTION 'machine_signal_fixed';
  END IF;
  IF (NEW.asset_id, NEW.meaning, NEW.measures, NEW.unit, NEW.words)
       IS DISTINCT FROM (OLD.asset_id, OLD.meaning, OLD.measures, OLD.unit, OLD.words)
     AND (NEW.mapping <> OLD.mapping + 1 OR NEW.approved IS NOT DISTINCT FROM NEW.mapping) THEN
    RAISE EXCEPTION 'machine_signal_needs_mapping';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER hum_a_machine_signal_rules BEFORE UPDATE ON machine_signal
  FOR EACH ROW EXECUTE FUNCTION hum_machine_signal_rules();

DO $$
DECLARE tbl text;
BEGIN
  FOREACH tbl IN ARRAY ARRAY['machine_mapping', 'machine_event'] LOOP
    EXECUTE format('CREATE TRIGGER hum_add_only_no_change BEFORE UPDATE OR DELETE ON %I
      FOR EACH ROW EXECUTE FUNCTION hum_add_only_no_change()', tbl);
    EXECUTE format('CREATE TRIGGER hum_add_only_no_truncate BEFORE TRUNCATE ON %I
      FOR EACH STATEMENT EXECUTE FUNCTION hum_add_only_no_change()', tbl);
    EXECUTE format('CREATE TRIGGER hum_add_only_stamp BEFORE INSERT ON %I
      FOR EACH ROW EXECUTE FUNCTION hum_add_only_stamp()', tbl);
  END LOOP;
END;
$$;

SELECT hum_attach_record_table('machine_feed');
SELECT hum_attach_record_table('machine_signal');

-- As every other link to an asset (0169): none may name one an import undo took.
CREATE TRIGGER hum_undone_link BEFORE INSERT OR UPDATE OF asset_id ON machine_signal
  FOR EACH ROW EXECUTE FUNCTION hum_undone_link(
    'asset_id', 'asset', 'machine_signal_asset_missing');
CREATE TRIGGER hum_undone_link BEFORE INSERT ON machine_mapping
  FOR EACH ROW EXECUTE FUNCTION hum_undone_link(
    'asset_id', 'asset', 'machine_signal_asset_missing');

-- The app may not delete, so this does: tests past their 7 days, and all but
-- the latest 500 of one feed, so a gateway left on the test address can't fill
-- the disk.
CREATE FUNCTION hum_prune_machine_tests(feed uuid DEFAULT NULL)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$
  DELETE FROM machine_test WHERE received_at <= now() - interval '7 days';
  DELETE FROM machine_test WHERE feed_id = feed AND id IN (
    SELECT id FROM machine_test WHERE feed_id = feed
    ORDER BY received_at DESC, id DESC OFFSET 500);
$$;
