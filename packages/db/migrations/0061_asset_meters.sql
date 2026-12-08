-- PM rule 10. The dial, its observations, and the decisions about them.
CREATE TABLE meter (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  site_id uuid NOT NULL REFERENCES site(id),
  asset_id uuid NOT NULL REFERENCES asset(id),
  name text NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 160),
  kind text NOT NULL CHECK (kind IN ('hours','counter')),
  unit text NOT NULL CHECK (length(trim(unit)) BETWEEN 1 AND 32),
  flag_multiple double precision NOT NULL DEFAULT 3 CHECK (flag_multiple > 0 AND flag_multiple < 'Infinity'),
  CHECK (kind <> 'hours' OR unit = 'hr'),
  UNIQUE (site_id,id),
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
CREATE INDEX meter_asset ON meter(site_id,asset_id);
CREATE INDEX meter_site_sync ON meter(site_id,sync_seq);
SELECT hum_attach_record_table('meter');

CREATE TABLE meter_reading (
  id uuid PRIMARY KEY,
  site_id uuid NOT NULL REFERENCES site(id),
  meter_id uuid NOT NULL,
  work_order_id uuid REFERENCES work_order(id),
  value double precision NOT NULL CHECK (value > '-Infinity' AND value < 'Infinity'),
  source text NOT NULL CHECK (source IN ('typed','scanned','route_checkpoint','sensor')),
  recorded_at timestamptz NOT NULL,
  flag text CHECK (flag IN ('lower','high_use','hours_per_day')),
  held boolean NOT NULL DEFAULT false,
  FOREIGN KEY(site_id,meter_id) REFERENCES meter(site_id,id),
  UNIQUE(site_id,meter_id,id),
  sync_seq bigint NOT NULL DEFAULT nextval('hum_sync_seq'),
  sync_txid xid8 NOT NULL DEFAULT pg_current_xact_id(),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  created_by text NOT NULL DEFAULT hum_current_actor()
);
CREATE INDEX meter_reading_site_sync ON meter_reading(site_id,sync_seq);
CREATE TABLE meter_decision (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  site_id uuid NOT NULL REFERENCES site(id),
  meter_id uuid NOT NULL,
  reading_id uuid,
  kind text NOT NULL CHECK (kind IN ('confirm','void','rollover','replacement','release')),
  reason text,
  flag text CHECK (flag IN ('lower','high_use','hours_per_day')),
  old_final double precision,
  new_start double precision,
  effective_at timestamptz NOT NULL,
  FOREIGN KEY(site_id,meter_id) REFERENCES meter(site_id,id),
  FOREIGN KEY(site_id,meter_id,reading_id) REFERENCES meter_reading(site_id,meter_id,id),
  CHECK (kind IN ('rollover','replacement') OR reading_id IS NOT NULL),
  CHECK ((kind IN ('rollover','replacement')) = (old_final IS NOT NULL)
     AND (kind IN ('rollover','replacement')) = (new_start IS NOT NULL)),
  CHECK (old_final >= 0 AND old_final < 'Infinity' AND new_start >= 0 AND new_start < 'Infinity'),
  CHECK ((kind = 'void') = (reason IS NOT NULL) AND length(trim(reason)) BETWEEN 1 AND 500),
  CHECK (flag IS NULL OR kind = 'release'),
  sync_seq bigint NOT NULL DEFAULT nextval('hum_sync_seq'),
  sync_txid xid8 NOT NULL DEFAULT pg_current_xact_id(),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  created_by text NOT NULL DEFAULT hum_current_actor()
);
CREATE INDEX meter_decision_site_sync ON meter_decision(site_id,sync_seq);
CREATE INDEX meter_decision_history ON meter_decision(site_id,meter_id,sync_seq);

CREATE FUNCTION hum_meter_fact_audit() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO audit_entry(organisation_id,site_id,table_name,record_id,action,
                           after_value,sync_seq,created_at,created_by)
    SELECT s.organisation_id, NEW.site_id, TG_TABLE_NAME, NEW.id, 'create',
           to_jsonb(NEW), NEW.sync_seq, NEW.created_at, NEW.created_by
    FROM site s WHERE s.id=NEW.site_id;
  RETURN NULL;
END;
$$;
DO $$
DECLARE tbl text;
BEGIN
  FOREACH tbl IN ARRAY ARRAY['meter_reading','meter_decision'] LOOP
    EXECUTE format('CREATE TRIGGER hum_add_only_no_change BEFORE UPDATE OR DELETE ON %I FOR EACH ROW EXECUTE FUNCTION hum_add_only_no_change()',tbl);
    EXECUTE format('CREATE TRIGGER hum_add_only_no_truncate BEFORE TRUNCATE ON %I FOR EACH STATEMENT EXECUTE FUNCTION hum_add_only_no_change()',tbl);
    EXECUTE format('CREATE TRIGGER hum_add_only_stamp BEFORE INSERT ON %I FOR EACH ROW EXECUTE FUNCTION hum_add_only_stamp()',tbl);
    EXECUTE format('CREATE TRIGGER meter_fact_audit AFTER INSERT ON %I FOR EACH ROW EXECUTE FUNCTION hum_meter_fact_audit()',tbl);
  END LOOP;
END;
$$;

-- Whichever writer creates the meter, its place must agree with its asset.
-- Changing a dial in service is an explicit rollover or replacement.
CREATE FUNCTION hum_meter_place() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP='INSERT' THEN
    IF NOT EXISTS (SELECT 1 FROM asset WHERE id=NEW.asset_id AND site_id=NEW.site_id AND deleted_at IS NULL) THEN
      RAISE EXCEPTION 'meter_asset_invalid';
    END IF;
  ELSIF (NEW.site_id, NEW.asset_id) IS DISTINCT FROM (OLD.site_id, OLD.asset_id) THEN
    RAISE EXCEPTION 'meter_asset_fixed';
  ELSIF (NEW.kind, NEW.unit) IS DISTINCT FROM (OLD.kind, OLD.unit)
    AND (EXISTS (SELECT 1 FROM meter_reading WHERE site_id=OLD.site_id AND meter_id=OLD.id)
      OR EXISTS (SELECT 1 FROM meter_decision WHERE site_id=OLD.site_id AND meter_id=OLD.id)) THEN
    RAISE EXCEPTION 'meter_unit_locked';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER hum_meter_place BEFORE INSERT OR UPDATE ON meter
  FOR EACH ROW EXECUTE FUNCTION hum_meter_place();

CREATE FUNCTION hum_meter_reading_work_order() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM work_order w JOIN meter m ON m.site_id=w.site_id AND m.asset_id=w.asset_id
                 WHERE m.site_id=NEW.site_id AND m.id=NEW.meter_id AND w.id=NEW.work_order_id AND w.deleted_at IS NULL) THEN
    RAISE EXCEPTION 'meter_work_order_invalid';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER hum_meter_reading_work_order BEFORE INSERT ON meter_reading
  FOR EACH ROW WHEN (NEW.work_order_id IS NOT NULL) EXECUTE FUNCTION hum_meter_reading_work_order();
