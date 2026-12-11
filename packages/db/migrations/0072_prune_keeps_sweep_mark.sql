-- #769: each site's last due-work sweep mark (`work_due_sweep`, one row per
-- site) is state, not a notification: the 90-day prune keeps it and leaves
-- it out of its count.
CREATE OR REPLACE FUNCTION hum_prune_notifications()
RETURNS TABLE (notifications integer, events integer)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  cutoff timestamptz := now() - interval '90 days';
BEGIN
  DELETE FROM notification WHERE last_event_at < cutoff;
  GET DIAGNOSTICS notifications = ROW_COUNT;
  DELETE FROM hum_event WHERE created_at < cutoff AND kind <> 'work_due_sweep';
  GET DIAGNOSTICS events = ROW_COUNT;
  DELETE FROM mail_delivery WHERE created_at < cutoff;
  RETURN NEXT;
END;
$$;
