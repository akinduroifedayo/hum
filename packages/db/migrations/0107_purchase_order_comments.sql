-- Purchase order comments share the append-only thread and version tables.
ALTER TABLE comment
  ADD COLUMN purchase_order_id uuid REFERENCES purchase_order (id),
  DROP CONSTRAINT comment_one_record,
  ADD CONSTRAINT comment_one_record CHECK (
    num_nonnulls(work_order_id, request_id, asset_id, purchase_order_id) = 1);
CREATE INDEX comment_purchase_order_idx ON comment (purchase_order_id)
  WHERE purchase_order_id IS NOT NULL;

CREATE OR REPLACE FUNCTION hum_comment_rules() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  actor text := hum_current_actor();
BEGIN
  IF NOT hum_actor_is_person(actor) THEN
    RAISE EXCEPTION 'comment_needs_person';
  END IF;
  IF NOT (
    (NEW.work_order_id IS NOT NULL AND EXISTS (
      SELECT 1 FROM work_order w WHERE w.id = NEW.work_order_id
        AND w.site_id = NEW.site_id AND w.deleted_at IS NULL))
    OR (NEW.request_id IS NOT NULL AND EXISTS (
      SELECT 1 FROM request r WHERE r.id = NEW.request_id
        AND r.site_id = NEW.site_id AND r.deleted_at IS NULL))
    OR (NEW.asset_id IS NOT NULL AND EXISTS (
      SELECT 1 FROM asset a WHERE a.id = NEW.asset_id
        AND a.site_id = NEW.site_id AND a.deleted_at IS NULL))
    OR (NEW.purchase_order_id IS NOT NULL AND EXISTS (
      SELECT 1 FROM purchase_order o WHERE o.id = NEW.purchase_order_id
        AND o.site_id = NEW.site_id AND o.deleted_at IS NULL))) THEN
    RAISE EXCEPTION 'comment_record_missing';
  END IF;
  NEW.author_name := hum_actor_name(actor);
  NEW.author_role := nullif(current_setting('hum.actor_role', true), '');
  -- Hum's clock, whatever the writer sent: the edit window counts from it.
  NEW.created_at := clock_timestamp();
  NEW.made_at := least(coalesce(NEW.made_at, NEW.created_at), NEW.created_at);
  RETURN NEW;
END;
$$;
