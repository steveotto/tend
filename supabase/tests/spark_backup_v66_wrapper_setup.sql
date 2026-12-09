\set ON_ERROR_STOP on
grant usage on schema supabase_migrations to :"backup_migration_executor";
grant select on supabase_migrations.schema_migrations to :"backup_migration_executor";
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
create function public.tend_test_reject_v66_restore_change() returns event_trigger language plpgsql as $$
begin
 if exists(select 1 from pg_catalog.pg_event_trigger_ddl_commands()
   where objid='public.tend_restore_account_backup(uuid,bigint,bigint,text,uuid)'::regprocedure) then
  raise exception 'injected-v66-compatibility-failure';
 end if;
end; $$;
create event trigger tend_test_reject_v66_restore_change on ddl_command_end
 when tag in ('CREATE FUNCTION') execute function public.tend_test_reject_v66_restore_change();
