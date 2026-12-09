\set ON_ERROR_STOP on

set session authorization supabase_admin;
grant tend_backup_worker to :"backup_migration_executor"
  with admin true, inherit false, set false;
reset session authorization;

alter table public.tend_user_state owner to :"backup_migration_executor";
alter table private.tend_backup_labels owner to :"backup_migration_executor";
alter function private.tend_backup_resolve_capture_gaps()
  owner to tend_backup_worker;
alter function private.tend_backup_after_account_save()
  owner to tend_backup_worker;
alter function public.tend_list_account_backups()
  owner to tend_backup_worker;
alter function public.tend_preview_account_backup(uuid)
  owner to tend_backup_worker;
alter schema private owner to :"backup_migration_executor";
alter schema public owner to :"backup_migration_executor";
grant usage on schema auth to :"backup_migration_executor";
grant references on table auth.users to :"backup_migration_executor";
grant select on table private.tend_backup_source_versions to :"backup_migration_executor";
grant select, update on table private.tend_backup_capacity to :"backup_migration_executor";

create function public.tend_test_reject_restore_context()
returns event_trigger
language plpgsql
as $$
begin
  if tg_tag = 'CREATE TABLE'
    and exists (
      select 1
        from pg_catalog.pg_event_trigger_ddl_commands()
       where object_identity = 'private.tend_backup_restore_context'
    ) then
    raise exception 'injected-restore-wrapper-failure';
  end if;
end;
$$;

create event trigger tend_test_reject_restore_context
  on ddl_command_end
  execute function public.tend_test_reject_restore_context();
