-- Why a machine stopped, and whether it failed, as separate answers (#1736).

-- The reasons a site gives for its stops: none until an Admin adds one. The
-- same list shape as the site's components (0245). `unknown` is Hum's own
-- choice beside the list, so no reason takes that key.
CREATE TABLE site_stop_reasons (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  site_id uuid NOT NULL REFERENCES site (id),
  -- In the order people see them.
  reasons jsonb NOT NULL CHECK (
    hum_closeout_components_ok(reasons) AND NOT reasons @> '[{"key": "unknown"}]'),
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
CREATE UNIQUE INDEX site_stop_reasons_once ON site_stop_reasons (site_id)
  WHERE deleted_at IS NULL;
CREATE INDEX site_stop_reasons_site_sync_idx ON site_stop_reasons (site_id, sync_seq);

-- Nothing on a list is ever removed: a reason is renamed or retired.
CREATE FUNCTION hum_site_stop_reasons_rules() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.deleted_at IS NOT NULL
     OR (TG_OP = 'UPDATE' AND (NEW.site_id IS DISTINCT FROM OLD.site_id
       OR EXISTS (
         SELECT 1 FROM jsonb_array_elements(OLD.reasons) b
         WHERE NOT EXISTS (SELECT 1 FROM jsonb_array_elements(NEW.reasons) n
                           WHERE n ->> 'key' = b ->> 'key')))) THEN
    RAISE EXCEPTION 'stop_reason_kept';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER hum_a_site_stop_reasons_rules BEFORE INSERT OR UPDATE ON site_stop_reasons
  FOR EACH ROW EXECUTE FUNCTION hum_site_stop_reasons_rules();
SELECT hum_attach_record_table('site_stop_reasons');

-- Who gave each answer: `{"failed": {"by", "by_name", "at", "source", "corrected"}}`.
-- A person is the only source now. #1743 adds a confirmed machine mapping here.
CREATE FUNCTION hum_stop_answered_ok(answered jsonb) RETURNS boolean
LANGUAGE sql IMMUTABLE SET search_path = public, pg_temp AS $$
  SELECT jsonb_typeof(answered) = 'object' AND NOT EXISTS (
    SELECT 1 FROM jsonb_each(answered) a(answer, stamp)
    WHERE answer NOT IN ('planned', 'stop_reason', 'failed', 'component')
       OR jsonb_typeof(stamp) <> 'object'
       OR (SELECT array_agg(k ORDER BY k) FROM jsonb_object_keys(stamp) k)
          IS DISTINCT FROM ARRAY['at', 'by', 'by_name', 'corrected', 'source']
       OR jsonb_typeof(stamp -> 'at') <> 'string'
       OR jsonb_typeof(stamp -> 'by') <> 'string'
       OR jsonb_typeof(stamp -> 'by_name') NOT IN ('string', 'null')
       OR jsonb_typeof(stamp -> 'corrected') <> 'boolean'
       OR stamp ->> 'source' IS DISTINCT FROM 'person')
$$;

-- On the stop, and on a second person's account of it. Earlier rows read as
-- no reason, no component and a failure nobody answered: nothing is guessed.
ALTER TABLE asset_downtime
  -- {key, text}: the reason's name as it was given. Null is none recorded.
  ADD COLUMN stop_reason jsonb CHECK (hum_closeout_pick_ok(stop_reason)),
  -- Whether this machine failed. Only an answer sets it, never another field.
  ADD COLUMN failed text NOT NULL DEFAULT 'unknown'
    CHECK (failed IN ('yes', 'no', 'unknown')),
  ADD COLUMN component jsonb CHECK (hum_closeout_component_ok(component)),
  ADD COLUMN answered jsonb NOT NULL DEFAULT '{}' CHECK (hum_stop_answered_ok(answered));
ALTER TABLE stop_observation
  ADD COLUMN stop_reason jsonb CHECK (hum_closeout_pick_ok(stop_reason)),
  ADD COLUMN failed text NOT NULL DEFAULT 'unknown'
    CHECK (failed IN ('yes', 'no', 'unknown')),
  ADD COLUMN component jsonb CHECK (hum_closeout_component_ok(component)),
  ADD COLUMN answered jsonb NOT NULL DEFAULT '{}' CHECK (hum_stop_answered_ok(answered));

-- Every writer: an answer that is given or changed names the transaction's
-- actor, and one that isn't keeps the stamp it had. A writer may say when it
-- was given, never later than now, and that a Supervisor corrected it. It can
-- also stamp an answer whose value stays the same, as an explicit Unknown does.
CREATE FUNCTION hum_stop_answers() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  answer text;
  was jsonb := CASE WHEN TG_OP = 'UPDATE' THEN to_jsonb(OLD)
    ELSE '{"planned": "unknown", "failed": "unknown"}' END;
  now_row jsonb := to_jsonb(NEW);
  kept jsonb := coalesce(was -> 'answered', '{}');
  given jsonb;
BEGIN
  FOREACH answer IN ARRAY ARRAY['planned', 'stop_reason', 'failed', 'component'] LOOP
    given := NEW.answered -> answer;
    IF given IS NOT DISTINCT FROM (kept -> answer) THEN
      given := NULL;
    END IF;
    IF given IS NOT NULL OR coalesce(now_row -> answer, 'null')
         IS DISTINCT FROM coalesce(was -> answer, 'null') THEN
      kept := kept || jsonb_build_object(answer, jsonb_build_object(
        'by', hum_current_actor(),
        'by_name', hum_actor_name(hum_current_actor()),
        'at', to_char(least((given ->> 'at')::timestamptz, clock_timestamp())
          AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
        'source', coalesce(given ->> 'source', 'person'),
        'corrected', coalesce((given ->> 'corrected')::boolean, false)));
    END IF;
  END LOOP;
  NEW.answered := kept;
  RETURN NEW;
END;
$$;
CREATE TRIGGER hum_b_stop_answers BEFORE INSERT OR UPDATE ON asset_downtime
  FOR EACH ROW EXECUTE FUNCTION hum_stop_answers();
CREATE TRIGGER hum_b_stop_answers BEFORE INSERT ON stop_observation
  FOR EACH ROW EXECUTE FUNCTION hum_stop_answers();

-- A component asset is at the stop's own site. Whether it sits inside the
-- machine is judged when it is recorded, so a later move keeps history (0245).
CREATE FUNCTION hum_stop_component_asset() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM asset a
    WHERE a.id = (NEW.component ->> 'asset_id')::uuid
      AND a.site_id = NEW.site_id) THEN
    RAISE EXCEPTION 'downtime_component_invalid';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER hum_b_stop_component BEFORE INSERT OR UPDATE OF component ON asset_downtime
  FOR EACH ROW
  WHEN (NEW.component ->> 'kind' = 'asset' AND hum_closeout_component_ok(NEW.component))
  EXECUTE FUNCTION hum_stop_component_asset();
CREATE TRIGGER hum_b_stop_component BEFORE INSERT ON stop_observation
  FOR EACH ROW
  WHEN (NEW.component ->> 'kind' = 'asset' AND hum_closeout_component_ok(NEW.component))
  EXECUTE FUNCTION hum_stop_component_asset();
-- An undone import never takes a component a stop names (0171).
CREATE TRIGGER hum_undone_component BEFORE INSERT OR UPDATE OF component ON asset_downtime
  FOR EACH ROW
  WHEN (NEW.component ->> 'kind' = 'asset' AND hum_closeout_component_ok(NEW.component))
  EXECUTE FUNCTION hum_undone_link('component.asset_id', 'asset', 'downtime_component_invalid');
CREATE TRIGGER hum_undone_component BEFORE INSERT ON stop_observation
  FOR EACH ROW
  WHEN (NEW.component ->> 'kind' = 'asset' AND hum_closeout_component_ok(NEW.component))
  EXECUTE FUNCTION hum_undone_link('component.asset_id', 'asset', 'downtime_component_invalid');
