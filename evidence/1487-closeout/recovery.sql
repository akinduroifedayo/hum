SELECT format('ALTER FUNCTION %s SET search_path = public, pg_temp', oid::regprocedure)
FROM pg_proc
WHERE pronamespace = 'public'::regnamespace AND proname IN (
  'hum_closeout_lists_ok', 'hum_closeout_pick_ok', 'hum_closeout_parts_ok',
  'hum_closeout_proposal_ok', 'hum_time_categories_ok', 'hum_pm_checkpoints_ok')
\gexec
