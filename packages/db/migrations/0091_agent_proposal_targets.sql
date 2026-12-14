-- Agent proposals and grants on assets, locations and requests (#575). An
-- agent may now propose to add or edit an asset or location, or to triage a
-- request, and an Admin may grant the two Role table rows those need. The
-- kinds `create`, `change` and `priority` keep meaning a work order. Each
-- new kind links its own record, set once and on the proposal's site; a
-- create links it only once confirmed. A triage approve links the work order
-- it made once confirmed.

ALTER TABLE agent_proposal
  DROP CONSTRAINT agent_proposal_kind_check,
  ADD CONSTRAINT agent_proposal_kind_check CHECK (kind IN ('create', 'change',
    'priority', 'asset_create', 'asset_change', 'location_create',
    'location_change', 'triage')),
  DROP CONSTRAINT agent_proposal_closed_as_check,
  ADD CONSTRAINT agent_proposal_closed_as_check CHECK (closed_as IN ('closed',
    'cancelled', 'retired', 'request_decided')),
  ADD COLUMN asset_id uuid REFERENCES asset (id),
  ADD COLUMN location_id uuid REFERENCES location (id),
  ADD COLUMN request_id uuid REFERENCES request (id),
  DROP CONSTRAINT agent_proposal_work_order,
  -- Which record each kind links: a create none until confirmed, then
  -- exactly its own; a change always its own; a triage always its request,
  -- and the work order only once a confirmed approve made it.
  ADD CONSTRAINT agent_proposal_work_order CHECK (CASE kind
    WHEN 'create' THEN (work_order_id IS NULL) = (status <> 'confirmed')
      AND asset_id IS NULL AND location_id IS NULL AND request_id IS NULL
    WHEN 'change' THEN work_order_id IS NOT NULL
      AND asset_id IS NULL AND location_id IS NULL AND request_id IS NULL
    WHEN 'priority' THEN work_order_id IS NOT NULL
      AND asset_id IS NULL AND location_id IS NULL AND request_id IS NULL
    WHEN 'asset_create' THEN (asset_id IS NULL) = (status <> 'confirmed')
      AND work_order_id IS NULL AND location_id IS NULL AND request_id IS NULL
    WHEN 'asset_change' THEN asset_id IS NOT NULL
      AND work_order_id IS NULL AND location_id IS NULL AND request_id IS NULL
    WHEN 'location_create' THEN (location_id IS NULL) = (status <> 'confirmed')
      AND work_order_id IS NULL AND asset_id IS NULL AND request_id IS NULL
    WHEN 'location_change' THEN location_id IS NOT NULL
      AND work_order_id IS NULL AND asset_id IS NULL AND request_id IS NULL
    WHEN 'triage' THEN request_id IS NOT NULL
      AND asset_id IS NULL AND location_id IS NULL
      AND (work_order_id IS NOT NULL)
        = (status = 'confirmed' AND proposed ->> 'decision' = 'approve')
  END);
CREATE INDEX agent_proposal_asset_idx ON agent_proposal (asset_id)
  WHERE asset_id IS NOT NULL;
CREATE INDEX agent_proposal_location_idx ON agent_proposal (location_id)
  WHERE location_id IS NOT NULL;
CREATE INDEX agent_proposal_request_idx ON agent_proposal (request_id)
  WHERE request_id IS NOT NULL;

-- As 0087, and each linked record is set once and on the proposal's site.
CREATE OR REPLACE FUNCTION hum_agent_proposal_rules() RETURNS trigger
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
           AND NEW.work_order_id IS DISTINCT FROM OLD.work_order_id)
       OR (OLD.asset_id IS NOT NULL
           AND NEW.asset_id IS DISTINCT FROM OLD.asset_id)
       OR (OLD.location_id IS NOT NULL
           AND NEW.location_id IS DISTINCT FROM OLD.location_id)
       OR NEW.request_id IS DISTINCT FROM OLD.request_id THEN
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
  IF NEW.asset_id IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM asset a
       WHERE a.id = NEW.asset_id AND a.site_id = NEW.site_id) THEN
    RAISE EXCEPTION 'agent_proposal_wrong_site';
  END IF;
  IF NEW.location_id IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM location l
       WHERE l.id = NEW.location_id AND l.site_id = NEW.site_id) THEN
    RAISE EXCEPTION 'agent_proposal_wrong_site';
  END IF;
  IF NEW.request_id IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM request r
       WHERE r.id = NEW.request_id AND r.site_id = NEW.site_id) THEN
    RAISE EXCEPTION 'agent_proposal_wrong_site';
  END IF;
  IF NEW.deleted_at IS NOT NULL THEN
    RAISE EXCEPTION 'agent_proposal_kept';
  END IF;
  RETURN NEW;
END;
$$;

ALTER TABLE agent_grant
  DROP CONSTRAINT agent_grant_action_check,
  ADD CONSTRAINT agent_grant_action_check CHECK (action IN ('planWorkOrders',
    'editWorkOrders', 'overridePriority', 'editAssetsAndLocations',
    'triageRequests'));
