-- On a route, the checkpoints count as the checklist that close-out asks for
-- (PM rule 1, WO rule 11; #522). Every Complete and Close already asks this
-- one function (0043, 0045); what else holds them stays as it is.
CREATE OR REPLACE FUNCTION hum_checklist_attached(work_order uuid) RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT EXISTS (
    SELECT 1 FROM checklist_step s
    WHERE s.work_order_id = work_order AND s.deleted_at IS NULL)
  OR EXISTS (
    SELECT 1 FROM work_order_checkpoint c
    WHERE c.work_order_id = work_order AND c.deleted_at IS NULL)
$$;
