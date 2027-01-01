-- A close-out draft nobody may see lets go of Close (#1800). With AI or
-- Structured close-out off at its site, or once its work was Closed by hand
-- without it, an undecided draft is hidden, and nobody could confirm or
-- dismiss what 0045 makes Close wait for. Whether AI is on is the server's
-- to say, as in 0044, so it names the one work order whose draft it found
-- hidden (`hum.closeout_draft_hidden`) while it closes it. The draft stays as
-- it was: ready, with no decision. Everything else Close waits for is as
-- before.
CREATE OR REPLACE FUNCTION hum_closeout_refusal(w work_order) RETURNS text
LANGUAGE plpgsql STABLE AS $$
DECLARE
  refusal text := hum_closeout_fields_refusal(w);
BEGIN
  IF refusal IS NOT NULL THEN
    RETURN refusal;
  END IF;
  IF coalesce(current_setting('hum.closeout_draft_hidden', true), '') <> w.id::text
     AND EXISTS (
       SELECT 1 FROM closeout_draft d
       WHERE d.id = w.id AND d.state IN ('drafting', 'ready')) THEN
    RETURN 'work_order_closeout_unconfirmed';
  END IF;
  RETURN NULL;
END;
$$;

-- Each pull asks which of a site's undecided drafts are hidden.
CREATE INDEX closeout_draft_open_idx ON closeout_draft (site_id)
  WHERE state IN ('drafting', 'ready');
