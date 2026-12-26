-- pg_restore loads rows with an empty search_path and runs every CHECK as it
-- does. These are the functions behind a CHECK that call another of Hum's
-- functions by bare name, so a backup holding their rows stopped with
-- "function ... does not exist" (#1487). A fixed search_path lets them find it.
-- CREATE OR REPLACE FUNCTION drops this setting unless it repeats it.
ALTER FUNCTION hum_closeout_lists_ok(jsonb) SET search_path = public, pg_temp;
ALTER FUNCTION hum_closeout_pick_ok(jsonb) SET search_path = public, pg_temp;
ALTER FUNCTION hum_closeout_parts_ok(jsonb) SET search_path = public, pg_temp;
ALTER FUNCTION hum_closeout_proposal_ok(jsonb) SET search_path = public, pg_temp;
ALTER FUNCTION hum_time_categories_ok(jsonb) SET search_path = public, pg_temp;
ALTER FUNCTION hum_pm_checkpoints_ok(jsonb) SET search_path = public, pg_temp;
