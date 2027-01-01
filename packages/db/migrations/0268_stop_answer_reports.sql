-- An answer about a stop belongs to the report it was given under (#1736).
--
-- A second person's report of a running stop is filed with that stop (0258),
-- and fills the answers it still has open (0262). The report can become a stop
-- of its own later, and then what it said goes with it. So each answer is kept
-- here under the report it was given under, and what a stop shows comes from
-- its own answers and those of the reports filed with it now.

CREATE TABLE stop_answer (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  site_id uuid NOT NULL REFERENCES site (id),
  asset_id uuid NOT NULL REFERENCES asset (id),
  -- A stop, or someone's report of it (`stop_observation`). A report that
  -- becomes a stop keeps its ID, so this never has to change.
  report_id uuid NOT NULL,
  -- Only the fields `answered` names were given.
  stop_reason jsonb CHECK (hum_closeout_pick_ok(stop_reason)),
  failed text NOT NULL DEFAULT 'unknown' CHECK (failed IN ('yes', 'no', 'unknown')),
  component jsonb CHECK (hum_closeout_component_ok(component)),
  answered jsonb NOT NULL CHECK (
    hum_stop_answered_ok(answered) AND answered <> '{}' AND NOT answered ? 'planned'),
  sync_seq bigint NOT NULL DEFAULT nextval('hum_sync_seq'),
  sync_txid xid8 NOT NULL DEFAULT pg_current_xact_id(),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  created_by text NOT NULL DEFAULT hum_current_actor()
);
CREATE INDEX stop_answer_report_idx ON stop_answer (report_id);

-- Whether this answers the question, or says only that nobody knows.
CREATE FUNCTION hum_stop_answer_known(answer text, value jsonb) RETURNS boolean
LANGUAGE sql IMMUTABLE SET search_path = public, pg_temp AS $$
  SELECT CASE answer WHEN 'failed' THEN value IN ('"yes"', '"no"')
    WHEN 'stop_reason' THEN coalesce(value ->> 'key' <> 'unknown', false)
    ELSE coalesce(jsonb_typeof(value) = 'object', false) END
$$;

-- Every answer a stop can show: its own, and those of the reports filed with
-- it that haven't become stops. For a report still filed with another stop,
-- its own alone. A new report's Unknown stays on that report, as in 0262.
-- Without `reports`, only what was said under this one ID.
CREATE FUNCTION hum_stop_said(stop uuid, reports boolean DEFAULT true)
RETURNS TABLE (answer text, value jsonb, stamp jsonb, seq bigint)
LANGUAGE sql STABLE SET search_path = public, pg_temp AS $$
  WITH report AS (
    SELECT o.id, to_jsonb(o) AS said, o.sync_seq FROM stop_observation o
    WHERE o.id = stop OR (reports AND o.downtime_id = stop
      AND NOT EXISTS (SELECT 1 FROM asset_downtime own WHERE own.id = o.id))
  ), given AS (
    SELECT r.id, r.said, r.sync_seq, true AS reported FROM report r
    UNION ALL
    SELECT a.report_id, to_jsonb(a), a.sync_seq, false FROM stop_answer a
    WHERE a.report_id = stop OR a.report_id IN (SELECT r.id FROM report r)
  )
  SELECT f.answer, coalesce(g.said -> f.answer, 'null'), g.said -> 'answered' -> f.answer, g.sync_seq
  FROM given g CROSS JOIN (VALUES ('stop_reason'), ('failed'), ('component')) f(answer)
  WHERE g.said -> 'answered' ? f.answer
    AND (NOT g.reported OR g.id = stop
         OR hum_stop_answer_known(f.answer, g.said -> f.answer))
$$;

-- What those answers come to: the first that says something, else the last
-- that said nobody knows. In the shape of a stop's own columns.
CREATE FUNCTION hum_stop_shown(stop uuid, reports boolean DEFAULT true) RETURNS jsonb
LANGUAGE sql STABLE SET search_path = public, pg_temp AS $$
  SELECT '{"stop_reason": null, "failed": "unknown", "component": null}'::jsonb
    || coalesce(jsonb_object_agg(s.answer, s.value), '{}')
    || jsonb_build_object('answered', coalesce(jsonb_object_agg(s.answer, s.stamp), '{}'))
  FROM (
    SELECT DISTINCT ON (said.answer) said.answer, said.value, said.stamp
    FROM hum_stop_said(stop, reports) said, hum_stop_answer_known(said.answer, said.value) known
    ORDER BY said.answer, known DESC, CASE WHEN known THEN said.seq ELSE -said.seq END
  ) s
$$;

-- Takes off a stop what only a report that has left it said, and puts back
-- what was there without it. A correction stays, and so does an answer whose
-- report isn't known.
CREATE FUNCTION hum_stop_report_left(stop uuid) RETURNS void
LANGUAGE sql SET search_path = public, pg_temp AS $$
  WITH gone AS (
    SELECT f.answer FROM asset_downtime d,
      LATERAL jsonb_each(d.answered) f(answer, stamp)
    WHERE d.id = stop AND f.stamp -> 'corrected' = 'false'
      AND NOT EXISTS (SELECT 1 FROM hum_stop_said(stop) s
                      WHERE s.answer = f.answer AND s.stamp = f.stamp)
      AND EXISTS (SELECT 1 FROM stop_observation o
                  JOIN asset_downtime own ON own.id = o.id
                  CROSS JOIN LATERAL hum_stop_said(o.id, false) s
                  WHERE o.downtime_id = stop AND s.answer = f.answer AND s.stamp = f.stamp)
  ), back AS (
    SELECT hum_stop_shown(stop) AS shown, array_agg(answer) AS answers,
      jsonb_object_agg(answer, coalesce(hum_stop_shown(stop) -> 'answered' -> answer, 'null')) AS stamps
    FROM gone HAVING count(*) > 0
  )
  UPDATE asset_downtime d SET
    stop_reason = CASE WHEN 'stop_reason' = ANY (answers)
      THEN nullif(shown -> 'stop_reason', 'null') ELSE d.stop_reason END,
    failed = CASE WHEN 'failed' = ANY (answers) THEN shown ->> 'failed' ELSE d.failed END,
    component = CASE WHEN 'component' = ANY (answers)
      THEN nullif(shown -> 'component', 'null') ELSE d.component END,
    answered = d.answered || stamps
  FROM back WHERE d.id = stop
$$;

-- As in 0262, with two more things a writer can do on a stop: put back an
-- answer with the stamp Hum kept for it, and take one off (a null stamp) that
-- nobody filed with the stop gave. Anything else is stamped as new.
CREATE OR REPLACE FUNCTION hum_stop_answers() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  field text;
  was jsonb := CASE WHEN TG_OP = 'UPDATE' THEN to_jsonb(OLD)
    ELSE '{"planned": "unknown", "failed": "unknown"}' END;
  now_row jsonb := to_jsonb(NEW);
  kept jsonb := coalesce(was -> 'answered', '{}');
  given jsonb;
BEGIN
  FOREACH field IN ARRAY ARRAY['planned', 'stop_reason', 'failed', 'component'] LOOP
    CONTINUE WHEN NOT now_row ? field;
    given := NEW.answered -> field;
    IF given IS NOT DISTINCT FROM (kept -> field) THEN
      given := NULL;
    END IF;
    IF TG_TABLE_NAME = 'asset_downtime' AND given IS NOT NULL THEN
      IF given = 'null' AND NOT hum_stop_answer_known(field, now_row -> field)
         AND NOT EXISTS (SELECT 1 FROM hum_stop_said(NEW.id) s WHERE s.answer = field) THEN
        kept := kept - field;
        CONTINUE;
      ELSIF EXISTS (SELECT 1 FROM hum_stop_said(NEW.id) s
                    WHERE s.answer = field AND s.stamp = given
                      AND s.value = now_row -> field) THEN
        kept := kept || jsonb_build_object(field, given);
        CONTINUE;
      END IF;
    -- A stop's first answers, copied from the stop itself.
    ELSIF TG_TABLE_NAME = 'stop_answer' AND EXISTS (
      SELECT 1 FROM asset_downtime d WHERE d.id = (now_row ->> 'report_id')::uuid
        AND d.answered -> field = given
        AND to_jsonb(d) -> field = now_row -> field) THEN
      kept := kept || jsonb_build_object(field, given);
      CONTINUE;
    END IF;
    IF given IS NOT NULL OR coalesce(now_row -> field, 'null')
         IS DISTINCT FROM coalesce(was -> field, 'null') THEN
      kept := kept || jsonb_build_object(field, jsonb_build_object(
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

-- What 0262 already holds. Each answer a stop has shown, from its history, goes
-- under the report its stamp proves: the report's own columns already hold
-- theirs, and a phone's change names the one it was sent under. Any other
-- stays with the stop it is on, as its own. Nothing is guessed. Each keeps its
-- place in the order the answers came in.
SELECT set_config('hum.actor', 'system:migration', true);
WITH shown AS (
  SELECT d.id AS stop, d.site_id, d.asset_id, f.answer, f.stamp,
    coalesce(e.row_value -> f.answer, 'null') AS value, min(e.seq) AS seq
  FROM asset_downtime d
  CROSS JOIN LATERAL (
    SELECT a.after_value AS row_value, a.sync_seq AS seq FROM audit_entry a
    WHERE a.table_name = 'asset_downtime' AND a.record_id = d.id
    UNION ALL SELECT to_jsonb(d), d.sync_seq
  ) e
  CROSS JOIN LATERAL jsonb_each(coalesce(e.row_value -> 'answered', '{}')) f(answer, stamp)
  WHERE f.answer <> 'planned' AND f.stamp -> 'corrected' = 'false'
    AND NOT EXISTS (
      SELECT 1 FROM stop_observation o WHERE (o.id = d.id OR o.downtime_id = d.id)
        AND o.answered -> f.answer = f.stamp
        AND to_jsonb(o) -> f.answer = e.row_value -> f.answer)
  GROUP BY d.id, d.site_id, d.asset_id, f.answer, f.stamp, 6
), proven AS (
  SELECT s.*, coalesce((
    SELECT o.id FROM stop_observation o JOIN sync_change c
      ON c.table_name = 'asset_downtime' AND c.record_id = o.id
     AND c.person_id = o.created_by AND c.outcome = 'applied'
    WHERE o.downtime_id = s.stop AND s.stamp ->> 'by' = o.created_by
      AND c.payload #>> '{fields,kind}' = 'downtime_classify'
      AND c.payload -> 'fields' ? s.answer
      AND to_char((c.payload ->> 'made_at')::timestamptz AT TIME ZONE 'UTC',
                  'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') = s.stamp ->> 'at'
    LIMIT 1), s.stop) AS report
  FROM shown s
)
INSERT INTO stop_answer (site_id, asset_id, report_id, stop_reason, failed, component, answered, sync_seq)
SELECT site_id, asset_id, report,
  CASE answer WHEN 'stop_reason' THEN nullif(value, 'null') END,
  CASE answer WHEN 'failed' THEN value #>> '{}' ELSE 'unknown' END,
  CASE answer WHEN 'component' THEN nullif(value, 'null') END,
  jsonb_build_object(answer, stamp), seq
FROM proven ORDER BY seq, stop, answer;

CREATE FUNCTION hum_stop_answer_rules() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM asset_downtime d
    WHERE d.id = NEW.report_id AND d.site_id = NEW.site_id AND d.asset_id = NEW.asset_id
    UNION ALL
    SELECT 1 FROM stop_observation o
    WHERE o.id = NEW.report_id AND o.site_id = NEW.site_id AND o.asset_id = NEW.asset_id
      AND o.created_by = hum_current_actor()
  ) THEN
    RAISE EXCEPTION 'stop_answer_report_missing';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER hum_a_stop_answer_rules BEFORE INSERT ON stop_answer
  FOR EACH ROW EXECUTE FUNCTION hum_stop_answer_rules();
CREATE TRIGGER hum_b_stop_answers BEFORE INSERT ON stop_answer
  FOR EACH ROW EXECUTE FUNCTION hum_stop_answers();
CREATE TRIGGER hum_b_stop_component BEFORE INSERT ON stop_answer
  FOR EACH ROW
  WHEN (NEW.component ->> 'kind' = 'asset' AND hum_closeout_component_ok(NEW.component))
  EXECUTE FUNCTION hum_stop_component_asset();
CREATE TRIGGER hum_undone_link BEFORE INSERT ON stop_answer
  FOR EACH ROW EXECUTE FUNCTION hum_undone_link(
    'asset_id', 'asset', 'asset_downtime_link_missing');
CREATE TRIGGER hum_undone_component BEFORE INSERT ON stop_answer
  FOR EACH ROW
  WHEN (NEW.component ->> 'kind' = 'asset' AND hum_closeout_component_ok(NEW.component))
  EXECUTE FUNCTION hum_undone_link('component.asset_id', 'asset', 'downtime_component_invalid');
CREATE TRIGGER hum_add_only_stamp BEFORE INSERT ON stop_answer
  FOR EACH ROW EXECUTE FUNCTION hum_add_only_stamp();
CREATE TRIGGER hum_add_only_no_change BEFORE UPDATE OR DELETE ON stop_answer
  FOR EACH ROW EXECUTE FUNCTION hum_add_only_no_change();
CREATE TRIGGER hum_add_only_no_truncate BEFORE TRUNCATE ON stop_answer
  FOR EACH STATEMENT EXECUTE FUNCTION hum_add_only_no_change();
CREATE TRIGGER hum_stop_answer_audit AFTER INSERT ON stop_answer
  FOR EACH ROW EXECUTE FUNCTION hum_checklist_add_only_audit();

-- What a new stop says from the start is its own. One that was a report has
-- its answers under that report already.
CREATE FUNCTION hum_stop_first_answers() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.answered - 'planned' <> '{}'
     AND NOT EXISTS (SELECT 1 FROM stop_observation o WHERE o.id = NEW.id) THEN
    INSERT INTO stop_answer (site_id, asset_id, report_id, stop_reason, failed, component, answered)
    VALUES (NEW.site_id, NEW.asset_id, NEW.id, NEW.stop_reason, NEW.failed, NEW.component,
            NEW.answered - 'planned');
  END IF;
  RETURN NULL;
END;
$$;
CREATE TRIGGER hum_stop_first_answers AFTER INSERT ON asset_downtime
  FOR EACH ROW EXECUTE FUNCTION hum_stop_first_answers();

-- A report that became a stop before this left its answer on the other one too.
SELECT hum_stop_report_left(stop) FROM (
  SELECT DISTINCT o.downtime_id AS stop FROM stop_observation o
  JOIN asset_downtime own ON own.id = o.id
) left_stop ORDER BY stop;
