-- Dated snapshots of a report (#1292). `report_snapshot` keeps a finished
-- run's settings and results as they were: add-only, so nothing changes one.
-- It opens to its captor and the readers they name, each only while they can
-- also read the site and the report. The report's own grants name nobody
-- here. Private like 0131's tables, so both stay out of SYNC_REGISTRY.

-- Set when a run starts from the report as published. Drafts, previews and
-- runs from before this column stay false, so none of them can be captured.
ALTER TABLE report_run
  ADD COLUMN published boolean NOT NULL DEFAULT false,
  ADD CONSTRAINT report_run_published
    CHECK (NOT published OR report_id IS NOT NULL);

CREATE TABLE report_snapshot (
  id uuid PRIMARY KEY,
  site_id uuid NOT NULL REFERENCES site (id),
  person_id uuid NOT NULL REFERENCES person (id),
  report_id uuid NOT NULL,
  run_id uuid NOT NULL REFERENCES report_run (id),
  name text NOT NULL
    CHECK (name = btrim(name) AND char_length(name) BETWEEN 1 AND 80),
  prepared_at timestamptz NOT NULL,
  definition jsonb NOT NULL CHECK (jsonb_typeof(definition) = 'object'),
  results jsonb NOT NULL CHECK (jsonb_typeof(results) = 'array'),
  sync_seq bigint NOT NULL DEFAULT nextval('hum_sync_seq'),
  sync_txid xid8 NOT NULL DEFAULT pg_current_xact_id(),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  created_by text NOT NULL DEFAULT hum_current_actor(),
  CONSTRAINT report_snapshot_at_site UNIQUE (id, site_id),
  CONSTRAINT report_snapshot_report
    FOREIGN KEY (report_id, site_id) REFERENCES report (id, site_id)
);
CREATE INDEX report_snapshot_report_idx ON report_snapshot (report_id, created_at);
CREATE TRIGGER hum_add_only_no_change
  BEFORE UPDATE OR DELETE ON report_snapshot
  FOR EACH ROW EXECUTE FUNCTION hum_add_only_no_change();
CREATE TRIGGER hum_add_only_no_truncate
  BEFORE TRUNCATE ON report_snapshot
  FOR EACH STATEMENT EXECUTE FUNCTION hum_add_only_no_change();
CREATE TRIGGER hum_add_only_stamp BEFORE INSERT ON report_snapshot
  FOR EACH ROW EXECUTE FUNCTION hum_add_only_stamp();
CREATE TRIGGER hum_a_report_rules BEFORE INSERT ON report_snapshot
  FOR EACH ROW EXECUTE FUNCTION hum_report_rules();

CREATE FUNCTION hum_report_snapshot_rules() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM report_run r
    WHERE r.id = NEW.run_id AND r.published AND r.site_id = NEW.site_id
      AND r.person_id = NEW.person_id AND r.report_id = NEW.report_id
  ) THEN
    RAISE EXCEPTION 'report_snapshot_unpublished';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER hum_a_report_snapshot_rules BEFORE INSERT ON report_snapshot
  FOR EACH ROW EXECUTE FUNCTION hum_report_snapshot_rules();

CREATE TABLE report_snapshot_reader (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  site_id uuid NOT NULL REFERENCES site (id),
  snapshot_id uuid NOT NULL,
  person_id uuid NOT NULL REFERENCES person (id),
  version integer NOT NULL DEFAULT 1,
  field_versions jsonb NOT NULL DEFAULT '{}'::jsonb,
  sync_seq bigint NOT NULL DEFAULT 0,
  sync_txid xid8 NOT NULL DEFAULT pg_current_xact_id(),
  deleted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by text NOT NULL DEFAULT '',
  CONSTRAINT report_snapshot_reader_snapshot
    FOREIGN KEY (snapshot_id, site_id) REFERENCES report_snapshot (id, site_id)
);
CREATE UNIQUE INDEX report_snapshot_reader_once
  ON report_snapshot_reader (snapshot_id, person_id) WHERE deleted_at IS NULL;

CREATE FUNCTION hum_report_snapshot_reader_rules() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  captor uuid;
BEGIN
  IF TG_OP = 'UPDATE' AND (NEW.site_id, NEW.snapshot_id, NEW.person_id)
     IS DISTINCT FROM (OLD.site_id, OLD.snapshot_id, OLD.person_id) THEN
    RAISE EXCEPTION 'report_scope_kept';
  END IF;
  SELECT s.person_id INTO captor FROM report_snapshot s
  WHERE s.id = NEW.snapshot_id;
  IF captor::text IS DISTINCT FROM hum_current_actor() THEN
    RAISE EXCEPTION 'report_not_owner';
  END IF;
  IF NEW.person_id = captor THEN
    RAISE EXCEPTION 'report_owner_granted';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER hum_a_report_snapshot_reader_rules
  BEFORE INSERT OR UPDATE ON report_snapshot_reader
  FOR EACH ROW EXECUTE FUNCTION hum_report_snapshot_reader_rules();

SELECT hum_attach_record_table('report_snapshot_reader');
