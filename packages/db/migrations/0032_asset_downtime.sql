CREATE TABLE asset_downtime (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  site_id uuid NOT NULL REFERENCES site (id),
  asset_id uuid NOT NULL REFERENCES asset (id),
  work_order_id uuid NOT NULL REFERENCES work_order (id),
  stopped_at timestamptz NOT NULL,
  restarted_at timestamptz,
  correction_reason text CHECK (correction_reason IS NULL OR length(correction_reason) BETWEEN 1 AND 500),
  version integer NOT NULL DEFAULT 1,
  field_versions jsonb NOT NULL DEFAULT '{}'::jsonb,
  sync_seq bigint NOT NULL DEFAULT 0,
  sync_txid xid8 NOT NULL DEFAULT pg_current_xact_id(),
  deleted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by text NOT NULL DEFAULT '',
  CONSTRAINT asset_downtime_ordered_times CHECK (
    restarted_at IS NULL OR restarted_at > stopped_at
  )
);

CREATE UNIQUE INDEX asset_downtime_one_open ON asset_downtime (asset_id)
  WHERE restarted_at IS NULL;
CREATE INDEX asset_downtime_site_sync_idx ON asset_downtime (site_id, sync_seq);
CREATE INDEX asset_downtime_asset_history_idx ON asset_downtime (asset_id, stopped_at DESC);
CREATE INDEX asset_downtime_work_order_idx ON asset_downtime (work_order_id);

CREATE FUNCTION hum_asset_downtime_rules() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF (NEW.site_id, NEW.asset_id, NEW.work_order_id, NEW.deleted_at)
       IS DISTINCT FROM (OLD.site_id, OLD.asset_id, OLD.work_order_id, OLD.deleted_at) THEN
      RAISE EXCEPTION 'asset_downtime_link_fixed';
    END IF;
  ELSIF NOT EXISTS (
    SELECT 1 FROM work_order w JOIN asset a ON a.id = NEW.asset_id
    WHERE w.id = NEW.work_order_id AND w.asset_id = NEW.asset_id
      AND w.site_id = NEW.site_id AND a.site_id = NEW.site_id
      AND w.deleted_at IS NULL AND a.deleted_at IS NULL
  ) THEN
    RAISE EXCEPTION 'asset_downtime_link_missing';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER hum_a_asset_downtime_rules BEFORE INSERT OR UPDATE ON asset_downtime
  FOR EACH ROW EXECUTE FUNCTION hum_asset_downtime_rules();
SELECT hum_attach_record_table('asset_downtime');
