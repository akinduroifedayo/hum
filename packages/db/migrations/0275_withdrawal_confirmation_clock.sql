-- Extend the existing database-clock stamp to reviewed withdrawals (#1803).
-- A withdrawal decision restored from 0274 may have no stamp.
ALTER TABLE agent_proposal
  DROP CONSTRAINT agent_proposal_confirm_reached,
  ADD CONSTRAINT agent_proposal_confirm_reached CHECK (
    CASE WHEN kind = 'comment_withdraw'
      THEN confirm_reached_at IS NULL OR decision IS NOT NULL
      ELSE (confirm_reached_at IS NOT NULL) = (kind = 'comment_edit' AND decision IS NOT NULL)
    END);

CREATE OR REPLACE FUNCTION hum_agent_proposal_comment() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.comment_id IS NOT NULL AND NOT EXISTS (
         SELECT 1 FROM comment c
         WHERE c.id = NEW.comment_id AND c.work_order_id = NEW.work_order_id
           AND c.created_by = NEW.agent_id::text) THEN
      RAISE EXCEPTION 'comment_not_author';
    END IF;
    NEW.confirm_reached_at := NULL;
    RETURN NEW;
  END IF;
  IF NEW.comment_id IS DISTINCT FROM OLD.comment_id THEN
    RAISE EXCEPTION 'agent_proposal_fixed';
  END IF;
  IF NEW.kind NOT IN ('comment_edit', 'comment_withdraw') OR NEW.decision IS NULL THEN
    NEW.confirm_reached_at := NULL;
  ELSIF NEW.pending = 'confirm' AND OLD.pending IS DISTINCT FROM 'confirm' THEN
    NEW.confirm_reached_at := clock_timestamp();
    IF NOT EXISTS (
         SELECT 1 FROM comment c WHERE c.id = NEW.comment_id
           AND NEW.confirm_reached_at <= c.created_at + interval '15 minutes') THEN
      RAISE EXCEPTION 'comment_edit_window';
    END IF;
  ELSIF (NEW.confirm_reached_at, NEW.decision, NEW.decided_by, NEW.decided_at)
        IS DISTINCT FROM
        (OLD.confirm_reached_at, OLD.decision, OLD.decided_by, OLD.decided_at) THEN
    RAISE EXCEPTION 'agent_proposal_fixed';
  END IF;
  RETURN NEW;
END;
$$;
