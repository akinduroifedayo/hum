-- Bookkeeping for calls made with a key (#1456, API rules 4 and 5): not
-- records, so not audited, never synced, and deleted after their keep time.

-- The first answer to each write, saved with the change it made, so the same
-- request sent again gets that answer and changes nothing. `content_hash` is
-- a hash of the request, which is never stored. With no `status` the request
-- changed nothing and is answered afresh. `actions` and `grants` are what an
-- agent must still hold to be given the answer again.
CREATE TABLE api_request (
  agent_id uuid NOT NULL REFERENCES agent (id),
  request_id text NOT NULL CHECK (length(request_id) BETWEEN 1 AND 128),
  content_hash bytea NOT NULL,
  status smallint,
  headers jsonb NOT NULL DEFAULT '{}'::jsonb,
  body bytea,
  actions text[] NOT NULL DEFAULT '{}',
  grants text[] NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (agent_id, request_id)
);
CREATE INDEX api_request_created ON api_request (created_at);

-- The order a list was in when its first page was read. `items` holds a short
-- hash of each item's identity and nothing else the list said.
CREATE TABLE api_page (
  agent_id uuid NOT NULL REFERENCES agent (id),
  id text NOT NULL,
  list_hash bytea NOT NULL,
  items jsonb NOT NULL,
  used_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (agent_id, id)
);
CREATE INDEX api_page_used ON api_page (used_at);

CREATE FUNCTION hum_prune_api_calls()
RETURNS TABLE (requests integer, pages integer)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  DELETE FROM api_request WHERE created_at < now() - interval '24 hours';
  GET DIAGNOSTICS requests = ROW_COUNT;
  DELETE FROM api_page WHERE used_at < now() - interval '1 hour';
  GET DIAGNOSTICS pages = ROW_COUNT;
  RETURN NEXT;
END;
$$;
