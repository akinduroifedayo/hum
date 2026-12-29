-- "Your first week" (#1493, AI rule 15): one list for each organisation, for
-- its first site and first Admin. First run writes it in its own transaction.
-- An organisation set up before this has none and never sees the list, so
-- nothing here fills one in.
--
-- `done` holds each step's first real one, `{at, by_name, record_id}`, once
-- Hum has found it. An opened report of Hum's own has no record, and says
-- which one in `own_report` when that is known. It only grows, so a step stays done whatever is later
-- removed, and after a restore that brings no sign-in sessions.
-- A person's skipping and hiding is theirs alone: the table stays out of
-- SYNC_REGISTRY and the site's audit trail lists, and raises no event.
--
-- The checks below set their search path, as pg_restore empties it (0195).
CREATE FUNCTION hum_first_week_steps() RETURNS text[]
LANGUAGE sql IMMUTABLE SET search_path = public, pg_temp AS $$
  SELECT ARRAY['data', 'labels', 'people', 'pms', 'close', 'report']
$$;

CREATE FUNCTION hum_first_week_skipped_fits(skipped text[]) RETURNS boolean
LANGUAGE sql IMMUTABLE SET search_path = public, pg_temp AS $$
  SELECT skipped <@ hum_first_week_steps()
    AND cardinality(skipped) = (SELECT count(DISTINCT s) FROM unnest(skipped) AS s)
$$;

-- Only a report can have no record: Hum's own reports aren't stored.
CREATE FUNCTION hum_first_week_done_fits(done jsonb) RETURNS boolean
LANGUAGE sql IMMUTABLE SET search_path = public, pg_temp AS $$
  SELECT jsonb_typeof(done) = 'object' AND NOT EXISTS (
    SELECT 1 FROM jsonb_each(done) AS d(step, first)
    WHERE NOT coalesce(
      step = ANY (hum_first_week_steps())
      AND first ?& ARRAY['at', 'by_name', 'record_id']
      AND first - ARRAY['at', 'by_name', 'record_id', 'own_report'] = '{}'::jsonb
      AND first ->> 'at' ~ '^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$'
      AND jsonb_typeof(first -> 'by_name') IN ('string', 'null')
      AND CASE WHEN first -> 'record_id' = 'null'::jsonb THEN step = 'report'
        ELSE first ->> 'record_id' ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' END
      AND (NOT first ? 'own_report' OR (step = 'report'
        AND first -> 'record_id' = 'null'::jsonb
        AND first -> 'own_report' IN ('"overview"', '"pm-compliance"', '"backlog"'))),
      false))
$$;

CREATE TABLE first_week_list (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organisation_id uuid NOT NULL REFERENCES organisation (id),
  site_id uuid NOT NULL REFERENCES site (id),
  person_id uuid NOT NULL REFERENCES person (id),
  skipped text[] NOT NULL DEFAULT '{}',
  hidden boolean NOT NULL DEFAULT false,
  completion_seen boolean NOT NULL DEFAULT false,
  done jsonb NOT NULL DEFAULT '{}'::jsonb,
  version integer NOT NULL DEFAULT 1,
  field_versions jsonb NOT NULL DEFAULT '{}'::jsonb,
  sync_seq bigint NOT NULL DEFAULT 0,
  sync_txid xid8 NOT NULL DEFAULT pg_current_xact_id(),
  deleted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by text NOT NULL DEFAULT '',
  CONSTRAINT first_week_list_once UNIQUE (organisation_id),
  CONSTRAINT first_week_list_skipped CHECK (hum_first_week_skipped_fits(skipped)),
  CONSTRAINT first_week_list_done CHECK (hum_first_week_done_fits(done)),
  CONSTRAINT first_week_list_seen_when_done
    CHECK (NOT completion_seen OR done ?& hum_first_week_steps()),
  -- Its first site going is what ends a list; a list itself is never removed.
  CONSTRAINT first_week_list_kept CHECK (deleted_at IS NULL)
);

CREATE FUNCTION hum_first_week_list_rules() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NOT EXISTS (SELECT 1 FROM site s
                   WHERE s.id = NEW.site_id AND s.organisation_id = NEW.organisation_id)
       OR NOT EXISTS (SELECT 1 FROM person p
                      WHERE p.id = NEW.person_id AND p.organisation_id = NEW.organisation_id)
       OR hum_is_agent(NEW.person_id::text) THEN
      RAISE EXCEPTION 'first_week_list_not_in_organisation';
    END IF;
    RETURN NEW;
  END IF;
  IF (NEW.organisation_id, NEW.site_id, NEW.person_id)
     IS DISTINCT FROM (OLD.organisation_id, OLD.site_id, OLD.person_id) THEN
    RAISE EXCEPTION 'first_week_list_scope_kept';
  END IF;
  IF NOT NEW.done @> OLD.done OR (OLD.completion_seen AND NOT NEW.completion_seen) THEN
    RAISE EXCEPTION 'first_week_list_done_kept';
  END IF;
  IF (NEW.skipped, NEW.hidden, NEW.completion_seen)
     IS DISTINCT FROM (OLD.skipped, OLD.hidden, OLD.completion_seen)
     AND NEW.person_id::text <> hum_current_actor() THEN
    RAISE EXCEPTION 'first_week_list_not_owner';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER hum_a_first_week_list_rules BEFORE INSERT OR UPDATE ON first_week_list
  FOR EACH ROW EXECUTE FUNCTION hum_first_week_list_rules();

SELECT hum_attach_record_table('first_week_list');
