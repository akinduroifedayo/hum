-- Agents and integrations comment on work orders (#1473, Comments rule 10):
-- a new comment, or an edit of their own, is a proposal a person confirms or
-- is posted at once under its own grant. No grant given before this covers it.
-- The comment or version a confirm makes has the proposal's id, and an edit
-- links the comment it changes.

ALTER TABLE agent_grant
  DROP CONSTRAINT agent_grant_action_check,
  ADD CONSTRAINT agent_grant_action_check CHECK (action IN ('planWorkOrders',
    'editWorkOrders', 'overridePriority', 'editAssetsAndLocations',
    'triageRequests', 'recordMeterReading', 'commentOnWorkOrders'));

ALTER TABLE agent_proposal
  DROP CONSTRAINT agent_proposal_kind_check,
  ADD CONSTRAINT agent_proposal_kind_check CHECK (kind IN ('create', 'change',
    'priority', 'asset_create', 'asset_change', 'location_create',
    'location_change', 'triage', 'meter_reading', 'comment', 'comment_edit')),
  DROP CONSTRAINT agent_proposal_closed_as_check,
  ADD CONSTRAINT agent_proposal_closed_as_check CHECK (closed_as IN ('closed',
    'cancelled', 'retired', 'request_decided', 'comment_withdrawn',
    'comment_edit_window')),
  ADD COLUMN comment_id uuid REFERENCES comment (id),
  -- `agent_proposal_work_order` says which record each kind before this links.
  ADD CONSTRAINT agent_proposal_comment CHECK (CASE kind
    WHEN 'comment' THEN comment_id IS NULL AND work_order_id IS NOT NULL
      AND asset_id IS NULL AND location_id IS NULL AND request_id IS NULL
    WHEN 'comment_edit' THEN comment_id IS NOT NULL AND work_order_id IS NOT NULL
      AND asset_id IS NULL AND location_id IS NULL AND request_id IS NULL
    ELSE comment_id IS NULL
  END);
CREATE INDEX agent_proposal_comment_idx ON agent_proposal (comment_id)
  WHERE comment_id IS NOT NULL;

-- An edit is of the program's own comment, on the proposal's work order, and
-- which comment it is never changes. `hum_a_agent_proposal_rules` keeps the rest.
CREATE FUNCTION hum_agent_proposal_comment() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW.comment_id IS DISTINCT FROM OLD.comment_id THEN
      RAISE EXCEPTION 'agent_proposal_fixed';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW.comment_id IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM comment c
       WHERE c.id = NEW.comment_id AND c.work_order_id = NEW.work_order_id
         AND c.created_by = NEW.agent_id::text) THEN
    RAISE EXCEPTION 'comment_not_author';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER hum_agent_proposal_comment
  BEFORE INSERT OR UPDATE OF comment_id ON agent_proposal
  FOR EACH ROW EXECUTE FUNCTION hum_agent_proposal_comment();

-- An agent or integration comments on work orders only, whatever its grants:
-- never on another record, so never to a requester either.
CREATE FUNCTION hum_comment_program_scope() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.work_order_id IS NULL AND hum_is_agent(hum_current_actor()) THEN
    RAISE EXCEPTION 'comment_needs_person';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER hum_comment_program_scope BEFORE INSERT ON comment
  FOR EACH ROW EXECUTE FUNCTION hum_comment_program_scope();
