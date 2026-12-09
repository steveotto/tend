\set ON_ERROR_STOP on
grant usage on schema supabase_migrations to :"backup_migration_executor";
grant select on supabase_migrations.schema_migrations to :"backup_migration_executor";
-- Earlier wrapper fixtures deliberately transfer schema ownership between roles.
-- Preserve the existing source-table owner's USAGE for its foreign-key checks.
do $$ begin execute format('grant usage on schema private to %I',
 pg_get_userbyid((select relowner from pg_class where oid='private.tend_backup_source_versions'::regclass)));
end; $$;
-- Build existing v65 history, a photo asset and a protected recovery copy before M3.
-- This is the disposable fixture only; no live account is accessed.
select set_config('tend.test.backup_preview_envelope', :'backup_preview_envelope', false);
do $$ declare
 uid constant uuid:='90000000-0000-4000-8000-000000000088';
 e jsonb:=jsonb_set(current_setting('tend.test.backup_preview_envelope')::jsonb,'{schemaVersion}','65');
 document jsonb; checkpoint uuid; hash text;
begin
 insert into auth.users(id,email) values(uid,'m3-existing-copies@example.test');
 update private.tend_backup_capacity set enabled=true where singleton;
 perform set_config('request.jwt.claim.sub',uid::text,true);
 perform public.tend_initialize_account_backups('UTC');
 document:=jsonb_build_object('tend2AuthenticatedEnvelope',e,'marker','existing-v65',
   'syntheticPhoto',jsonb_build_object('photoDataUrl','data:image/jpeg;base64,/9j/2Q=='));
 insert into public.tend_user_state(user_id,state,schema_version,revision,updated_at)
   values(uid,document,1,1,clock_timestamp());
 select payload_hash into strict hash from private.tend_backup_source_versions where user_id=uid and revision=1;
 insert into private.tend_backup_labels(user_id,kind,local_date,time_zone,boundary_at,source_revision,payload_hash,status,protected)
   values(uid,'daily',current_date,'UTC',clock_timestamp(),1,hash,'ready',false) returning id into checkpoint;
 update public.tend_user_state set state=jsonb_set(document,'{marker}','"current-v65"'),revision=2,updated_at=clock_timestamp() where user_id=uid;
 perform public.tend_restore_account_backup(checkpoint,2,1,hash,'90000000-0000-4000-8000-000000000089');
 if not exists(select 1 from private.tend_backup_labels where user_id=uid and protected)
  or not exists(select 1 from private.tend_backup_assets where user_id=uid) then
   raise exception 'M3 preservation fixture lacks protected recovery/photo history';
 end if;
end; $$;
-- Snapshot only this disposable fixture's catalog/configuration and backup counts.
create table public.tend_test_v66_before as
select p.oid, p.proowner, p.proacl, p.proconfig, p.prosecdef
from pg_catalog.pg_proc p where p.oid in (
 'private.tend_backup_capture_source(uuid,bigint,integer,timestamptz,text,jsonb)'::regprocedure,
 'public.tend_restore_account_backup(uuid,bigint,bigint,text,uuid)'::regprocedure
);
create table public.tend_test_v66_capacity as select to_jsonb(c) configuration from private.tend_backup_capacity c;
create table public.tend_test_v66_counts as select
 (select count(*) from private.tend_backup_labels) labels,
 (select count(*) from private.tend_backup_payloads) payloads,
 (select count(*) from private.tend_backup_assets) assets,
 (select count(*) from private.tend_backup_source_versions) sources;
create table public.tend_test_v66_records as
select table_name, md5(records::text) fingerprint from (values
 ('labels',(select jsonb_agg(to_jsonb(x) order by id) from private.tend_backup_labels x)),
 ('payloads',(select jsonb_agg(to_jsonb(x) order by payload_hash) from private.tend_backup_payloads x)),
 ('assets',(select jsonb_agg(to_jsonb(x) order by sha256) from private.tend_backup_assets x)),
 ('sources',(select jsonb_agg(to_jsonb(x) order by user_id,revision) from private.tend_backup_source_versions x))
) snapshots(table_name,records);
create function public.tend_test_reject_v66_restore_change() returns event_trigger language plpgsql as $$
begin
 if exists(select 1 from pg_catalog.pg_event_trigger_ddl_commands()
   where objid='public.tend_restore_account_backup(uuid,bigint,bigint,text,uuid)'::regprocedure) then
  raise exception 'injected-v66-compatibility-failure';
 end if;
end; $$;
create event trigger tend_test_reject_v66_restore_change on ddl_command_end
 when tag in ('CREATE FUNCTION') execute function public.tend_test_reject_v66_restore_change();
