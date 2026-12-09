\set ON_ERROR_STOP on

select pg_catalog.set_config(
  'tend.test.backup_migration_executor',
  :'backup_migration_executor',
  false
);

set session authorization :"backup_migration_executor";
do $$
declare
  v_executor oid := current_user::regrole;
  v_worker oid := 'tend_backup_worker'::regrole;
begin
  if (select role.rolsuper from pg_catalog.pg_roles role where role.oid = v_executor)
    or not pg_catalog.has_schema_privilege(v_executor, 'private', 'create')
    or not pg_catalog.has_schema_privilege(v_executor, 'public', 'create')
    or not pg_catalog.has_table_privilege(v_executor, 'auth.users', 'references')
    or not pg_catalog.has_table_privilege(v_executor, 'private.tend_backup_source_versions', 'select')
    or not pg_catalog.has_table_privilege(v_executor, 'private.tend_backup_capacity', 'select')
    or not pg_catalog.has_table_privilege(v_executor, 'private.tend_backup_capacity', 'update')
    or pg_catalog.pg_get_userbyid((
      select relation.relowner
        from pg_catalog.pg_class relation
       where relation.oid = 'public.tend_user_state'::regclass
    )) <> current_user
    or pg_catalog.pg_get_userbyid((
      select relation.relowner
        from pg_catalog.pg_class relation
       where relation.oid = 'private.tend_backup_labels'::regclass
    )) <> current_user
    or (
      select count(*)
        from pg_catalog.pg_proc function
       where function.oid in (
         'private.tend_backup_resolve_capture_gaps()'::regprocedure,
         'private.tend_backup_after_account_save()'::regprocedure,
         'public.tend_list_account_backups()'::regprocedure,
         'public.tend_preview_account_backup(uuid)'::regprocedure
       )
         and pg_catalog.pg_get_userbyid(function.proowner) = 'tend_backup_worker'
    ) <> 4 then
    raise exception 'Restore wrapper executor does not match the reviewed permissions';
  end if;
end;
$$;
reset session authorization;

\ir restore_migration_executor_membership_assertions.sql
