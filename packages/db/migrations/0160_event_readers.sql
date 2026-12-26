-- What an event carries, and more than one reader of the event list (#1454,
-- Event rules 1, 3 and 6).

-- `changes` lists the records the event's change touched, each with the values
-- before and after of the details that changed. `payload` stays what the
-- notifications sender needs. Both are null on events from before this file,
-- which is not the same as an event that changed nothing ('[]').
-- `made_at` is the time on the device; `created_at` is when the event reached
-- Hum. hum_prune_notifications() keeps both for the event's 90 days.
ALTER TABLE hum_event
  ADD COLUMN made_at timestamptz,
  ADD COLUMN changes jsonb CHECK (jsonb_typeof(changes) = 'array');

-- Every reader of the list but the notifications sender, which keeps its own
-- progress in hum_event.dispatched_at.
CREATE TABLE hum_event_reader (
  name text PRIMARY KEY CHECK (name ~ '^[a-z][a-z0-9_]*$'),
  created_at timestamptz NOT NULL DEFAULT now()
);

-- One row per event per reader, written with the event. Commit order can
-- differ from the order of times and ids, so a reader keeps a mark per event
-- and never a "read up to here" position, which would skip a late commit.
CREATE TABLE hum_event_read (
  event_id uuid NOT NULL REFERENCES hum_event(id) ON DELETE CASCADE,
  reader text NOT NULL REFERENCES hum_event_reader(name) ON DELETE CASCADE,
  ready_at timestamptz NOT NULL DEFAULT now(),
  read_at timestamptz,
  PRIMARY KEY (event_id, reader)
);
CREATE INDEX hum_event_read_waiting ON hum_event_read (reader, ready_at, event_id)
  WHERE read_at IS NULL;

CREATE FUNCTION hum_event_to_readers() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO hum_event_read (event_id, reader)
  SELECT NEW.id, r.name FROM hum_event_reader r;
  RETURN NULL;
END;
$$;
-- `work_due_sweep` is the sweep's own mark, not an event (0072).
CREATE TRIGGER hum_event_to_readers AFTER INSERT ON hum_event
  FOR EACH ROW WHEN (NEW.kind <> 'work_due_sweep')
  EXECUTE FUNCTION hum_event_to_readers();

-- Adds a reader, which gets every event that commits after it is added. The
-- lock waits for transactions that already wrote an event without seeing the
-- new reader, so none commits later and is missed.
CREATE FUNCTION hum_add_event_reader(reader text) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  LOCK TABLE hum_event IN SHARE ROW EXCLUSIVE MODE;
  INSERT INTO hum_event_reader (name) VALUES (reader) ON CONFLICT DO NOTHING;
END;
$$;
