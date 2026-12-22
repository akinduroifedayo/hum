-- One row for each file made from a report run (#1297): who, when, which
-- charts and how many records, never the figures. Private like 0127's tables,
-- so it stays out of SYNC_REGISTRY and the site's audit list. The report is
-- read through the run: a foreign key to `report` here would wait on a
-- revocation that is itself waiting for the run.
CREATE TABLE report_export (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  site_id uuid NOT NULL REFERENCES site (id),
  person_id uuid NOT NULL REFERENCES person (id),
  run_id uuid NOT NULL REFERENCES report_run (id),
  format text NOT NULL CHECK (format IN ('pdf', 'summary_csv', 'detail_csv')),
  handoff text NOT NULL CHECK (handoff IN ('preview', 'download')),
  charts uuid[] NOT NULL CHECK (cardinality(charts) BETWEEN 1 AND 20),
  record_count integer NOT NULL CHECK (record_count >= 0),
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
CREATE INDEX report_export_run_idx ON report_export (run_id);

CREATE FUNCTION hum_report_export_rules() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    RAISE EXCEPTION 'report_export_fixed';
  END IF;
  IF NEW.person_id::text <> hum_current_actor()
     OR NOT EXISTS (SELECT 1 FROM report_run r
                    WHERE r.id = NEW.run_id AND r.site_id = NEW.site_id
                      AND r.person_id = NEW.person_id AND r.state = 'ready') THEN
    RAISE EXCEPTION 'report_not_owner';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER hum_a_report_export_rules BEFORE INSERT OR UPDATE ON report_export
  FOR EACH ROW EXECUTE FUNCTION hum_report_export_rules();

SELECT hum_attach_record_table('report_export');
