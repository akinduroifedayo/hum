-- A stop can be recorded without a work order (#1734).

-- Who may record a stop with no work order here: set for each person at a
-- site, off by default. The server also asks for a role that reads the site,
-- so it does nothing for a guest or someone who is only a Requester.
ALTER TABLE site_member
  ADD COLUMN may_record_stops boolean NOT NULL DEFAULT false;

-- Stops recorded before this say neither: they read as unknown and as entered.
ALTER TABLE asset_downtime
  ALTER COLUMN work_order_id DROP NOT NULL,
  ADD COLUMN planned text NOT NULL DEFAULT 'unknown'
    CONSTRAINT asset_downtime_planned_known CHECK (planned IN ('planned', 'unplanned', 'unknown')),
  ADD COLUMN start_uncertain boolean NOT NULL DEFAULT false;

-- The machine and site stay fixed. A work order may be added, changed or taken
-- away later, and must be a live one on the same machine when it is.
CREATE OR REPLACE FUNCTION hum_asset_downtime_rules() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND (NEW.site_id, NEW.asset_id, NEW.deleted_at)
       IS DISTINCT FROM (OLD.site_id, OLD.asset_id, OLD.deleted_at) THEN
    RAISE EXCEPTION 'asset_downtime_link_fixed';
  END IF;
  IF TG_OP = 'INSERT' AND NOT EXISTS (
    SELECT 1 FROM asset a
    WHERE a.id = NEW.asset_id AND a.site_id = NEW.site_id AND a.deleted_at IS NULL
  ) THEN
    RAISE EXCEPTION 'asset_downtime_link_missing';
  END IF;
  IF NEW.work_order_id IS NOT NULL
     AND (TG_OP = 'INSERT' OR NEW.work_order_id IS DISTINCT FROM OLD.work_order_id)
     AND NOT EXISTS (
       SELECT 1 FROM work_order w
       WHERE w.id = NEW.work_order_id AND w.asset_id = NEW.asset_id
         AND w.site_id = NEW.site_id AND w.deleted_at IS NULL AND w.undone_at IS NULL
     ) THEN
    RAISE EXCEPTION 'asset_downtime_link_missing';
  END IF;
  RETURN NEW;
END;
$$;

-- A machine has one open stop. When a second person reports the same stop,
-- their account is kept here under the ID their phone gave it, and the stop
-- itself is `downtime_id`. Never changed once written.
CREATE TABLE stop_observation (
  id uuid PRIMARY KEY,
  site_id uuid NOT NULL REFERENCES site (id),
  asset_id uuid NOT NULL REFERENCES asset (id),
  downtime_id uuid NOT NULL REFERENCES asset_downtime (id),
  work_order_id uuid REFERENCES work_order (id),
  stopped_at timestamptz NOT NULL,
  planned text NOT NULL DEFAULT 'unknown'
    CHECK (planned IN ('planned', 'unplanned', 'unknown')),
  start_uncertain boolean NOT NULL DEFAULT false,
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
CREATE INDEX stop_observation_downtime_idx ON stop_observation (downtime_id);
CREATE INDEX stop_observation_asset_idx ON stop_observation (asset_id);

CREATE FUNCTION hum_stop_observation_rules() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    RAISE EXCEPTION 'stop_observation_fixed';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM asset_downtime d
    WHERE d.id = NEW.downtime_id AND d.asset_id = NEW.asset_id AND d.site_id = NEW.site_id
  ) THEN
    RAISE EXCEPTION 'asset_downtime_link_missing';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER hum_a_stop_observation_rules BEFORE INSERT OR UPDATE ON stop_observation
  FOR EACH ROW EXECUTE FUNCTION hum_stop_observation_rules();
CREATE TRIGGER hum_undone_link BEFORE INSERT OR UPDATE OF asset_id ON stop_observation
  FOR EACH ROW EXECUTE FUNCTION hum_undone_link(
    'asset_id', 'asset', 'asset_downtime_link_missing');
-- 0227 asks each later table that names a work order to refuse an undone one.
CREATE TRIGGER hum_undone_work_order BEFORE INSERT OR UPDATE OF work_order_id ON stop_observation
  FOR EACH ROW EXECUTE FUNCTION hum_undone_work_order('work_order_id');
SELECT hum_attach_record_table('stop_observation');
