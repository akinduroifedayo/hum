-- What a person decided about a rule Hum's AI drafted from their words (#1505,
-- Automation rule 11, AI rule 6). A draft nobody decides leaves no row. One
-- draft has one decision, so a decision sent twice lands once. The words typed,
-- the provider's answer and the draft's proof are never kept.
CREATE TABLE automation_rule_draft_decision (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  draft_id uuid NOT NULL UNIQUE,
  site_id uuid NOT NULL REFERENCES site (id),
  person_id uuid NOT NULL REFERENCES person (id),
  decision text NOT NULL CHECK (decision IN ('accepted', 'edited', 'rejected')),
  -- The parts of the draft the person set or changed.
  edited text[] NOT NULL DEFAULT '{}'
    CHECK (edited <@ ARRAY['name', 'event', 'conditions', 'actions']),
  -- The rule it made, which may have changed or been removed since.
  rule_id uuid UNIQUE REFERENCES automation_rule (id),
  -- What Hum drafted, in the shapes of automation_rule. Null: it drafted none.
  drafted_name text,
  drafted_event text,
  drafted_conditions jsonb CHECK (jsonb_typeof(drafted_conditions) = 'array'),
  drafted_actions jsonb CHECK (jsonb_typeof(drafted_actions) = 'array'),
  -- What it left to the person: { field, kind, reason }, never their words.
  unsettled jsonb NOT NULL CHECK (jsonb_typeof(unsettled) = 'array'),
  version integer NOT NULL DEFAULT 1,
  field_versions jsonb NOT NULL DEFAULT '{}'::jsonb,
  sync_seq bigint NOT NULL DEFAULT 0,
  sync_txid xid8 NOT NULL DEFAULT pg_current_xact_id(),
  deleted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by text NOT NULL DEFAULT '',
  CONSTRAINT automation_rule_draft_decision_rule
    CHECK ((decision = 'rejected') = (rule_id IS NULL)),
  CONSTRAINT automation_rule_draft_decision_edited
    CHECK ((decision = 'edited') = (cardinality(edited) > 0))
);
-- How often drafts are kept, over the last days.
CREATE INDEX automation_rule_draft_decision_site_idx
  ON automation_rule_draft_decision (site_id, created_at);
SELECT hum_attach_record_table('automation_rule_draft_decision');
