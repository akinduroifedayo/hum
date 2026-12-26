-- Status moves have their own grant. The existing proposal trigger checks
-- the linked order's site and prevents later changes to the link.
ALTER TABLE agent_grant
  DROP CONSTRAINT agent_grant_action_check,
  ADD CONSTRAINT agent_grant_action_check CHECK (action IN ('planWorkOrders',
    'editWorkOrders', 'overridePriority', 'editAssetsAndLocations',
    'triageRequests', 'recordMeterReading', 'commentOnWorkOrders',
    'moveWorkOrderStatus'));

ALTER TABLE agent_proposal
  DROP CONSTRAINT agent_proposal_kind_check,
  ADD CONSTRAINT agent_proposal_kind_check CHECK (kind IN ('create', 'change',
    'priority', 'asset_create', 'asset_change', 'location_create',
    'location_change', 'triage', 'meter_reading', 'comment', 'comment_edit',
    'status_move')),
  ADD CONSTRAINT agent_proposal_status_move CHECK (kind <> 'status_move' OR
    (work_order_id IS NOT NULL AND asset_id IS NULL AND location_id IS NULL
     AND request_id IS NULL AND meter_id IS NULL AND comment_id IS NULL));
