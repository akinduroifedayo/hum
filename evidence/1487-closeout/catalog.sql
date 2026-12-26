\echo functions a CHECK, index, default, generated column, rule or view reaches directly
SELECT DISTINCT d.classid::regclass kind, CASE d.classid WHEN 'pg_constraint'::regclass THEN (SELECT contype::text||' '||conrelid::regclass||'.'||conname FROM pg_constraint WHERE oid=d.objid) WHEN 'pg_class'::regclass THEN d.objid::regclass::text WHEN 'pg_attrdef'::regclass THEN (SELECT (CASE WHEN a.attgenerated<>'' THEN 'GENERATED ' ELSE 'default ' END)||adrelid::regclass||'.'||attname FROM pg_attrdef x JOIN pg_attribute a ON a.attrelid=adrelid AND attnum=adnum WHERE x.oid=d.objid) ELSE d.objid::text END obj, p.oid::regprocedure fn, l.lanname, p.proconfig
FROM pg_depend d JOIN pg_proc p ON d.refclassid='pg_proc'::regclass AND p.oid=d.refobjid JOIN pg_language l ON l.oid=prolang
WHERE p.pronamespace='public'::regnamespace AND d.classid<>'pg_trigger'::regclass ORDER BY 1,2,3;
\echo domains, matviews, event triggers, policies, extensions, always triggers, prosqlbody
SELECT typname FROM pg_type WHERE typtype='d' AND typnamespace='public'::regnamespace;
SELECT relname,relkind FROM pg_class WHERE relkind IN ('m','v','p') AND relnamespace='public'::regnamespace;
SELECT evtname FROM pg_event_trigger; SELECT polname FROM pg_policy; SELECT extname FROM pg_extension;
SELECT tgrelid::regclass,tgname,tgenabled,tgfoid::regproc,(SELECT proconfig FROM pg_proc WHERE oid=tgfoid) FROM pg_trigger WHERE tgenabled NOT IN('O','D') AND NOT tgisinternal;
SELECT oid::regproc FROM pg_proc WHERE pronamespace='public'::regnamespace AND prosqlbody IS NOT NULL;
SELECT nspname FROM pg_namespace WHERE nspname !~ '^pg_';
\echo generated columns
SELECT attrelid::regclass, attname, pg_get_expr(adbin,adrelid) FROM pg_attribute JOIN pg_attrdef ON adrelid=attrelid AND adnum=attnum WHERE attgenerated<>'' AND attrelid::regclass::text !~ '^pg_|information';
\echo public functions/relations named in bodies of the reachable ones, transitively
WITH RECURSIVE reach AS (
 SELECT DISTINCT p.oid FROM pg_depend d JOIN pg_proc p ON d.refclassid='pg_proc'::regclass AND p.oid=d.refobjid WHERE p.pronamespace='public'::regnamespace AND d.classid<>'pg_trigger'::regclass
 UNION SELECT c.oid FROM reach r JOIN pg_proc p ON p.oid=r.oid JOIN pg_proc c ON c.pronamespace='public'::regnamespace AND p.prosrc ~ ('\m'||c.proname||'\M'))
SELECT r.oid::regprocedure caller, p.proconfig, p.provolatile, p.proparallel, (SELECT string_agg(c.oid::regprocedure::text,', ') FROM pg_proc c WHERE c.pronamespace='public'::regnamespace AND p.prosrc ~ ('\m'||c.proname||'\M')) calls,
(SELECT string_agg(c.relname||':'||relkind::text,', ') FROM pg_class c WHERE c.relkind IN('r','v','S','m') AND c.relnamespace='public'::regnamespace AND p.prosrc ~ ('\m'||c.relname||'\M')) rels
FROM reach r JOIN pg_proc p ON p.oid=r.oid ORDER BY 1;
