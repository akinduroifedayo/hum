-- Allow the shared proposal flow to hold an outside comment withdrawal (#1803).
-- The site policy selecting this path is off by default.
ALTER TABLE agent_proposal
  DROP CONSTRAINT agent_proposal_kind_check,
  ADD CONSTRAINT agent_proposal_kind_check CHECK (kind IN ('create', 'change',
    'priority', 'asset_create', 'asset_change', 'location_create',
    'location_change', 'triage', 'meter_reading', 'comment', 'comment_edit',
    'status_move', 'request_create', 'comment_withdraw')),
  DROP CONSTRAINT agent_proposal_comment,
  ADD CONSTRAINT agent_proposal_comment CHECK (
    CASE
      WHEN kind = 'comment' THEN comment_id IS NULL AND work_order_id IS NOT NULL
        AND asset_id IS NULL AND location_id IS NULL AND request_id IS NULL
      WHEN kind IN ('comment_edit', 'comment_withdraw') THEN
        comment_id IS NOT NULL AND work_order_id IS NOT NULL
        AND asset_id IS NULL AND location_id IS NULL AND request_id IS NULL
      ELSE comment_id IS NULL
    END);
