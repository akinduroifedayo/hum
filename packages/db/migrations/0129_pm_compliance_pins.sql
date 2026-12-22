-- A person's own named PM compliance views at a site (#1262), and Home pins
-- over them. A view keeps its period, filters and chart, never cycles or
-- values. Private like `backlog_view`, so the table stays out of SYNC_REGISTRY
-- and out of the site's audit trail lists.
CREATE TABLE pm_compliance_view (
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
CREATE UNIQUE INDEX pm_compliance_view_name_once
  ON pm_compliance_view (site_id, person_id, lower(name))
  WHERE deleted_at IS NULL;

CREATE FUNCTION hum_pm_compliance_view_rules() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND (NEW.site_id, NEW.person_id)
     IS DISTINCT FROM (OLD.site_id, OLD.person_id) THEN
    RAISE EXCEPTION 'pm_compliance_view_scope_kept';
  END IF;
  IF NEW.person_id::text <> hum_current_actor() THEN
    RAISE EXCEPTION 'pm_compliance_view_not_owner';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER hum_a_pm_compliance_view_rules
  BEFORE INSERT OR UPDATE ON pm_compliance_view
  FOR EACH ROW EXECUTE FUNCTION hum_pm_compliance_view_rules();

SELECT hum_attach_record_table('pm_compliance_view');

-- Which source a pin has says its kind.
ALTER TABLE home_pin
  ALTER COLUMN backlog_view_id DROP NOT NULL,
  ADD COLUMN pm_compliance_view_id uuid REFERENCES pm_compliance_view (id),
  ADD CONSTRAINT home_pin_one_source
    CHECK (num_nonnulls(backlog_view_id, pm_compliance_view_id) = 1);

CREATE OR REPLACE FUNCTION hum_home_pin_rules() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.person_id::text <> hum_current_actor() THEN
    RAISE EXCEPTION 'home_pin_not_owner';
  END IF;
  IF TG_OP = 'UPDATE' THEN
    IF (NEW.site_id, NEW.person_id, NEW.backlog_view_id,
        NEW.pm_compliance_view_id, NEW.copied_name, NEW.copied_settings)
       IS DISTINCT FROM (OLD.site_id, OLD.person_id, OLD.backlog_view_id,
        OLD.pm_compliance_view_id, OLD.copied_name, OLD.copied_settings) THEN
      RAISE EXCEPTION 'home_pin_kept';
    END IF;
  ELSIF NOT EXISTS (
    SELECT 1 FROM backlog_view v
    WHERE v.id = NEW.backlog_view_id
      AND v.site_id = NEW.site_id AND v.person_id = NEW.person_id
    UNION ALL
    SELECT 1 FROM pm_compliance_view v
    WHERE v.id = NEW.pm_compliance_view_id
      AND v.site_id = NEW.site_id AND v.person_id = NEW.person_id
  ) THEN
    RAISE EXCEPTION 'home_pin_source_not_owned';
  END IF;
  RETURN NEW;
END;
$$;
