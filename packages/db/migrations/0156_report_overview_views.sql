-- A person's own layout of the Reports overview at a site: its chart title,
-- type, size and breakdown, never the records or values. Private like
-- `backlog_view`, so the table stays out of SYNC_REGISTRY and out of the
-- site's audit trail lists.
CREATE TABLE report_overview_view (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  site_id uuid NOT NULL REFERENCES site (id),
  person_id uuid NOT NULL REFERENCES person (id),
  name text NOT NULL
    CHECK (name = btrim(name) AND char_length(name) BETWEEN 1 AND 80),
  settings jsonb NOT NULL CHECK (jsonb_typeof(settings) = 'object'),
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
CREATE UNIQUE INDEX report_overview_view_name_once
  ON report_overview_view (site_id, person_id, lower(name))
  WHERE deleted_at IS NULL;

CREATE FUNCTION hum_report_overview_view_rules() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND (NEW.site_id, NEW.person_id)
     IS DISTINCT FROM (OLD.site_id, OLD.person_id) THEN
    RAISE EXCEPTION 'report_overview_view_scope_kept';
  END IF;
  IF NEW.person_id::text <> hum_current_actor() THEN
    RAISE EXCEPTION 'report_overview_view_not_owner';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER hum_a_report_overview_view_rules
  BEFORE INSERT OR UPDATE ON report_overview_view
  FOR EACH ROW EXECUTE FUNCTION hum_report_overview_view_rules();

SELECT hum_attach_record_table('report_overview_view');
