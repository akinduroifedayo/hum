-- A person's own formulas (#1275). Private like their reports, so the table
-- stays out of SYNC_REGISTRY and out of the tables the site's audit trail
-- lists. A formula belongs to the company, as a template does: its owner uses
-- it at any site they can read. A report embeds a copy and never points here.
CREATE TABLE report_formula (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organisation_id uuid NOT NULL REFERENCES organisation (id),
  person_id uuid NOT NULL REFERENCES person (id),
  name text NOT NULL
    CHECK (name = btrim(name) AND char_length(name) BETWEEN 1 AND 80),
  description text CHECK (char_length(description) BETWEEN 1 AND 500),
  formula jsonb NOT NULL CHECK (jsonb_typeof(formula) = 'object'),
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
CREATE UNIQUE INDEX report_formula_name_once
  ON report_formula (organisation_id, person_id, lower(name))
  WHERE deleted_at IS NULL;

CREATE TRIGGER hum_a_report_rules BEFORE INSERT OR UPDATE ON report_formula
  FOR EACH ROW EXECUTE FUNCTION hum_report_rules();

SELECT hum_attach_record_table('report_formula');
