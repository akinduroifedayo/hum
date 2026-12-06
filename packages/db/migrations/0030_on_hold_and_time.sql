-- On hold with reasons, and each person's time (#158; WO rules 8, 9 and 24).
--
-- Hold reasons are a site setting, like the priority table (#156): Sites
-- rule 10 keeps per-site what isn't shared, and the policy a company can
-- push to every site (Free and paid rule 6) is a lock on each site's list.
-- A site with no row uses WO rule 9's five. An entry is never removed:
-- retiring hides it from new holds, and a hold keeps the name it was given.
--
-- A hold is a record: the reason as given, a note, the status it left, who
-- put it on hold and when, and who ended it, when and how (resumed, undone
-- within its Undo time, or cancelled with the work order). On hold is not a
-- step: the work order goes back only to the status it left (WO rule 24).
--
-- Time is only ever added (Implementation Decisions): a timer start, a
-- timer stop, or a stretch added by hand, each for one person, never
-- changed. A hold stops every running timer with a stop row naming it; an
-- undone hold's stops no longer count, so those timers run on with no gap.

CREATE FUNCTION hum_hold_reasons_ok(list jsonb) RETURNS boolean
LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE
  item jsonb;
  name text;
BEGIN
  IF jsonb_typeof(list) IS DISTINCT FROM 'array'
     OR jsonb_array_length(list) NOT BETWEEN 1 AND 100 THEN
    RETURN false;
  END IF;
  FOR item IN SELECT * FROM jsonb_array_elements(list) LOOP
    IF jsonb_typeof(item) IS DISTINCT FROM 'object'
       OR (SELECT array_agg(k ORDER BY k) FROM jsonb_object_keys(item) k)
          IS DISTINCT FROM ARRAY['key', 'name', 'retired_at', 'retired_by']
       OR jsonb_typeof(item -> 'key') IS DISTINCT FROM 'string'
       OR (item ->> 'key') !~ '^[a-z0-9][a-z0-9_-]{0,39}$'
       OR jsonb_typeof(item -> 'name') IS DISTINCT FROM 'string'
       OR jsonb_typeof(item -> 'retired_at') NOT IN ('string', 'null')
       OR jsonb_typeof(item -> 'retired_by') NOT IN ('string', 'null')
       OR (jsonb_typeof(item -> 'retired_at') = 'null')
          <> (jsonb_typeof(item -> 'retired_by') = 'null') THEN
      RETURN false;
    END IF;
    name := item ->> 'name';
    IF name <> btrim(name,
         U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF')
       OR length(name) NOT BETWEEN 1 AND 120 THEN
      RETURN false;
    END IF;
  END LOOP;
  RETURN (SELECT count(DISTINCT v ->> 'key') FROM jsonb_array_elements(list) v)
           = jsonb_array_length(list)
    AND (SELECT count(DISTINCT lower(v ->> 'name')) FROM jsonb_array_elements(list) v
         WHERE jsonb_typeof(v -> 'retired_at') = 'null')
        = (SELECT count(*) FROM jsonb_array_elements(list) v
           WHERE jsonb_typeof(v -> 'retired_at') = 'null')
    AND EXISTS (SELECT 1 FROM jsonb_array_elements(list) v
                WHERE jsonb_typeof(v -> 'retired_at') = 'null');
END;
$$;

-- WO rule 9's list, the one a site with no row uses.
CREATE FUNCTION hum_default_hold_reasons() RETURNS jsonb
LANGUAGE sql IMMUTABLE AS $$
  SELECT '[
    {"key": "parts", "name": "Waiting for parts", "retired_at": null, "retired_by": null},
    {"key": "machine_access", "name": "Machine access", "retired_at": null, "retired_by": null},
    {"key": "vendor", "name": "Vendor", "retired_at": null, "retired_by": null},
    {"key": "approval", "name": "Approval", "retired_at": null, "retired_by": null},
    {"key": "information", "name": "Information", "retired_at": null, "retired_by": null}
  ]'::jsonb
$$;

CREATE TABLE site_hold_reasons (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  site_id uuid NOT NULL REFERENCES site (id),
  -- In the order people see them.
  reasons jsonb NOT NULL CHECK (hum_hold_reasons_ok(reasons)),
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
CREATE UNIQUE INDEX site_hold_reasons_once ON site_hold_reasons (site_id)
  WHERE deleted_at IS NULL;
CREATE INDEX site_hold_reasons_site_sync_idx ON site_hold_reasons (site_id, sync_seq);

-- Nothing on a list is ever removed: every key it had (the defaults, for
-- the first row) stays, retired or not.
CREATE FUNCTION hum_site_hold_reasons_rules() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  before jsonb := CASE WHEN TG_OP = 'INSERT' THEN hum_default_hold_reasons()
                       ELSE OLD.reasons END;
BEGIN
  IF TG_OP = 'UPDATE' AND (NEW.site_id IS DISTINCT FROM OLD.site_id
                           OR NEW.deleted_at IS NOT NULL) THEN
    RAISE EXCEPTION 'hold_reason_kept';
  END IF;
  IF EXISTS (
    SELECT 1 FROM jsonb_array_elements(before) b
    WHERE NOT EXISTS (SELECT 1 FROM jsonb_array_elements(NEW.reasons) n
                      WHERE n ->> 'key' = b ->> 'key')) THEN
    RAISE EXCEPTION 'hold_reason_kept';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER hum_a_site_hold_reasons_rules BEFORE INSERT OR UPDATE ON site_hold_reasons
  FOR EACH ROW EXECUTE FUNCTION hum_site_hold_reasons_rules();
SELECT hum_attach_record_table('site_hold_reasons');

-- A site's list now: its row, or WO rule 9's.
CREATE FUNCTION hum_hold_reasons_at(site uuid) RETURNS jsonb
LANGUAGE sql STABLE AS $$
  SELECT coalesce(
    (SELECT r.reasons FROM site_hold_reasons r
     WHERE r.site_id = site AND r.deleted_at IS NULL),
    hum_default_hold_reasons())
$$;

CREATE TABLE work_order_hold (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  site_id uuid NOT NULL REFERENCES site (id),
  work_order_id uuid NOT NULL REFERENCES work_order (id),
  reason_key text NOT NULL,
  -- The reason's name when it was given; a later rename never changes it.
  reason text NOT NULL,
  note text CHECK (
    note = btrim(note,
      U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF')
    AND length(note) BETWEEN 1 AND 1000
  ),
  from_status text NOT NULL CHECK (from_status IN ('approved', 'planned',
    'scheduled', 'in_progress')),
  started_at timestamptz NOT NULL,
  held_by_name text NOT NULL,
  ended_at timestamptz,
  end_kind text CHECK (end_kind IN ('resumed', 'undone', 'cancelled')),
  ended_by text,
  ended_by_name text,
  CHECK ((ended_at IS NULL) = (end_kind IS NULL)
     AND (ended_at IS NULL) = (ended_by IS NULL)
     AND (ended_at IS NULL) = (ended_by_name IS NULL)),
  CHECK (ended_at IS NULL OR ended_at >= started_at),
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
CREATE INDEX work_order_hold_site_sync_idx ON work_order_hold (site_id, sync_seq);
CREATE INDEX work_order_hold_work_order_idx ON work_order_hold (work_order_id, started_at);
-- One open hold per work order.
CREATE UNIQUE INDEX work_order_hold_open ON work_order_hold (work_order_id)
  WHERE ended_at IS NULL;

CREATE FUNCTION hum_work_order_hold_rules() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  actor text := hum_current_actor();
  w work_order%ROWTYPE;
  given jsonb;
BEGIN
  IF TG_OP = 'INSERT' THEN
    SELECT * INTO w FROM work_order WHERE id = NEW.work_order_id FOR NO KEY UPDATE;
    IF NOT FOUND OR w.site_id <> NEW.site_id THEN
      RAISE EXCEPTION 'work_order_hold_invalid';
    END IF;
    IF w.status IN ('closed', 'cancelled') THEN
      RAISE EXCEPTION 'work_order_locked';
    END IF;
    IF w.status <> NEW.from_status THEN
      RAISE EXCEPTION 'work_order_status_changed';
    END IF;
    SELECT v INTO given FROM jsonb_array_elements(hum_hold_reasons_at(NEW.site_id)) v
    WHERE v ->> 'key' = NEW.reason_key AND jsonb_typeof(v -> 'retired_at') = 'null';
    IF given IS NULL THEN
      RAISE EXCEPTION 'work_order_hold_reason_invalid';
    END IF;
    NEW.reason := given ->> 'name';
    -- Never later than now, never before the status it leaves began.
    NEW.started_at := greatest(least(coalesce(NEW.started_at, clock_timestamp()),
                                     clock_timestamp()), w.status_since);
    NEW.held_by_name := hum_actor_name(actor);
    NEW.ended_at := NULL;
    NEW.end_kind := NULL;
    NEW.ended_by := NULL;
    NEW.ended_by_name := NULL;
    RETURN NEW;
  END IF;
  IF (NEW.site_id, NEW.work_order_id, NEW.reason_key, NEW.reason, NEW.note,
      NEW.from_status, NEW.started_at, NEW.held_by_name, NEW.deleted_at)
     IS DISTINCT FROM
     (OLD.site_id, OLD.work_order_id, OLD.reason_key, OLD.reason, OLD.note,
      OLD.from_status, OLD.started_at, OLD.held_by_name, OLD.deleted_at) THEN
    RAISE EXCEPTION 'work_order_hold_kept';
  END IF;
  IF OLD.ended_at IS NOT NULL THEN
    IF (NEW.ended_at, NEW.end_kind, NEW.ended_by, NEW.ended_by_name)
       IS DISTINCT FROM (OLD.ended_at, OLD.end_kind, OLD.ended_by, OLD.ended_by_name) THEN
      RAISE EXCEPTION 'work_order_hold_kept';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW.end_kind IS NOT NULL THEN
    -- Only the person who put it on hold undoes it (#158, the #77 Undo rule).
    IF NEW.end_kind = 'undone' AND actor <> OLD.created_by THEN
      RAISE EXCEPTION 'work_order_hold_not_yours';
    END IF;
    NEW.ended_at := greatest(least(coalesce(NEW.ended_at, clock_timestamp()),
                                   clock_timestamp()), OLD.started_at);
    NEW.ended_by := actor;
    NEW.ended_by_name := hum_actor_name(actor);
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER hum_a_work_order_hold_rules BEFORE INSERT OR UPDATE ON work_order_hold
  FOR EACH ROW EXECUTE FUNCTION hum_work_order_hold_rules();
SELECT hum_attach_record_table('work_order_hold');

CREATE TABLE work_order_time (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  site_id uuid NOT NULL REFERENCES site (id),
  work_order_id uuid NOT NULL REFERENCES work_order (id),
  -- Whose time it is. A hold's stop is written by whoever put it on hold.
  person_id uuid NOT NULL REFERENCES person (id),
  kind text NOT NULL CHECK (kind IN ('start', 'stop', 'manual')),
  started_at timestamptz,
  ended_at timestamptz,
  CHECK (CASE kind
    WHEN 'start' THEN started_at IS NOT NULL AND ended_at IS NULL
    WHEN 'stop' THEN started_at IS NULL AND ended_at IS NOT NULL
    ELSE started_at IS NOT NULL AND ended_at IS NOT NULL
      AND ended_at > started_at AND ended_at - started_at <= interval '24 hours' END),
  -- A stop a hold made, or a start a resume made.
  hold_id uuid REFERENCES work_order_hold (id),
  CHECK (hold_id IS NULL OR kind <> 'manual'),
  -- Why a stop stopped the timer (#161): the person, switching to another
  -- work order, a hold (its stops name the hold), or Complete.
  stop_reason text CHECK (stop_reason IN ('stopped_by_me', 'switched', 'hold', 'completed')),
  CHECK ((kind = 'stop') = (stop_reason IS NOT NULL)),
  CHECK (kind <> 'stop' OR (stop_reason = 'hold') = (hold_id IS NOT NULL)),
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
CREATE INDEX work_order_time_site_sync_idx ON work_order_time (site_id, sync_seq);
CREATE INDEX work_order_time_work_order_idx ON work_order_time (work_order_id, person_id);

-- Time is only ever added: never changed, never trimmed, never removed.
-- Whether a timer is running is judged by the one authority that writes
-- time (`applyTimeEntry`, under the work order's row lock).
CREATE FUNCTION hum_work_order_time_rules() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  actor text := hum_current_actor();
  w work_order%ROWTYPE;
  h work_order_hold%ROWTYPE;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    RAISE EXCEPTION 'work_order_time_kept';
  END IF;
  SELECT * INTO w FROM work_order WHERE id = NEW.work_order_id;
  IF NOT FOUND OR w.site_id <> NEW.site_id THEN
    RAISE EXCEPTION 'work_order_time_invalid';
  END IF;
  IF NEW.hold_id IS NOT NULL THEN
    SELECT * INTO h FROM work_order_hold WHERE id = NEW.hold_id;
    IF NOT FOUND OR h.work_order_id <> NEW.work_order_id THEN
      RAISE EXCEPTION 'work_order_time_invalid';
    END IF;
  END IF;
  -- Locked work takes only accepted late time and the historical hold
  -- stop derived from an accepted start in this transaction (WO rule 18).
  IF w.status IN ('closed', 'cancelled') AND NOT EXISTS (
    SELECT 1 FROM sync_conflict c
    WHERE c.route = 'review_queue' AND c.table_name = 'work_order_time'
      AND c.client_person_id = NEW.person_id::text
      AND (c.record_id = NEW.id OR (
        NEW.kind = 'stop' AND h.end_kind IS DISTINCT FROM 'undone'
        AND NEW.ended_at = h.started_at AND EXISTS (
          SELECT 1 FROM work_order_time t
          WHERE t.id = c.record_id AND t.kind = 'start'
            AND t.work_order_id = NEW.work_order_id AND t.person_id = NEW.person_id
            AND t.sync_txid = pg_current_xact_id() AND t.started_at < h.started_at
        )
      ))
  ) THEN
    RAISE EXCEPTION 'work_order_locked';
  END IF;
  IF coalesce(NEW.ended_at, NEW.started_at) > clock_timestamp() + interval '5 minutes' THEN
    RAISE EXCEPTION 'work_order_time_invalid';
  END IF;
  -- Each person logs their own time (WO rule 8); a hold stops anyone's.
  IF NEW.person_id::text <> actor
     AND NOT (NEW.kind = 'stop' AND NEW.hold_id IS NOT NULL AND h.created_by = actor) THEN
    RAISE EXCEPTION 'work_order_time_not_own';
  END IF;
  IF NEW.person_id::text = actor AND NOT hum_site_worker(NEW.site_id, actor) THEN
    RAISE EXCEPTION 'work_order_not_assigned';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER hum_a_work_order_time_rules BEFORE INSERT OR UPDATE ON work_order_time
  FOR EACH ROW EXECUTE FUNCTION hum_work_order_time_rules();
SELECT hum_attach_record_table('work_order_time');

-- On hold from any open status before Complete, and back only to it.
CREATE OR REPLACE FUNCTION hum_work_order_move_allowed(from_status text, to_status text) RETURNS boolean
LANGUAGE sql IMMUTABLE AS $$
  SELECT (from_status, to_status) IN (
    ('approved', 'planned'), ('planned', 'scheduled'), ('scheduled', 'in_progress'),
    ('in_progress', 'complete'), ('complete', 'closed'),
    ('planned', 'approved'), ('scheduled', 'planned'), ('in_progress', 'scheduled'),
    ('complete', 'in_progress'),
    ('closed', 'in_progress'))
    OR (to_status = 'cancelled' AND from_status IN ('requested', 'approved',
        'planned', 'scheduled', 'in_progress', 'on_hold'))
    OR (to_status = 'on_hold' AND from_status IN ('approved', 'planned',
        'scheduled', 'in_progress'))
    OR (from_status = 'on_hold' AND to_status IN ('approved', 'planned',
        'scheduled', 'in_progress'))
$$;

-- WO rule 24: on hold is not a step. A work order goes on hold only with an
-- open hold that left its status, and comes off it only once that hold has
-- ended, to the status it left (or Cancelled).
CREATE FUNCTION hum_work_order_hold_gate() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  h work_order_hold%ROWTYPE;
BEGIN
  IF NEW.status IS NOT DISTINCT FROM OLD.status THEN
    RETURN NEW;
  END IF;
  IF NEW.status = 'on_hold' THEN
    IF NOT EXISTS (SELECT 1 FROM work_order_hold
                   WHERE work_order_id = NEW.id AND ended_at IS NULL
                     AND from_status = OLD.status) THEN
      RAISE EXCEPTION 'work_order_hold_invalid';
    END IF;
  ELSIF OLD.status = 'on_hold' THEN
    SELECT * INTO h FROM work_order_hold WHERE work_order_id = NEW.id
    ORDER BY created_at DESC, started_at DESC LIMIT 1;
    IF NOT FOUND OR h.ended_at IS NULL
       OR (NEW.status <> 'cancelled' AND NEW.status <> h.from_status)
       OR (NEW.status = 'cancelled') <> (h.end_kind = 'cancelled') THEN
      RAISE EXCEPTION 'work_order_hold_invalid';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER hum_b_work_order_hold_gate BEFORE UPDATE OF status ON work_order
  FOR EACH ROW EXECUTE FUNCTION hum_work_order_hold_gate();

-- Holds in the status history: `held` (the reason as given), `resumed` and
-- `hold_undone`. Cancelling while on hold stays `cancelled`.
ALTER TABLE work_order_event
  DROP CONSTRAINT work_order_event_kind_check,
  ADD CONSTRAINT work_order_event_kind_check CHECK (kind IN ('created', 'moved',
    'moved_back', 'cancelled', 'closed', 'reopened', 'priority_changed',
    'held', 'resumed', 'hold_undone')),
  DROP CONSTRAINT work_order_event_reason_needed,
  ADD CONSTRAINT work_order_event_reason_needed CHECK ((reason IS NOT NULL) =
    (kind IN ('moved_back', 'cancelled', 'reopened', 'priority_changed', 'held')));

CREATE OR REPLACE FUNCTION hum_work_order_event() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  actor text := hum_current_actor();
  role text := nullif(current_setting('hum.actor_role', true), '');
  made text := nullif(current_setting('hum.made_at', true), '');
  given text := nullif(current_setting('hum.reason', true), '');
  company boolean := CASE WHEN role IS NULL THEN NULL
                          ELSE current_setting('hum.actor_company_role', true) = 'true' END;
  offline boolean := coalesce(nullif(current_setting('hum.made_offline', true), '')::boolean, false);
  h work_order_hold%ROWTYPE;
  move text;
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.priority IS DISTINCT FROM OLD.priority THEN
    IF given IS NULL THEN
      RAISE EXCEPTION 'work_order_reason_required';
    END IF;
    INSERT INTO work_order_event (site_id, work_order_id, kind, from_priority,
      to_priority, reason, role, company_role, actor_name, made_at, made_offline)
    VALUES (NEW.site_id, NEW.id, 'priority_changed', OLD.priority, NEW.priority,
      given, role, company, hum_actor_name(actor), made::timestamptz, offline);
  END IF;
  IF TG_OP = 'UPDATE' AND NEW.status IS NOT DISTINCT FROM OLD.status THEN
    RETURN NULL;
  END IF;
  IF TG_OP = 'UPDATE' AND (NEW.status = 'on_hold' OR OLD.status = 'on_hold') THEN
    SELECT * INTO h FROM work_order_hold WHERE work_order_id = NEW.id
    ORDER BY created_at DESC, started_at DESC LIMIT 1;
  END IF;
  move := CASE
    WHEN TG_OP = 'INSERT' THEN 'created'
    WHEN NEW.status = 'cancelled' THEN 'cancelled'
    WHEN NEW.status = 'on_hold' THEN 'held'
    WHEN OLD.status = 'on_hold' AND h.end_kind = 'undone' THEN 'hold_undone'
    WHEN OLD.status = 'on_hold' THEN 'resumed'
    WHEN NEW.status = 'closed' THEN 'closed'
    WHEN OLD.status = 'closed' THEN 'reopened'
    WHEN (OLD.status, NEW.status) IN (('planned', 'approved'), ('scheduled', 'planned'),
         ('in_progress', 'scheduled'), ('complete', 'in_progress')) THEN 'moved_back'
    ELSE 'moved' END;
  IF move IN ('moved_back', 'cancelled', 'reopened') AND given IS NULL THEN
    RAISE EXCEPTION 'work_order_reason_required';
  END IF;
  INSERT INTO work_order_event (site_id, work_order_id, kind, from_status,
    to_status, to_priority, reason, role, company_role, actor_name, made_at, made_offline)
  VALUES (NEW.site_id, NEW.id, move,
    CASE WHEN TG_OP = 'UPDATE' THEN OLD.status END, NEW.status,
    CASE WHEN TG_OP = 'INSERT' THEN NEW.priority END,
    CASE WHEN move IN ('moved_back', 'cancelled', 'reopened') THEN given
         WHEN move = 'held' THEN h.reason END,
    role, company, hum_actor_name(actor), made::timestamptz, offline);
  RETURN NULL;
END;
$$;
