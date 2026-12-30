-- Runs of automation rules (#1494; Automation rules 5, 6 and 10).

-- One rule's one run for one event. The unique key is what makes it one, however
-- often the event is delivered. Rows outlast their events, which go after 90
-- days, so event_id refers to nothing.
CREATE TABLE automation_rule_run (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  site_id uuid NOT NULL REFERENCES site (id),
  rule_id uuid NOT NULL REFERENCES automation_rule (id),
  rule_version integer NOT NULL CHECK (rule_version > 0),
  event_id uuid NOT NULL,
  event text NOT NULL,
  record_table text NOT NULL,
  record_id uuid NOT NULL,
  -- What its actions did, in their order. One with nothing to do adds nothing,
  -- and who was or wasn't told is never here.
  did jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(did) = 'array'),
  version integer NOT NULL DEFAULT 1,
  field_versions jsonb NOT NULL DEFAULT '{}'::jsonb,
  sync_seq bigint NOT NULL DEFAULT 0,
  sync_txid xid8 NOT NULL DEFAULT pg_current_xact_id(),
  deleted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by text NOT NULL DEFAULT '',
  UNIQUE (rule_id, event_id)
);
-- One rule's runs in the last hour (Automation rule 9).
CREATE INDEX automation_rule_run_lately ON automation_rule_run (rule_id, created_at);
SELECT hum_attach_record_table('automation_rule_run');

-- The engine's reader is added with the loop that runs it, not here. Events
-- would wait unread until then, and rules on by then would run for old ones.
