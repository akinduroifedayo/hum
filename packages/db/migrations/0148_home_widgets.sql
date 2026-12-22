-- Filters on Home and standalone widgets (#1276). `home_filter` is what a
-- person filters their own Home by at a site. `home_pin.filters` says which of
-- a pin's filters come from there or are its own; the rest follow its view.
-- `home_pin.widget` is a chart with no source: it is a pin so that a layout
-- places it like any other. Private like `home_pin`, so `home_filter` stays
-- out of SYNC_REGISTRY and out of the site's audit trail lists.
CREATE TABLE home_filter (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  site_id uuid NOT NULL REFERENCES site (id),
  person_id uuid NOT NULL REFERENCES person (id),
  filters jsonb NOT NULL CHECK (jsonb_typeof(filters) = 'object'),
  version integer NOT NULL DEFAULT 1,
  field_versions jsonb NOT NULL DEFAULT '{}'::jsonb,
  sync_seq bigint NOT NULL DEFAULT 0,
  sync_txid xid8 NOT NULL DEFAULT pg_current_xact_id(),
  deleted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by text NOT NULL DEFAULT '',
  CONSTRAINT home_filter_once UNIQUE (site_id, person_id)
);

CREATE FUNCTION hum_home_filter_rules() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND (NEW.site_id, NEW.person_id)
     IS DISTINCT FROM (OLD.site_id, OLD.person_id) THEN
    RAISE EXCEPTION 'home_filter_scope_kept';
  END IF;
  IF NEW.person_id::text <> hum_current_actor() THEN
    RAISE EXCEPTION 'home_filter_not_owner';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER hum_a_home_filter_rules BEFORE INSERT OR UPDATE ON home_filter
  FOR EACH ROW EXECUTE FUNCTION hum_home_filter_rules();

SELECT hum_attach_record_table('home_filter');

ALTER TABLE home_pin
  ADD COLUMN filters jsonb CHECK (jsonb_typeof(filters) = 'object'),
  ADD COLUMN widget jsonb CHECK (jsonb_typeof(widget) = 'object'),
  DROP CONSTRAINT home_pin_one_source,
  ADD CONSTRAINT home_pin_one_source
    CHECK (num_nonnulls(backlog_view_id, pm_compliance_view_id, widget) = 1),
  ADD CONSTRAINT home_pin_widget_whole
    CHECK (widget IS NULL
      OR (filters IS NULL AND copied_name IS NULL
        AND widget #>> '{chart,id}' IS NOT DISTINCT FROM id::text));

-- A widget has no source to own. What a pin is made of never changes, so a
-- widget stays one: `home_pin_one_source` holds that with the kept columns.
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
  ELSIF NEW.widget IS NULL AND NOT EXISTS (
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
