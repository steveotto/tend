\set ON_ERROR_STOP on
select set_config('tend.test.backup_migration_executor', :'backup_migration_executor', false);
select set_config('tend.test.v66_applied', :'v66_applied', false);
\ir restore_migration_executor_membership_assertions.sql
do $$ declare applied boolean:=current_setting('tend.test.v66_applied')::boolean; begin
 if (select md5(prosrc) from pg_catalog.pg_proc where oid='private.tend_backup_capture_source(uuid,bigint,integer,timestamptz,text,jsonb)'::regprocedure)
   <> (case when applied then 'ca197a84b4fde24f62a302c94d0220d4' else 'c4c9c2e1bf00c2f74ec61a0c4bfc7c8c' end)
 or (select md5(prosrc) from pg_catalog.pg_proc where oid='public.tend_restore_account_backup(uuid,bigint,bigint,text,uuid)'::regprocedure)
   <> (case when applied then '30a267cc5f0441aa63ecee1d13bb433a' else '41ebc0248e914bb83c94b0a9eda43d62' end) then
  raise exception 'v66 wrapper left unexpected function definitions';
 end if;
 if (select count(*) from public.tend_test_v66_before)<>2 or exists(
  select 1 from public.tend_test_v66_before b join pg_catalog.pg_proc p using(oid)
  where (b.proowner,b.proacl,b.proconfig,b.prosecdef) is distinct from (p.proowner,p.proacl,p.proconfig,p.prosecdef)
 ) or (select configuration from public.tend_test_v66_capacity) is distinct from
   (select to_jsonb(c) from private.tend_backup_capacity c)
 or (select row(labels,payloads,assets,sources) from public.tend_test_v66_counts) is distinct from row(
   (select count(*) from private.tend_backup_labels),(select count(*) from private.tend_backup_payloads),
   (select count(*) from private.tend_backup_assets),(select count(*) from private.tend_backup_source_versions)) then
  raise exception 'v66 wrapper changed owner, grants, search_path, capacity, or backup records';
 end if;
 if exists(select 1 from public.tend_test_v66_records b join (values
  ('labels',(select md5(jsonb_agg(to_jsonb(x) order by id)::text) from private.tend_backup_labels x)),
  ('payloads',(select md5(jsonb_agg(to_jsonb(x) order by payload_hash)::text) from private.tend_backup_payloads x)),
  ('assets',(select md5(jsonb_agg(to_jsonb(x) order by sha256)::text) from private.tend_backup_assets x)),
  ('sources',(select md5(jsonb_agg(to_jsonb(x) order by user_id,revision)::text) from private.tend_backup_source_versions x))
 ) a(table_name,fingerprint) using(table_name) where b.fingerprint is distinct from a.fingerprint) then
  raise exception 'M3 changed pre-existing backup/recovery/photo record contents';
 end if;
end; $$;
