-- Preventive coverage exceptions (#1709): a Supervisor's reason for leaving a
-- machine with no PM or route stop. It changes no PM and no count of machines;
-- `pmCoverage` reads it only to tell an explained gap from an unexplained one.
-- One stands for a machine at a time. Withdrawing it is `deleted_at`, so the
-- audit trail keeps every reason with who gave it.
CREATE TABLE pm_coverage_exception (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  site_id uuid NOT NULL REFERENCES site (id),
  asset_id uuid NOT NULL REFERENCES asset (id),
  reason text NOT NULL CHECK (
    reason = btrim(reason,
      U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF')
    AND length(reason) BETWEEN 1 AND 500
  ),
  -- Who last gave the reason, by their name then, and when.
  reason_by_name text NOT NULL,
  reason_at timestamptz NOT NULL,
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
CREATE UNIQUE INDEX pm_coverage_exception_once ON pm_coverage_exception (asset_id)
  WHERE deleted_at IS NULL;
CREATE INDEX pm_coverage_exception_site ON pm_coverage_exception (site_id)
  WHERE deleted_at IS NULL;

-- An exception stays with its machine, and the machine is at its site.
CREATE FUNCTION hum_pm_coverage_exception_rules() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND (NEW.site_id, NEW.asset_id)
     IS DISTINCT FROM (OLD.site_id, OLD.asset_id) THEN
    RAISE EXCEPTION 'pm_coverage_exception_fixed';
  END IF;
  IF TG_OP = 'INSERT' AND NOT EXISTS (
       SELECT 1 FROM asset a WHERE a.id = NEW.asset_id AND a.site_id = NEW.site_id) THEN
    RAISE EXCEPTION 'pm_coverage_exception_other_site';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER hum_a_pm_coverage_exception_rules
  BEFORE INSERT OR UPDATE ON pm_coverage_exception
  FOR EACH ROW EXECUTE FUNCTION hum_pm_coverage_exception_rules();

SELECT hum_attach_record_table('pm_coverage_exception');

CREATE TRIGGER hum_undone_link
  BEFORE INSERT OR UPDATE OF asset_id ON pm_coverage_exception
  FOR EACH ROW EXECUTE FUNCTION hum_undone_link(
    'asset_id', 'asset', 'pm_coverage_exception_asset_missing');
