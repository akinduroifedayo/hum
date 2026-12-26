-- Approval rules (#1476, Approval rules 1 to 3 and 11): which work needs a yes
-- before it starts, and who gives it. Off at every site until an Admin turns
-- them on. A saved rule changes no work order.
ALTER TABLE site ADD COLUMN approval_rules_on boolean NOT NULL DEFAULT false;

CREATE TABLE approval_rule (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  site_id uuid NOT NULL REFERENCES site (id),
  -- Its place in the site's list from 1: the first rule that matches decides.
  position integer NOT NULL CHECK (position > 0),
  name text NOT NULL CHECK (
    name = btrim(name,
      U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF')
    AND length(name) BETWEEN 1 AND 100
  ),
  enabled boolean NOT NULL DEFAULT true,
  -- Conditions. A null one matches any work, and every other one must match.
  work_type text CHECK (work_type IN ('breakdown', 'corrective',
    'preventive', 'inspection', 'safety', 'improvement')),
  cost_over numeric CHECK (cost_over >= 0 AND cost_over < 10000000000
    AND cost_over = round(cost_over, 2)),
  location_id uuid REFERENCES location (id),
  asset_id uuid REFERENCES asset (id),
  approver_person_id uuid REFERENCES person (id),
  approver_role text CHECK (approver_role IN ('Technician', 'Team lead',
    'Planner', 'Storekeeper', 'Supervisor', 'Manager', 'Admin')),
  backup_person_id uuid NOT NULL REFERENCES person (id),
  forbid_own_request boolean NOT NULL DEFAULT false,
  version integer NOT NULL DEFAULT 1,
  field_versions jsonb NOT NULL DEFAULT '{}'::jsonb,
  sync_seq bigint NOT NULL DEFAULT 0,
  sync_txid xid8 NOT NULL DEFAULT pg_current_xact_id(),
  deleted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by text NOT NULL DEFAULT '',
  CONSTRAINT approval_rule_one_place CHECK (num_nonnulls(location_id, asset_id) <= 1),
  CONSTRAINT approval_rule_one_approver
    CHECK (num_nonnulls(approver_person_id, approver_role) = 1),
  CONSTRAINT approval_rule_other_backup CHECK (backup_person_id <> approver_person_id),
  -- Checked at commit, so a reorder can pass through a shared place.
  CONSTRAINT approval_rule_position_once
    EXCLUDE USING btree (site_id WITH =, position WITH =)
    WHERE (deleted_at IS NULL) DEFERRABLE INITIALLY DEFERRED
);

-- A rule stays at its site, and so does what it names.
CREATE FUNCTION hum_approval_rule_site() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.site_id <> OLD.site_id THEN
    RAISE EXCEPTION 'approval_rule_site_fixed';
  END IF;
  IF EXISTS (SELECT 1 FROM location WHERE id = NEW.location_id AND site_id <> NEW.site_id)
     OR EXISTS (SELECT 1 FROM asset WHERE id = NEW.asset_id AND site_id <> NEW.site_id) THEN
    RAISE EXCEPTION 'approval_rule_place_other_site';
  END IF;
  IF EXISTS (SELECT 1 FROM person p JOIN site s ON s.id = NEW.site_id
             WHERE p.id IN (NEW.approver_person_id, NEW.backup_person_id)
               AND p.organisation_id <> s.organisation_id) THEN
    RAISE EXCEPTION 'approval_rule_person_other_organisation';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER hum_a_approval_rule_site BEFORE INSERT OR UPDATE ON approval_rule
  FOR EACH ROW EXECUTE FUNCTION hum_approval_rule_site();

SELECT hum_attach_record_table('approval_rule');
