-- Hold reason names as DESIGN.md *Icons for every status and reason* lists
-- them (#372): Waiting for parts, Waiting for machine access, Waiting for
-- vendor, Waiting for approval, Waiting for information.
--
-- Seed only. No row is rewritten: a site with its own list keeps the names it
-- has (and their message keys), and a hold keeps the name it was given. A site
-- with no list now gets the new names, for new holds only.

-- WO rule 9's list, the one a site with no row uses. As 0030, renamed.
CREATE OR REPLACE FUNCTION hum_default_hold_reasons() RETURNS jsonb
LANGUAGE sql IMMUTABLE AS $$
  SELECT '[
    {"key": "parts", "name": "Waiting for parts", "retired_at": null, "retired_by": null},
    {"key": "machine_access", "name": "Waiting for machine access", "retired_at": null, "retired_by": null},
    {"key": "vendor", "name": "Waiting for vendor", "retired_at": null, "retired_by": null},
    {"key": "approval", "name": "Waiting for approval", "retired_at": null, "retired_by": null},
    {"key": "information", "name": "Waiting for information", "retired_at": null, "retired_by": null}
  ]'::jsonb
$$;

-- As 0047, with the four new names added under new message keys. The old
-- names keep their rows, so a list or hold that still has one stays keyed.
CREATE OR REPLACE FUNCTION hum_starter_messages()
RETURNS TABLE (kind text, field text, entry text, original text, message text)
LANGUAGE sql IMMUTABLE AS $$
  SELECT types.kind, s.field, s.entry, s.original, s.message FROM (VALUES
    ('failure', 'problem', 'not_running', 'Not running', 'session.close-out.FAILURE.problem'),
    ('failure', 'problem', 'leaking', 'Leaking', 'session.close-out.FAILURE.problem.2'),
    ('failure', 'problem', 'noise', 'Noise or vibration', 'session.close-out.FAILURE.problem.3'),
    ('failure', 'problem', 'overheating', 'Overheating', 'session.close-out.FAILURE.problem.4'),
    ('failure', 'problem', 'electrical', 'Electrical fault', 'session.close-out.FAILURE.problem.5'),
    ('failure', 'problem', 'broken', 'Worn or broken part', 'session.close-out.FAILURE.problem.6'),
    ('failure', 'cause', 'past_life', 'Past service life', 'session.close-out.FAILURE.cause'),
    ('failure', 'cause', 'wear', 'Wear', 'session.close-out.FAILURE.cause.2'),
    ('failure', 'cause', 'lubrication', 'Lubrication', 'session.close-out.FAILURE.cause.3'),
    ('failure', 'cause', 'contamination', 'Contamination or dirt', 'session.close-out.FAILURE.cause.4'),
    ('failure', 'cause', 'misalignment', 'Misalignment', 'session.close-out.FAILURE.cause.5'),
    ('failure', 'cause', 'operation', 'Operator error', 'session.close-out.FAILURE.cause.6'),
    ('failure', 'cause', 'design', 'Design or installation', 'session.close-out.FAILURE.cause.7'),
    ('failure', 'remedy', 'replaced', 'Replaced part', 'session.close-out.FAILURE.remedy'),
    ('failure', 'remedy', 'repaired', 'Repaired', 'session.close-out.FAILURE.remedy.2'),
    ('failure', 'remedy', 'adjusted', 'Adjusted or aligned', 'session.close-out.FAILURE.remedy.3'),
    ('failure', 'remedy', 'tightened', 'Tightened', 'session.close-out.FAILURE.remedy.4'),
    ('failure', 'remedy', 'cleaned', 'Cleaned', 'session.close-out.FAILURE.remedy.5'),
    ('failure', 'remedy', 'lubricated', 'Lubricated', 'session.close-out.FAILURE.remedy.6'),
    ('failure', 'remedy', 'reset', 'Reset', 'session.close-out.FAILURE.remedy.7'),
    ('routine', 'problem', 'worn', 'Found worn', 'session.close-out.ROUTINE.problem'),
    ('routine', 'problem', 'leaking', 'Found leaking', 'session.close-out.ROUTINE.problem.2'),
    ('routine', 'problem', 'loose', 'Found loose', 'session.close-out.ROUTINE.problem.3'),
    ('routine', 'problem', 'out_of_limits', 'Out of limits', 'session.close-out.ROUTINE.problem.4'),
    ('routine', 'cause', 'wear', 'Normal wear', 'session.close-out.ROUTINE.cause'),
    ('routine', 'cause', 'lubrication', 'Lack of lubrication', 'session.close-out.ROUTINE.cause.2'),
    ('routine', 'cause', 'contamination', 'Contamination', 'session.close-out.ROUTINE.cause.3'),
    ('routine', 'remedy', 'replaced', 'Replaced part', 'session.close-out.ROUTINE.remedy'),
    ('routine', 'remedy', 'adjusted', 'Adjusted', 'session.close-out.ROUTINE.remedy.2'),
    ('routine', 'remedy', 'cleaned', 'Cleaned', 'session.close-out.ROUTINE.remedy.3'),
    ('routine', 'remedy', 'lubricated', 'Lubricated', 'session.close-out.ROUTINE.remedy.4'),
    ('routine', 'remedy', 'follow_up', 'Raised a follow-up', 'session.close-out.ROUTINE.remedy.5'),
    ('improvement', 'problem', 'slow', 'Slow or wasteful', 'session.close-out.DEFAULT_PICK_LISTS.improvement.problem'),
    ('improvement', 'problem', 'access', 'Hard to reach', 'session.close-out.DEFAULT_PICK_LISTS.improvement.problem.2'),
    ('improvement', 'problem', 'repeat', 'Repeat failure', 'session.close-out.DEFAULT_PICK_LISTS.improvement.problem.3'),
    ('improvement', 'cause', 'design', 'Design', 'session.close-out.DEFAULT_PICK_LISTS.improvement.cause'),
    ('improvement', 'cause', 'layout', 'Layout', 'session.close-out.DEFAULT_PICK_LISTS.improvement.cause.2'),
    ('improvement', 'cause', 'wear', 'Wear', 'session.close-out.DEFAULT_PICK_LISTS.improvement.cause.3'),
    ('improvement', 'remedy', 'modified', 'Modified', 'session.close-out.DEFAULT_PICK_LISTS.improvement.remedy'),
    ('improvement', 'remedy', 'upgraded', 'Replaced with a better part', 'session.close-out.DEFAULT_PICK_LISTS.improvement.remedy.2'),
    ('improvement', 'remedy', 'added', 'Added a part', 'session.close-out.DEFAULT_PICK_LISTS.improvement.remedy.3'),
    ('hold', 'hold', 'parts', 'Waiting for parts', 'session.work-order-time.DEFAULT_HOLD_REASONS'),
    ('hold', 'hold', 'machine_access', 'Machine access', 'session.work-order-time.DEFAULT_HOLD_REASONS.2'),
    ('hold', 'hold', 'vendor', 'Vendor', 'session.work-order-time.DEFAULT_HOLD_REASONS.3'),
    ('hold', 'hold', 'approval', 'Approval', 'session.work-order-time.DEFAULT_HOLD_REASONS.4'),
    ('hold', 'hold', 'information', 'Information', 'session.work-order-time.DEFAULT_HOLD_REASONS.5'),
    ('hold', 'hold', 'machine_access', 'Waiting for machine access', 'session.work-order-time.DEFAULT_HOLD_REASONS.6'),
    ('hold', 'hold', 'vendor', 'Waiting for vendor', 'session.work-order-time.DEFAULT_HOLD_REASONS.7'),
    ('hold', 'hold', 'approval', 'Waiting for approval', 'session.work-order-time.DEFAULT_HOLD_REASONS.8'),
    ('hold', 'hold', 'information', 'Waiting for information', 'session.work-order-time.DEFAULT_HOLD_REASONS.9')
  ) s(family,field,entry,original,message)
  JOIN (VALUES ('hold','hold'), ('breakdown','failure'), ('corrective','failure'),
    ('safety','failure'), ('preventive','routine'), ('inspection','routine'),
    ('improvement','improvement')) types(kind,family) USING (family)
