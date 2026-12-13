-- Agent proposals (#572; AI rules 2, 3, 6 and 7, Foundation rule 14). An
-- outside agent's write to a work order waits here until a person who could
-- make the same change confirms it, edits then confirms it, or rejects it
-- with a reason. The work order is unchanged until then. A decision is
-- recorded first (`pending`) and written when its 10-second Undo closes; a
-- confirmed create has no Undo and is written at once. Never synced.
--
-- `proposed` holds the agent's values by field; `base` and `base_versions`
-- the work order's values and field versions when it proposed, so a later
-- change shows as stale. `decision` holds the decider's values and outcome
-- per field and the versions they decided on; `saved_versions` the work
-- order's field versions once written, for "Proposed by … · confirmed by …".
CREATE TABLE agent_proposal (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  site_id uuid NOT NULL REFERENCES site (id),
  agent_id uuid NOT NULL REFERENCES agent (id),
  agent_key_id uuid NOT NULL REFERENCES agent_key (id),
  acting_role text NOT NULL CHECK (acting_role IN ('Requester', 'Viewer',
    'Technician', 'Team lead', 'Planner', 'Storekeeper', 'Supervisor',
    'Manager', 'Admin')),
  acting_company boolean NOT NULL,
  kind text NOT NULL CHECK (kind IN ('create', 'change', 'priority')),
  work_order_id uuid REFERENCES work_order (id),
  proposed jsonb NOT NULL CHECK (jsonb_typeof(proposed) = 'object'),
  base jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(base) = 'object'),
  base_versions jsonb NOT NULL DEFAULT '{}'::jsonb
    CHECK (jsonb_typeof(base_versions) = 'object'),
  reason text NOT NULL CHECK (
    reason = btrim(reason) AND char_length(reason) BETWEEN 1 AND 500),
  sources jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(sources) = 'array'),
  status text NOT NULL DEFAULT 'waiting'
    CHECK (status IN ('waiting', 'confirmed', 'rejected', 'closed')),
  pending text CHECK (pending IN ('confirm', 'reject')),
  decided_by uuid REFERENCES person (id),
  decided_at timestamptz,
  decision jsonb CHECK (decision IS NULL OR jsonb_typeof(decision) = 'object'),
  decision_reason text CHECK (decision_reason IS NULL OR (
    decision_reason = btrim(decision_reason)
    AND char_length(decision_reason) BETWEEN 1 AND 500)),
  closed_as text CHECK (closed_as IN ('closed', 'cancelled')),
  undo_until timestamptz,
  undo_held_until timestamptz,
  saved_versions jsonb,
  version integer NOT NULL DEFAULT 1,
  field_versions jsonb NOT NULL DEFAULT '{}'::jsonb,
  sync_seq bigint NOT NULL DEFAULT 0,
  sync_txid xid8 NOT NULL DEFAULT pg_current_xact_id(),
  deleted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by text NOT NULL DEFAULT '',
  -- A create has no work order until it is confirmed; every other kind has one.
  CONSTRAINT agent_proposal_work_order CHECK (
    (work_order_id IS NULL) = (kind = 'create' AND status <> 'confirmed')),
  CONSTRAINT agent_proposal_pending CHECK (
    pending IS NULL OR status = 'waiting'),
  CONSTRAINT agent_proposal_decided CHECK (
    (decided_by IS NULL) = (decided_at IS NULL)
    AND (decided_by IS NULL) = (status = 'waiting' AND pending IS NULL)),
  CONSTRAINT agent_proposal_decision CHECK (
    (decision IS NOT NULL) = (pending IS NOT DISTINCT FROM 'confirm' OR status = 'confirmed')),
  CONSTRAINT agent_proposal_reject_reason CHECK (
    (decision_reason IS NOT NULL) = (pending IS NOT DISTINCT FROM 'reject' OR status = 'rejected')),
  CONSTRAINT agent_proposal_closed_as CHECK (
    (closed_as IS NOT NULL) = (status = 'closed')),
  CONSTRAINT agent_proposal_undo CHECK (
    (pending IS NULL) = (undo_until IS NULL)
    AND (undo_held_until IS NULL OR undo_until IS NOT NULL)),
  CONSTRAINT agent_proposal_saved CHECK (
    saved_versions IS NULL OR status = 'confirmed')
);
CREATE INDEX agent_proposal_site_status_idx ON agent_proposal (site_id, status);
CREATE INDEX agent_proposal_work_order_idx ON agent_proposal (work_order_id);
CREATE INDEX agent_proposal_agent_idx ON agent_proposal (agent_id, created_at);
CREATE INDEX agent_proposal_undo_idx ON agent_proposal (undo_until)
  WHERE undo_until IS NOT NULL;

