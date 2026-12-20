-- Short numbers for purchase requests (PR-0001) and purchase orders (PO-0001),
-- per site, fixed once given (#1241). Single-request orders (purchase_order)
-- and combined or split orders (purchase_allocated_order) share one PO-
-- sequence per site.
ALTER TABLE purchase_request ADD COLUMN code text NOT NULL DEFAULT '';
ALTER TABLE purchase_order ADD COLUMN code text NOT NULL DEFAULT '';
ALTER TABLE purchase_allocated_order ADD COLUMN code text NOT NULL DEFAULT '';

-- Existing requests and orders are numbered in the order they were created.
-- User triggers stay disabled during backfill so nothing else on them changes
-- and no false edit appears in Activity.
ALTER TABLE purchase_request DISABLE TRIGGER USER;
UPDATE purchase_request q
SET code = 'PR-' || lpad(n.n::text, greatest(4, length(n.n::text)), '0')
FROM (
  SELECT id, row_number() OVER (PARTITION BY site_id ORDER BY created_at, id) AS n
  FROM purchase_request
) n
WHERE n.id = q.id;
ALTER TABLE purchase_request ENABLE TRIGGER USER;

ALTER TABLE purchase_order DISABLE TRIGGER USER;
ALTER TABLE purchase_allocated_order DISABLE TRIGGER USER;
WITH all_orders AS (
  SELECT id, site_id, created_at, 'single' AS kind FROM purchase_order
  UNION ALL
  SELECT id, site_id, created_at, 'allocated' AS kind FROM purchase_allocated_order
), numbered AS (
  SELECT id, kind,
         'PO-' || lpad(n::text, greatest(4, length(n::text)), '0') AS code
  FROM (
    SELECT id, kind,
           row_number() OVER (PARTITION BY site_id ORDER BY created_at, id, kind) AS n
    FROM all_orders
  ) ranked
)
UPDATE purchase_order o
SET code = n.code
FROM numbered n
WHERE n.kind = 'single' AND n.id = o.id;

WITH all_orders AS (
  SELECT id, site_id, created_at, 'single' AS kind FROM purchase_order
  UNION ALL
  SELECT id, site_id, created_at, 'allocated' AS kind FROM purchase_allocated_order
), numbered AS (
  SELECT id, kind,
         'PO-' || lpad(n::text, greatest(4, length(n::text)), '0') AS code
  FROM (
    SELECT id, kind,
           row_number() OVER (PARTITION BY site_id ORDER BY created_at, id, kind) AS n
    FROM all_orders
  ) ranked
)
UPDATE purchase_allocated_order a
SET code = n.code
FROM numbered n
WHERE n.kind = 'allocated' AND n.id = a.id;
ALTER TABLE purchase_order ENABLE TRIGGER USER;
ALTER TABLE purchase_allocated_order ENABLE TRIGGER USER;

CREATE UNIQUE INDEX purchase_request_code_idx ON purchase_request (site_id, code);
CREATE UNIQUE INDEX purchase_order_code_idx ON purchase_order (site_id, code);
CREATE UNIQUE INDEX purchase_allocated_order_code_idx ON purchase_allocated_order (site_id, code);

CREATE FUNCTION hum_purchase_request_code() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  n numeric;
BEGIN
  IF TG_OP = 'INSERT' THEN
    PERFORM pg_advisory_xact_lock(hashtextextended('code:' || NEW.site_id::text || ':purchase_request', 0));
    SELECT coalesce(max(substring(q.code FROM '^PR-([0-9]+)$')::numeric), 0) + 1
      INTO n FROM purchase_request q WHERE q.site_id = NEW.site_id;
    NEW.code := 'PR-' || lpad(n::text, greatest(4, length(n::text)), '0');
  ELSIF NEW.code IS DISTINCT FROM OLD.code OR NEW.site_id IS DISTINCT FROM OLD.site_id THEN
    RAISE EXCEPTION 'purchase_request_code_fixed';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER hum_a_purchase_request_code BEFORE INSERT OR UPDATE ON purchase_request
  FOR EACH ROW EXECUTE FUNCTION hum_purchase_request_code();

CREATE FUNCTION hum_purchase_order_code() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  n numeric;
BEGIN
  IF TG_OP = 'INSERT' THEN
    PERFORM pg_advisory_xact_lock(hashtextextended('code:' || NEW.site_id::text || ':purchase_order', 0));
    SELECT greatest(
      coalesce((SELECT max(substring(o.code FROM '^PO-([0-9]+)$')::numeric) FROM purchase_order o WHERE o.site_id = NEW.site_id), 0),
      coalesce((SELECT max(substring(a.code FROM '^PO-([0-9]+)$')::numeric) FROM purchase_allocated_order a WHERE a.site_id = NEW.site_id), 0)
    ) + 1 INTO n;
    NEW.code := 'PO-' || lpad(n::text, greatest(4, length(n::text)), '0');
  ELSIF NEW.code IS DISTINCT FROM OLD.code OR NEW.site_id IS DISTINCT FROM OLD.site_id THEN
    RAISE EXCEPTION 'purchase_order_code_fixed';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER hum_a_purchase_order_code BEFORE INSERT OR UPDATE ON purchase_order
  FOR EACH ROW EXECUTE FUNCTION hum_purchase_order_code();
CREATE TRIGGER hum_a_purchase_allocated_order_code BEFORE INSERT OR UPDATE ON purchase_allocated_order
  FOR EACH ROW EXECUTE FUNCTION hum_purchase_order_code();
