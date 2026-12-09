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
  if to_regclass('private.tend_backup_restore_context') is null
    or to_regprocedure('public.tend_restore_account_backup(uuid,bigint,bigint,text,uuid)') is null
    or not exists (
      select 1
        from pg_catalog.pg_attribute attribute
       where attribute.attrelid = 'private.tend_backup_labels'::regclass
         and attribute.attname = 'restore_request_id'
         and not attribute.attisdropped
    ) then
    raise exception 'The wrapped restore migration did not install all required objects';
  end if;

  if (
    select count(*)
      from pg_catalog.pg_proc function
     where function.oid in (
       'private.tend_backup_resolve_capture_gaps()'::regprocedure,
       'private.tend_backup_after_account_save()'::regprocedure,
       'public.tend_list_account_backups()'::regprocedure,
       'public.tend_preview_account_backup(uuid)'::regprocedure,
       'public.tend_restore_account_backup(uuid,bigint,bigint,text,uuid)'::regprocedure
     )
       and pg_catalog.pg_get_userbyid(function.proowner) = 'tend_backup_worker'
       and function.prosecdef
       and function.proconfig @> array['search_path=""']
  ) <> 5 then
    raise exception 'A wrapped restore function lost its restricted owner or fixed search path';
  end if;

  if position(
       'sourcePayloadHash'
       in pg_catalog.pg_get_functiondef(
         'public.tend_preview_account_backup(uuid)'::regprocedure
       )
     ) = 0
    or has_function_privilege(
      'anon',
      'public.tend_preview_account_backup(uuid)',
      'execute'
    )
    or has_function_privilege(
      'public',
      'public.tend_preview_account_backup(uuid)',
      'execute'
    )
    or not has_function_privilege(
      'authenticated',
      'public.tend_preview_account_backup(uuid)',
      'execute'
    ) then
    raise exception 'The wrapped backup preview does not expose a restricted snapshot pin';
  end if;

  if position(
       'private.tend_backup_request_user_id()'
       in pg_catalog.pg_get_functiondef(
         'public.tend_restore_account_backup(uuid,bigint,bigint,text,uuid)'::regprocedure
       )
     ) = 0
    or position(
         'auth.uid()'
         in pg_catalog.pg_get_functiondef(
           'public.tend_restore_account_backup(uuid,bigint,bigint,text,uuid)'::regprocedure
         )
       ) > 0 then
    raise exception 'The wrapped restore RPC no longer derives request identity server-side';
  end if;

  if has_function_privilege(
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
     ) then
    raise exception 'The wrapped restore RPC grants are not authenticated-only';
  end if;

  if pg_catalog.has_table_privilege(
       'anon', 'private.tend_backup_restore_context', 'select'
     )
    or pg_catalog.has_table_privilege(
       'authenticated', 'private.tend_backup_restore_context', 'insert'
     )
    or not pg_catalog.has_table_privilege(
       'tend_backup_worker', 'private.tend_backup_restore_context', 'insert'
     ) then
    raise exception 'The wrapped restore context table grants are not restricted';
  end if;

  if pg_catalog.has_schema_privilege('tend_backup_worker', 'private', 'create')
    or pg_catalog.has_schema_privilege('tend_backup_worker', 'public', 'create') then
    raise exception 'The wrapped restore migration left temporary schema CREATE authority';
  end if;

  if not exists (
    select 1
      from pg_catalog.pg_policy policy
     where policy.polrelid = 'public.tend_user_state'::regclass
       and policy.polname = 'Backup worker restores own state'
       and policy.polcmd = 'w'
       and policy.polroles = array[
         (select role.oid
            from pg_catalog.pg_roles role
           where role.rolname = 'tend_backup_worker')
       ]
  ) then
    raise exception 'The wrapped restore update policy is missing or too broad';
  end if;

  if pg_catalog.pg_get_userbyid(
       (select relation.relowner
          from pg_catalog.pg_class relation
         where relation.oid = 'public.tend_user_state'::regclass)
     ) <> current_setting('tend.test.backup_migration_executor') then
    raise exception 'The wrapped migration unexpectedly changed canonical table ownership';
  end if;
end;
$$;
