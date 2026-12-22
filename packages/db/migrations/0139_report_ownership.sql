-- One owner per report, whoever comes and goes (#1290). An owner has left
-- once their access ended or no role of theirs reads the report's site. That
-- is read from their account each time, never stored, so it takes effect in
-- the same commit as the account change. Until an Admin transfers the report,
-- its readers keep reading and nobody changes it.

-- The roles a person acts with at a site now, null once their access ended.
CREATE FUNCTION hum_person_roles_at(who uuid, place uuid) RETURNS text[]
LANGUAGE sql STABLE AS $$
  SELECT array_remove(
    array_append(coalesce(m.roles, '{}'::text[]), p.company_role), NULL)
  FROM person p
  JOIN site s ON s.id = place AND s.organisation_id = p.organisation_id
    AND s.deleted_at IS NULL
  LEFT JOIN site_member m ON m.site_id = s.id AND m.person_id = p.id::text
    AND m.deleted_at IS NULL
  WHERE p.id = who AND p.deleted_at IS NULL AND p.access_ended_at IS NULL
$$;

-- 0136's rule, so an owner leaves exactly when their own runs end.
CREATE FUNCTION hum_person_reads_site(who uuid, place uuid) RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT hum_reads_site(place, who)
$$;

-- As in 0133, except that an editor only views while the owner is gone.
CREATE OR REPLACE FUNCTION hum_report_access(wanted uuid, reader uuid) RETURNS text
LANGUAGE sql STABLE AS $$
  SELECT CASE
    WHEN r.person_id = reader THEN 'owner'
    WHEN EXISTS (SELECT 1 FROM report_block b
                 WHERE b.report_id = r.id AND b.person_id = reader
                   AND b.deleted_at IS NULL) THEN NULL
    ELSE (SELECT CASE WHEN bool_or(g.access = 'editor')
                        AND hum_person_reads_site(r.person_id, r.site_id)
                        THEN 'editor'
                      WHEN count(*) > 0 THEN 'viewer' END
          FROM hum_report_reach(r.id) g WHERE g.person_id = reader)
  END
  FROM report r
  WHERE r.id = wanted AND r.deleted_at IS NULL
$$;

-- Whether this actor may make `heir` the owner now: an Admin at the site, for
-- a report whose owner left, to a person who reads the site and isn't blocked.
CREATE FUNCTION hum_report_may_transfer(wanted uuid, heir uuid, actor text)
RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT EXISTS (
    SELECT 1 FROM report r
    WHERE r.id = wanted AND r.deleted_at IS NULL
      AND NOT hum_person_reads_site(r.person_id, r.site_id)
      AND hum_person_reads_site(heir, r.site_id)
      AND NOT EXISTS (SELECT 1 FROM agent bot WHERE bot.id = heir)
      AND NOT EXISTS (SELECT 1 FROM report_block b
                      WHERE b.report_id = r.id AND b.person_id = heir
                        AND b.deleted_at IS NULL)
      AND EXISTS (SELECT 1 FROM person p
                  WHERE p.id::text = actor
                    AND 'Admin' = ANY (hum_person_roles_at(p.id, r.site_id))))
$$;

-- 0133's rules, plus a transfer, which changes the owner and nothing else, and
-- no change to a report by an owner who left.
CREATE OR REPLACE FUNCTION hum_report_rules() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  made jsonb := to_jsonb(NEW);
  kept jsonb;
  fixed text;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    kept := to_jsonb(OLD);
    IF TG_TABLE_NAME = 'report'
       AND made -> 'person_id' <> kept -> 'person_id'
       AND made - 'person_id' = kept - 'person_id'
       AND hum_report_may_transfer(NEW.id, NEW.person_id, hum_current_actor()) THEN
      RETURN NEW;
    END IF;
    FOREACH fixed IN ARRAY
      ARRAY['site_id', 'organisation_id', 'person_id', 'report_id'] LOOP
      IF made -> fixed IS DISTINCT FROM kept -> fixed THEN
        RAISE EXCEPTION 'report_scope_kept';
      END IF;
    END LOOP;
    -- Hum moves a person's run on; it changes nothing else of theirs.
    IF TG_TABLE_NAME = 'report_run'
       AND hum_current_actor() = 'system:reports' THEN
      RETURN NEW;
    END IF;
    IF TG_TABLE_NAME = 'report'
       AND NOT hum_person_reads_site(NEW.person_id, (made ->> 'site_id')::uuid) THEN
      RAISE EXCEPTION 'report_not_owner';
    END IF;
    -- An editor publishes what the report shows; its name stays its owner's.
    IF TG_TABLE_NAME = 'report'
       AND made - 'definition' = kept - 'definition'
       AND hum_report_access(NEW.id, (SELECT p.id FROM person p
             WHERE p.id::text = hum_current_actor())) = 'editor' THEN
      RETURN NEW;
    END IF;
  END IF;
  IF NEW.person_id::text <> hum_current_actor() THEN
    RAISE EXCEPTION 'report_not_owner';
  END IF;
  RETURN NEW;
END;
$$;

-- A transfer publishes nothing, so the report keeps its revision and an
-- editor's draft of it still fits. Runs after hum_record_stamp (triggers fire
-- in name order).
CREATE FUNCTION hum_report_transfer_revision() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.person_id <> OLD.person_id THEN
    NEW.version := OLD.version;
    NEW.field_versions := OLD.field_versions;
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER hum_report_transfer_revision BEFORE UPDATE ON report
  FOR EACH ROW EXECUTE FUNCTION hum_report_transfer_revision();

