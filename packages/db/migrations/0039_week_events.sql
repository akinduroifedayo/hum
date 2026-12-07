-- Lock and unlock events (#175; WO rule 17). `planner_week` keeps only the
-- latest lock and unlock, so a relock overwrites the unlock before it. Each
-- lock and unlock is kept here as well, written by a trigger on
-- `planner_week` whatever the writer, so Schedule changes can show them all.

CREATE TABLE planner_week_event (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  site_id uuid NOT NULL REFERENCES site (id),
  week_start date NOT NULL CHECK (extract(isodow FROM week_start) = 1),
  kind text NOT NULL CHECK (kind IN ('locked', 'unlocked')),
  -- The baseline the lock made, or the one an unlock keeps.
  baseline_id uuid NOT NULL REFERENCES planner_week_baseline (id),
  reason text,
  actor_name text NOT NULL,
  CONSTRAINT planner_week_event_reason CHECK ((kind = 'unlocked') = (reason IS NOT NULL)),
  sync_seq bigint NOT NULL DEFAULT nextval('hum_sync_seq'),
  sync_txid xid8 NOT NULL DEFAULT pg_current_xact_id(),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  created_by text NOT NULL DEFAULT hum_current_actor()
);
CREATE INDEX planner_week_event_site_sync_idx ON planner_week_event (site_id, sync_seq);
CREATE INDEX planner_week_event_week_idx ON planner_week_event (site_id, week_start, created_at);
CREATE TRIGGER hum_add_only_no_change
  BEFORE UPDATE OR DELETE ON planner_week_event
  FOR EACH ROW EXECUTE FUNCTION hum_add_only_no_change();
CREATE TRIGGER hum_add_only_no_truncate
  BEFORE TRUNCATE ON planner_week_event
  FOR EACH STATEMENT EXECUTE FUNCTION hum_add_only_no_change();
CREATE TRIGGER hum_add_only_stamp BEFORE INSERT ON planner_week_event
  FOR EACH ROW EXECUTE FUNCTION hum_add_only_stamp();

-- `hum_planner_week_rules` lets a week row change only by flipping `locked`
-- and stamps who and when, so every insert or update is one event at the
-- week's own stamp.
CREATE FUNCTION hum_planner_week_event() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO planner_week_event (site_id, week_start, kind, baseline_id,
    reason, actor_name, created_at)
  VALUES (NEW.site_id, NEW.week_start,
    CASE WHEN NEW.locked THEN 'locked' ELSE 'unlocked' END,
    NEW.baseline_id, NEW.unlock_reason,
    CASE WHEN NEW.locked THEN NEW.locked_by_name ELSE NEW.unlocked_by_name END,
    CASE WHEN NEW.locked THEN NEW.locked_at ELSE NEW.unlocked_at END);
  RETURN NULL;
END;
$$;

CREATE TRIGGER hum_planner_week_event AFTER INSERT OR UPDATE ON planner_week
  FOR EACH ROW EXECUTE FUNCTION hum_planner_week_event();

-- Weeks locked before this: one lock per baseline, by whoever made it, and
-- the unlock of a week unlocked now. Earlier unlocks were overwritten.
SELECT set_config('hum.actor', 'system:migration', true);
INSERT INTO planner_week_event (site_id, week_start, kind, baseline_id,
  actor_name, created_at)
SELECT b.site_id, b.week_start, 'locked', b.id, b.locked_by_name, b.created_at
FROM planner_week_baseline b;
INSERT INTO planner_week_event (site_id, week_start, kind, baseline_id,
  reason, actor_name, created_at)
SELECT w.site_id, w.week_start, 'unlocked', w.baseline_id, w.unlock_reason,
  w.unlocked_by_name, w.unlocked_at
FROM planner_week w
WHERE NOT w.locked;
