\set ON_ERROR_STOP on

select pg_catalog.set_config(
  'tend.test.backup_migration_executor',
  :'backup_migration_executor',
  false
);
\ir restore_migration_executor_membership_assertions.sql

do $$
begin
  if to_regclass('private.tend_backup_restore_context') is not null
    or to_regprocedure('public.tend_restore_account_backup(uuid,bigint,bigint,text,uuid)') is not null
    or exists (
      select 1
        from pg_catalog.pg_attribute attribute
       where attribute.attrelid = 'private.tend_backup_labels'::regclass
         and attribute.attname like 'restore_%'
         and not attribute.attisdropped
    )
    or exists (
      select 1
        from pg_catalog.pg_policy policy
       where policy.polrelid = 'public.tend_user_state'::regclass
         and policy.polname = 'Backup worker restores own state'
    ) then
    raise exception 'The failed wrapped restore migration left partial objects';
  end if;
end;
$$;
