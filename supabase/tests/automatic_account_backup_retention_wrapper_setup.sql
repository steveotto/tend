\set ON_ERROR_STOP on

create role :"backup_migration_executor"
  nologin noinherit nosuperuser nobypassrls;
grant tend_backup_worker to :"backup_migration_executor"
  with admin option;
set session authorization :"backup_migration_executor";
do $$
begin
  if current_setting('server_version_num')::integer >= 160000 then
    execute 'grant tend_backup_worker to current_user with inherit false';
    execute 'grant tend_backup_worker to current_user with set false';
  end if;
end;
$$;
reset session authorization;

alter schema private owner to :"backup_migration_executor";
alter schema public owner to :"backup_migration_executor";
alter table private.tend_backup_capacity owner to :"backup_migration_executor";
alter table private.tend_backup_source_versions owner to :"backup_migration_executor";
alter table private.tend_backup_status owner to :"backup_migration_executor";
alter function private.tend_backup_relation_bytes() owner to :"backup_migration_executor";
alter function private.tend_backup_capture_source(uuid,bigint,integer,timestamptz,text,jsonb) owner to :"backup_migration_executor";
alter function private.tend_backup_record_failure(uuid,text,timestamptz) owner to :"backup_migration_executor";
alter function private.tend_backup_after_account_save() owner to :"backup_migration_executor";
alter function public.tend_list_account_backups() owner to :"backup_migration_executor";
alter function private.tend_backup_capture_boundary(uuid,text,date,text,text,text,timestamptz) owner to :"backup_migration_executor";
alter function private.tend_backup_dispatch(timestamptz) owner to :"backup_migration_executor";
alter function public.tend_initialize_account_backups(text) owner to :"backup_migration_executor";
grant references on table auth.users to :"backup_migration_executor";
grant select on table public.tend_user_state to :"backup_migration_executor";
grant usage on schema auth to :"backup_migration_executor";

revoke create on schema private from public, tend_backup_worker;
revoke create on schema public from public, tend_backup_worker;
grant usage on schema private, public to :"backup_migration_executor";

create function public.tend_test_reject_retention_metadata()
returns event_trigger
language plpgsql
as $$
begin
  if tg_tag = 'CREATE TABLE'
    and exists (
      select 1
        from pg_catalog.pg_event_trigger_ddl_commands()
       where object_identity = 'private.tend_backup_capture_gaps'
    ) then
    raise exception 'injected-retention-wrapper-failure';
  end if;
end;
$$;

create event trigger tend_test_reject_retention_metadata
  on ddl_command_end
  execute function public.tend_test_reject_retention_metadata();
