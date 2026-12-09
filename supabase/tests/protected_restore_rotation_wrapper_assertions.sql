\set ON_ERROR_STOP on

select pg_catalog.set_config(
  'tend.test.backup_migration_executor',
  :'backup_migration_executor',
  false
);
\ir restore_migration_executor_membership_assertions.sql

select pg_catalog.set_config(
  'tend.test.backup_migration_executor',
  :'backup_migration_executor',
  false
);

do $$
begin
  if to_regclass('private.tend_backup_labels_pre_restore_unique') is not null
    or to_regclass('private.tend_backup_labels_pre_restore_created_idx') is null
    or (
      select index.indisunique
        from pg_catalog.pg_index index
       where index.indexrelid = 'private.tend_backup_labels_pre_restore_created_idx'::regclass
    )
    or pg_catalog.pg_get_userbyid((
      select function.proowner
        from pg_catalog.pg_proc function
       where function.oid =
         'public.tend_restore_account_backup(uuid,bigint,bigint,text,uuid)'::regprocedure
    )) <> 'tend_backup_worker'
    or not (
      select function.prosecdef
        and function.proconfig @> array['search_path=""']
        and position('private.tend_backup_request_user_id()' in function.prosrc) > 0
        and position('retention-rotation' in function.prosrc) > 0
        and position('Protected pre-restore copy already exists' in function.prosrc) = 0
        from pg_catalog.pg_proc function
       where function.oid =
         'public.tend_restore_account_backup(uuid,bigint,bigint,text,uuid)'::regprocedure
    )
    or has_function_privilege(
      'anon',
      'public.tend_restore_account_backup(uuid,bigint,bigint,text,uuid)',
      'execute'
    )
    or has_function_privilege(
      'public',
      'public.tend_restore_account_backup(uuid,bigint,bigint,text,uuid)',
      'execute'
    )
    or not has_function_privilege(
      'authenticated',
      'public.tend_restore_account_backup(uuid,bigint,bigint,text,uuid)',
      'execute'
    )
    or has_schema_privilege('tend_backup_worker', 'private', 'create')
    or has_schema_privilege('tend_backup_worker', 'public', 'create')
    or (select maximum_total_bytes from private.tend_backup_capacity where singleton) <> 134217728
    or (select maximum_account_bytes from private.tend_backup_capacity where singleton) <> 33554432
    or (select maximum_database_bytes from private.tend_backup_capacity where singleton) <> 405692000
    or (select maximum_response_bytes_per_month from private.tend_backup_capacity where singleton) <> 268435456 then
    raise exception 'The wrapped protected-rotation migration changed its owner, grants, search path, or fixed caps';
  end if;
end;
$$;
