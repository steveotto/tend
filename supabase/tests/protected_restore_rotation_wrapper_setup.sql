\set ON_ERROR_STOP on

select pg_catalog.set_config(
  'tend.test.backup_migration_executor',
  :'backup_migration_executor',
  false
);

alter function public.tend_restore_account_backup(uuid, bigint, bigint, text, uuid)
  owner to :"backup_migration_executor";

create function public.tend_test_reject_protected_rotation_index()
returns event_trigger
language plpgsql
as $$
begin
  if tg_tag = 'CREATE INDEX'
    and exists (
      select 1
        from pg_catalog.pg_event_trigger_ddl_commands()
       where object_identity = 'private.tend_backup_labels_pre_restore_created_idx'
    ) then
    raise exception 'injected-protected-rotation-wrapper-failure';
  end if;
end;
$$;

create event trigger tend_test_reject_protected_rotation_index
  on ddl_command_end
  execute function public.tend_test_reject_protected_rotation_index();
