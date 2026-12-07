\set ON_ERROR_STOP on

select pg_catalog.set_config(
  'tend.test.backup_migration_executor',
  :'backup_migration_executor',
  false
);

do $$
begin
  if (select maximum_account_bytes
        from private.tend_backup_capacity where singleton) <> 8388608
    or (select maximum_total_bytes
          from private.tend_backup_capacity where singleton) <> 134217728
    or to_regclass('private.tend_backup_capture_gaps') is not null
    or to_regclass('private.tend_backup_compacted_source_versions') is not null
    or (
      select count(*)
        from pg_catalog.pg_auth_members membership
       where membership.roleid = 'tend_backup_worker'::regrole
         and membership.member =
           current_setting('tend.test.backup_migration_executor')::regrole
    ) <> 2
    or not exists (
      select 1
        from pg_catalog.pg_auth_members membership
       where membership.roleid = 'tend_backup_worker'::regrole
         and membership.member =
           current_setting('tend.test.backup_migration_executor')::regrole
         and membership.grantor =
           current_setting('tend.test.backup_migration_executor')::regrole
         and not membership.admin_option
         and not membership.inherit_option
         and not membership.set_option
    )
    or not exists (
      select 1
        from pg_catalog.pg_auth_members membership
       where membership.roleid = 'tend_backup_worker'::regrole
         and membership.member =
           current_setting('tend.test.backup_migration_executor')::regrole
         and membership.grantor <>
           current_setting('tend.test.backup_migration_executor')::regrole
         and membership.admin_option
         and not membership.inherit_option
         and not membership.set_option
    )
    or pg_catalog.has_schema_privilege(
         'tend_backup_worker', 'private', 'create'
       )
    or pg_catalog.has_schema_privilege(
         'tend_backup_worker', 'public', 'create'
       ) then
    raise exception 'Injected failure did not roll back migration and temporary privileges';
  end if;
end;
$$;
