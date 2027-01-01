-- When Hum may forget a heartbeat (#1737). 0263 went by when it came, but what
-- decides if one counts is the time its sender gave it: it can count from 5
-- minutes before its `sent_at` until the longest wait an Admin can set, a day,
-- after it. So one that came days ahead was forgotten before its time, and
-- counted as a new one when it was sent again. That held for every answer.

-- A heartbeat is forgotten 2 days after the later of its two times. Its last
-- moment to count is then a day past, which leaves a day for clocks that differ.
-- One from far ahead stays until then. `now()` moves and not the times, which
-- can be too late to add to.
CREATE INDEX machine_heartbeat_sent_memory_idx
  ON machine_heartbeat_sent (feed_id, greatest(sent_at, received_at));
DROP INDEX machine_heartbeat_sent_received_idx;

CREATE OR REPLACE FUNCTION hum_prune_machine_heartbeats(feed uuid)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$
  DELETE FROM machine_heartbeat_sent
  WHERE feed_id = feed AND greatest(sent_at, received_at) <= now() - interval '2 days';
$$;
