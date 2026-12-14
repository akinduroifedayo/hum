-- Close-out never asks a work order made from a PM for a checklist (WO rule
-- 11; #522). Every Complete and Close already asks this one function (0043,
-- 0045); blank required steps, stops and time hold them as before.
CREATE OR REPLACE FUNCTION hum_checklist_attached(work_order uuid) RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT EXISTS (
    SELECT 1 FROM checklist_step s
    WHERE s.work_order_id = work_order AND s.deleted_at IS NULL)
  OR EXISTS (
    SELECT 1 FROM work_order w
    WHERE w.id = work_order AND w.pm_id IS NOT NULL)
$$;