-- Only an agent makes a proposal, as itself, with one of its own keys, on a
-- work order of the proposal's site. What it proposed never changes. A
-- create's work order is set once, when it is confirmed. A final proposal
-- (confirmed, rejected or closed) stays as decided, and none is removed.
CREATE FUNCTION hum_agent_proposal_rules() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.agent_id::text IS DISTINCT FROM hum_current_actor()
       OR NOT hum_is_agent(NEW.agent_id::text) THEN
      RAISE EXCEPTION 'agent_proposal_not_agent';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM agent_key k
                   WHERE k.id = NEW.agent_key_id AND k.agent_id = NEW.agent_id) THEN
      RAISE EXCEPTION 'agent_proposal_not_agent';
    END IF;
    IF NEW.status <> 'waiting' OR NEW.pending IS NOT NULL THEN
      RAISE EXCEPTION 'agent_proposal_starts_waiting';
    END IF;
  ELSE
    IF (NEW.site_id, NEW.agent_id, NEW.agent_key_id, NEW.acting_role,
        NEW.acting_company, NEW.kind, NEW.proposed, NEW.base,
        NEW.base_versions, NEW.reason, NEW.sources)
       IS DISTINCT FROM (OLD.site_id, OLD.agent_id, OLD.agent_key_id,
        OLD.acting_role, OLD.acting_company, OLD.kind, OLD.proposed, OLD.base,
        OLD.base_versions, OLD.reason, OLD.sources)
       OR (OLD.work_order_id IS NOT NULL
           AND NEW.work_order_id IS DISTINCT FROM OLD.work_order_id) THEN
      RAISE EXCEPTION 'agent_proposal_fixed';
    END IF;
    IF OLD.status <> 'waiting' THEN
      RAISE EXCEPTION 'agent_proposal_decided';
    END IF;
  END IF;
  IF NEW.work_order_id IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM work_order w
       WHERE w.id = NEW.work_order_id AND w.site_id = NEW.site_id) THEN
    RAISE EXCEPTION 'agent_proposal_wrong_site';
  END IF;
  IF NEW.deleted_at IS NOT NULL THEN
    RAISE EXCEPTION 'agent_proposal_kept';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER hum_a_agent_proposal_rules BEFORE INSERT OR UPDATE ON agent_proposal
  FOR EACH ROW EXECUTE FUNCTION hum_agent_proposal_rules();
SELECT hum_attach_record_table('agent_proposal');

-- Holding and releasing Undo moves only its clock, so it writes no entry.
CREATE OR REPLACE FUNCTION hum_quiet_columns(table_name text) RETURNS text[]
LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE table_name
    WHEN 'auth_session' THEN ARRAY['last_seen_at']
    WHEN 'sync_conflict' THEN ARRAY['undo_until', 'undo_held_until']
    WHEN 'media_part' THEN ARRAY['data']
    WHEN 'agent_key' THEN ARRAY['last_used_at', 'window_started_at', 'window_calls']
    WHEN 'agent_proposal' THEN ARRAY['undo_until', 'undo_held_until']
    ELSE ARRAY[]::text[]
  END
$$;
