CREATE TABLE home_pin (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  site_id uuid NOT NULL REFERENCES site (id),
  person_id uuid NOT NULL REFERENCES person (id),
  backlog_view_id uuid NOT NULL REFERENCES backlog_view (id),
  copied_name text,
  copied_settings jsonb CHECK (jsonb_typeof(copied_settings) = 'object'),
  version integer NOT NULL DEFAULT 1,
  field_versions jsonb NOT NULL DEFAULT '{}'::jsonb,
  sync_seq bigint NOT NULL DEFAULT 0,
  sync_txid xid8 NOT NULL DEFAULT pg_current_xact_id(),
  deleted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by text NOT NULL DEFAULT '',
  CONSTRAINT home_pin_copy_whole
    CHECK ((copied_name IS NULL) = (copied_settings IS NULL))
);
CREATE INDEX home_pin_by_owner
  ON home_pin (site_id, person_id, created_at, id) WHERE deleted_at IS NULL;

CREATE FUNCTION hum_home_pin_rules() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.person_id::text <> hum_current_actor() THEN
    RAISE EXCEPTION 'home_pin_not_owner';
  END IF;
  IF TG_OP = 'UPDATE' THEN
    IF (NEW.site_id, NEW.person_id, NEW.backlog_view_id, NEW.copied_name,
        NEW.copied_settings)
       IS DISTINCT FROM (OLD.site_id, OLD.person_id, OLD.backlog_view_id,
        OLD.copied_name, OLD.copied_settings) THEN
      RAISE EXCEPTION 'home_pin_kept';
    END IF;
  ELSIF NOT EXISTS (
    SELECT 1 FROM backlog_view v
    WHERE v.id = NEW.backlog_view_id
      AND v.site_id = NEW.site_id AND v.person_id = NEW.person_id
  ) THEN
    RAISE EXCEPTION 'home_pin_source_not_owned';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER hum_a_home_pin_rules BEFORE INSERT OR UPDATE ON home_pin
  FOR EACH ROW EXECUTE FUNCTION hum_home_pin_rules();

SELECT hum_attach_record_table('home_pin');
