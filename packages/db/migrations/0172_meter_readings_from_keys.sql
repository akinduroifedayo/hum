-- Agents and integrations record meter readings (#1472): a proposal a person
-- confirms, or a reading saved at once under its own grant. No grant given
-- before this covers it. The proposal links the meter and its asset, and the
-- reading a confirm makes has the proposal's id.

ALTER TABLE meter_reading
  DROP CONSTRAINT meter_reading_source_check,
  ADD CONSTRAINT meter_reading_source_check CHECK (source IN ('typed',
    'scanned', 'route_checkpoint', 'sensor', 'api'));

ALTER TABLE agent_grant
  DROP CONSTRAINT agent_grant_action_check,
  ADD CONSTRAINT agent_grant_action_check CHECK (action IN ('planWorkOrders',
    'editWorkOrders', 'overridePriority', 'editAssetsAndLocations',
    'triageRequests', 'recordMeterReading'));

ALTER TABLE agent_proposal
  DROP CONSTRAINT agent_proposal_kind_check,
  ADD CONSTRAINT agent_proposal_kind_check CHECK (kind IN ('create', 'change',
    'priority', 'asset_create', 'asset_change', 'location_create',
    'location_change', 'triage', 'meter_reading')),
  ADD COLUMN meter_id uuid REFERENCES meter (id),
  -- Why a confirmed proposal went back to waiting when its Undo closed: a
  -- code the screens put in words. Cleared by the next decision.
  ADD COLUMN returned_as text CHECK (returned_as IS NULL OR
    (returned_as ~ '^[a-z_]{1,64}$' AND status = 'waiting' AND pending IS NULL)),
  -- `agent_proposal_work_order` says which record each kind before this links.
  ADD CONSTRAINT agent_proposal_meter CHECK (CASE kind
    WHEN 'meter_reading' THEN meter_id IS NOT NULL AND asset_id IS NOT NULL
      AND work_order_id IS NULL AND location_id IS NULL AND request_id IS NULL
    ELSE meter_id IS NULL
  END);

-- As 0091, and the meter is set once and on the proposal's asset.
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
       OR NEW.request_id IS DISTINCT FROM OLD.request_id
       OR NEW.meter_id IS DISTINCT FROM OLD.meter_id THEN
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
  IF NEW.meter_id IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM meter m
       WHERE m.id = NEW.meter_id AND m.site_id = NEW.site_id
         AND m.asset_id = NEW.asset_id) THEN
    RAISE EXCEPTION 'agent_proposal_wrong_site';
  END IF;
  IF NEW.deleted_at IS NOT NULL THEN
    RAISE EXCEPTION 'agent_proposal_kept';
  END IF;
  RETURN NEW;
END;
$$;