-- 0131's rules, plus removing a grant its report's owner holds from before the
-- transfer to them. It gives an owner nothing, so anyone may.
CREATE OR REPLACE FUNCTION hum_report_grant_rules() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  held_by uuid;
BEGIN
  IF TG_OP = 'UPDATE' AND (NEW.site_id, NEW.report_id, NEW.person_id)
     IS DISTINCT FROM (OLD.site_id, OLD.report_id, OLD.person_id) THEN
    RAISE EXCEPTION 'report_scope_kept';
  END IF;
  SELECT r.person_id INTO held_by FROM report r WHERE r.id = NEW.report_id;
  IF TG_OP = 'UPDATE' AND NEW.person_id = held_by AND NEW.access = OLD.access
     AND OLD.deleted_at IS NULL AND NEW.deleted_at IS NOT NULL THEN
    RETURN NEW;
  END IF;
  IF held_by::text IS DISTINCT FROM hum_current_actor() THEN
    RAISE EXCEPTION 'report_not_owner';
  END IF;
  IF NEW.person_id = held_by THEN
    RAISE EXCEPTION 'report_owner_granted';
  END IF;
  RETURN NEW;
END;
$$;

-- 0137's rule, plus what an owner leaving takes from the editors of their
-- reports: previews of drafts and past versions end, and neither the owner's
-- return nor a transfer brings them back. Nobody may start such a preview while
-- the owner is gone, so one still open at a transfer was starting as the owner
-- left, and ends too.
CREATE OR REPLACE FUNCTION hum_end_unreadable_report_runs() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  changed jsonb := to_jsonb(NEW);
  transferred boolean := TG_TABLE_NAME = 'report';
  shared uuid := (CASE WHEN TG_TABLE_NAME = 'report' THEN changed ->> 'id'
                       ELSE changed ->> 'report_id' END)::uuid;
  who text[] := ARRAY[coalesce(changed ->> 'person_id', changed ->> 'id')];
  keys text[] := ARRAY['hum.actor', 'hum.source', 'hum.actor_role', 'hum.actor_company_role'];
  saved text[] := ARRAY(SELECT coalesce(current_setting(k, true), '') FROM unnest(keys) k);
BEGIN
  -- A starting run holds its person, then its report. A change to a report's
  -- sharing already holds the report, so it must not wait for the person too.
  IF shared IS NULL THEN
    IF TG_TABLE_NAME = 'site_crew' THEN
      who := ARRAY(SELECT jsonb_array_elements_text(to_jsonb(OLD) -> 'member_ids'));
    END IF;
    PERFORM 1 FROM person p WHERE p.id::text = ANY (who)
    ORDER BY p.id FOR NO KEY UPDATE;
  END IF;
  PERFORM set_config('hum.actor', 'system:reports', true),
          set_config('hum.source', 'hum', true),
          set_config('hum.actor_role', '', true),
          set_config('hum.actor_company_role', '', true);
  UPDATE report_run r
  SET state = CASE r.state WHEN 'ready' THEN 'expired' ELSE 'failed' END,
      finished_at = coalesce(r.finished_at, clock_timestamp()),
      content = NULL
  WHERE r.state IN ('running', 'ready')
    AND CASE WHEN shared IS NULL
             THEN r.person_id::text = ANY (who)
               OR r.report_id IN (SELECT owned.id FROM report owned
                                  WHERE owned.person_id::text = ANY (who))
             ELSE r.report_id = shared END
    AND ((transferred AND r.editors_only)
      OR NOT (hum_reads_site(r.site_id, r.person_id)
        AND hum_report_run_open(r.id, r.person_id)));
  FOR i IN 1 .. cardinality(keys) LOOP
    PERFORM set_config(keys[i], saved[i], true);
  END LOOP;
  RETURN NULL;
END;
$$;
CREATE CONSTRAINT TRIGGER hum_z_end_report_runs
  AFTER UPDATE OF person_id ON report
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW WHEN (NEW.person_id <> OLD.person_id)
  EXECUTE FUNCTION hum_end_unreadable_report_runs();

-- Report activity, the newest first (`report-ownership.ts`).
CREATE INDEX audit_entry_report_idx ON audit_entry (site_id, id DESC)
  WHERE table_name IN ('report', 'report_grant', 'report_audience', 'report_block');

-- An owner who left before this migration fires no trigger, so the previews
-- their leaving takes from editors end here, before the owner can return.
SELECT set_config('hum.actor', 'system:reports', true);
SELECT set_config('hum.source', 'hum', true);
UPDATE report_run r
SET state = CASE r.state WHEN 'ready' THEN 'expired' ELSE 'failed' END,
    finished_at = coalesce(r.finished_at, clock_timestamp()),
    content = NULL
WHERE r.editors_only AND r.state IN ('running', 'ready')
  AND NOT hum_report_run_open(r.id, r.person_id);