$$;

-- As 0047, except that with no settings a hold entry now matches the current
-- defaults only. An entry has two starter names now; without this, which
-- message it got would be arbitrary.
CREATE OR REPLACE FUNCTION hum_starter_name_keys(holds boolean, settings jsonb)
RETURNS jsonb LANGUAGE sql IMMUTABLE AS $$
  SELECT coalesce(jsonb_object_agg(CASE WHEN holds THEN entry ELSE
    kind || '.' || field || '.' || entry END, message), '{}')
  FROM hum_starter_messages() s,
    LATERAL (SELECT coalesce(settings,
      CASE WHEN holds THEN hum_default_hold_reasons() END) AS settings) d
  WHERE (kind = 'hold') = holds
    AND (d.settings IS NULL OR EXISTS (
      SELECT 1 FROM jsonb_array_elements(CASE WHEN holds THEN d.settings
        ELSE d.settings -> kind -> field END) v
      WHERE v->>'key' = entry AND v->>'name' = original))
$$;

-- As 0047, except that each surviving entry takes its message from the names
-- in that revision, not from the starting set.
CREATE OR REPLACE FUNCTION hum_historical_name_keys(
  holds boolean, site uuid, at_time timestamptz, through_id bigint DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE AS $$
DECLARE
  setting_table text := CASE WHEN holds THEN 'site_hold_reasons' ELSE 'site_closeout_setting' END;
  col text := CASE WHEN holds THEN 'reasons' ELSE 'lists' END;
  keys jsonb := hum_starter_name_keys(holds, NULL);
  revision record;
  expected_version integer := 1;
BEGIN
  FOR revision IN SELECT action, after_value FROM audit_entry
    WHERE table_name = setting_table AND site_id = site AND created_at <= at_time
      AND (through_id IS NULL OR id <= through_id)
    ORDER BY id LOOP
    IF (expected_version = 1 AND revision.action <> 'create')
       OR (revision.after_value->>'version')::integer IS DISTINCT FROM expected_version
      THEN RETURN '{}'; END IF;
    expected_version := expected_version + 1;
    -- The revision's own names give each surviving entry its message.
    keys := hum_keep_name_keys(hum_starter_name_keys(holds, revision.after_value -> col), keys);
  END LOOP;
  IF expected_version = 1 AND (
    (holds AND EXISTS (SELECT 1 FROM site_hold_reasons WHERE site_id = site AND created_at <= at_time))
    OR (NOT holds AND EXISTS (SELECT 1 FROM site_closeout_setting WHERE site_id = site AND created_at <= at_time))
  ) THEN RETURN '{}'; END IF;
  RETURN keys;
END;
$$;
