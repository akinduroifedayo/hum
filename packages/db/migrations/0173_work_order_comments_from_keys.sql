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
  -- An edit nobody can confirm any more says what stopped it: the last four
  -- are a confirm made in time that could not be saved after the 15 minutes.
  ADD CONSTRAINT agent_proposal_closed_as_check CHECK (closed_as IN ('closed',
    'cancelled', 'retired', 'request_decided', 'comment_withdrawn',
    'comment_edit_window', 'comment_changed', 'role_refused',
    'mention_refused', 'not_saved')),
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

-- When a confirm of an edit reached Hum, by this database's clock: it must be
-- inside the comment's 15 minutes (Comments rule 6), though Undo may save the
-- edit after them.
ALTER TABLE agent_proposal
  ADD COLUMN confirm_reached_at timestamptz,
  ADD CONSTRAINT agent_proposal_confirm_reached CHECK (
    (confirm_reached_at IS NOT NULL) = (kind = 'comment_edit' AND decision IS NOT NULL));

-- An edit is of the program's own comment, on the proposal's work order, and
-- which comment it is never changes. Its confirm is stamped here, whatever the
-- writer sent, and what was decided stands until Undo or a return clears it
-- all. The comment is read without a lock: its times never change, and
-- whoever locks both takes the proposal first.
-- `hum_a_agent_proposal_rules` keeps the rest.
CREATE FUNCTION hum_agent_proposal_comment() RETURNS trigger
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
  IF NEW.kind <> 'comment_edit' OR NEW.decision IS NULL THEN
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
CREATE TRIGGER hum_agent_proposal_comment
  BEFORE INSERT OR UPDATE ON agent_proposal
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

-- As 0056, with one change: an edit may be saved after the 15 minutes when it
-- is a program's own, and the proposal it was made from shows that a person
-- confirmed these very words, over the latest version, inside them. The
-- proposal is read without a lock, since a withdrawal locks proposals before
-- the comment; the save that writes the edit already holds it.
CREATE OR REPLACE FUNCTION hum_comment_version_rules() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  actor text := hum_current_actor();
  noted comment%ROWTYPE;
BEGIN
  IF NOT hum_actor_is_person(actor) THEN
    RAISE EXCEPTION 'comment_needs_person';
  END IF;
  SELECT * INTO noted FROM comment WHERE id = NEW.comment_id FOR UPDATE;
  IF NOT FOUND OR noted.site_id <> NEW.site_id THEN
    RAISE EXCEPTION 'comment_record_missing';
  END IF;
  IF noted.created_by <> actor THEN
    RAISE EXCEPTION 'comment_not_author';
  END IF;
  IF EXISTS (SELECT 1 FROM comment_version v
             WHERE v.comment_id = NEW.comment_id AND v.kind = 'withdraw') THEN
    RAISE EXCEPTION 'comment_withdrawn';
  END IF;
  NEW.number := coalesce(
    (SELECT max(v.number) FROM comment_version v WHERE v.comment_id = NEW.comment_id), 0) + 1;
  IF NEW.kind = 'post' AND NEW.number <> 1 THEN
    RAISE EXCEPTION 'comment_post_twice';
  END IF;
  IF NEW.kind <> 'post' AND NEW.number = 1 THEN
    RAISE EXCEPTION 'comment_post_missing';
  END IF;
  IF NEW.kind = 'edit' AND clock_timestamp() > noted.created_at + interval '15 minutes'
     AND NOT EXISTS (
       SELECT 1 FROM agent_proposal p
       WHERE p.id = NEW.id AND p.kind = 'comment_edit'
         AND p.status = 'waiting' AND p.pending = 'confirm'
         AND p.site_id = NEW.site_id AND p.comment_id = NEW.comment_id
         AND p.agent_id::text = actor AND NOT hum_is_agent(p.decided_by::text)
         AND p.confirm_reached_at <= noted.created_at + interval '15 minutes'
         AND p.decision #> '{versions,comment}' = to_jsonb(NEW.number - 1)
         AND p.decision -> 'values' = p.proposed
         AND p.proposed = jsonb_build_object('comment', NEW.body, 'mentions', NEW.mentions)) THEN
    RAISE EXCEPTION 'comment_edit_window';
  END IF;
  NEW.author_name := hum_actor_name(actor);
  NEW.created_at := clock_timestamp();
  NEW.made_at := least(coalesce(NEW.made_at, NEW.created_at), NEW.created_at);
  RETURN NEW;
END;
$$;
