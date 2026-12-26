-- 0173 and 0174 each replaced the lists from 0172. Keep both extensions.
-- The per-kind link checks and triggers from those migrations still apply.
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
    'status_move'));
