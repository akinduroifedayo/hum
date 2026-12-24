-- A purchase request keeps the operation id its draft was sent with (#1398),
-- so sending the same draft again finds the saved request instead of adding a
-- second one. Requests saved earlier, or by an app that sends none, have none.
ALTER TABLE purchase_request
  ADD COLUMN operation_id uuid,
  ADD UNIQUE (site_id, operation_id);
