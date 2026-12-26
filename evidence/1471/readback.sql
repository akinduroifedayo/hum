-- Read-only. Run as the owner of the synthetic database.
begin transaction read only;
\echo Batches
select b.number, b.kind, b.file_name, b.created_by, count(r.*) as records, count(*) filter (where r.result='new') as new, count(*) filter (where r.result<>'new') as not_new from import_batch b join import_batch_row r on r.batch_id=b.id group by b.id order by b.number;
\echo Rows
select b.number, r.position, r.rows, r.source_id, r.name, r.result, r.reason, r.parent, r.location, r.record_id is not null as has_record from import_batch_row r join import_batch b on b.id=r.batch_id order by b.number, r.position;
\echo Audit entries of the imported records
select b.number, a.table_name, r.source_id, r.name, a.action, a.actor_name, a.source, a.source_name, a.source_id=b.id as names_batch, a.source_by_name, a.source_by_role from import_batch b join import_batch_row r on r.batch_id=b.id join audit_entry a on a.record_id=r.record_id order by b.number, r.position, a.id;
\echo Every audit entry made by an import, by table and file
select table_name, source_name, source_by_name, count(*) from audit_entry where source='import' group by 1,2,3 order by 2,1;
\echo hum_event rows for the imported records, the batches or anything the imports wrote
select count(*) from hum_event e where e.record_id in (select record_id from import_batch_row where record_id is not null) or e.record_id in (select id from import_batch) or e.record_id in (select record_id from audit_entry where source='import') or e.source='import';
\echo hum_event rows in all, as a control
select count(*) from hum_event;
commit;
