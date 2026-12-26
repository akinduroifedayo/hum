-- What the SET clause costs per call, on the full helper, and per real row write.
\timing on
CREATE TEMP TABLE l AS SELECT '{"key":"leaking","text":"Leaking"}'::jsonb p, '[{"name":"O-ring","quantity":2}]'::jsonb q FROM generate_series(1,50000);
CREATE TEMP TABLE t (LIKE work_order_closeout INCLUDING CONSTRAINTS INCLUDING DEFAULTS);
\echo 50,000 calls each, before: pick, pick, parts, parts; then 50,000 rows with all fields
SELECT count(*) FROM l WHERE hum_closeout_pick_ok(p);
SELECT count(*) FROM l WHERE hum_closeout_pick_ok(p);
SELECT count(*) FROM l WHERE hum_closeout_parts_ok(q);
SELECT count(*) FROM l WHERE hum_closeout_parts_ok(q);
INSERT INTO t (id, site_id, problem, cause, remedy, parts_used, created_by) SELECT gen_random_uuid(), gen_random_uuid(), p, p, p, q, 'x' FROM l;
BEGIN;
ALTER FUNCTION hum_closeout_pick_ok(jsonb) SET search_path = public, pg_temp;
ALTER FUNCTION hum_closeout_parts_ok(jsonb) SET search_path = public, pg_temp;
\echo the same, after
SELECT count(*) FROM l WHERE hum_closeout_pick_ok(p);
SELECT count(*) FROM l WHERE hum_closeout_pick_ok(p);
SELECT count(*) FROM l WHERE hum_closeout_parts_ok(q);
SELECT count(*) FROM l WHERE hum_closeout_parts_ok(q);
INSERT INTO t (id, site_id, problem, cause, remedy, parts_used, created_by) SELECT gen_random_uuid(), gen_random_uuid(), p, p, p, q, 'x' FROM l;
ROLLBACK;
