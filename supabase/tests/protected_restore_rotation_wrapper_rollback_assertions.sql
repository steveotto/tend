\set ON_ERROR_STOP on

select pg_catalog.set_config(
  'tend.test.backup_migration_executor',
  :'backup_migration_executor',
  false
);
\ir restore_migration_executor_membership_assertions.sql

do $$
begin
  if to_regclass('private.tend_backup_labels_pre_restore_unique') is null
    or to_regclass('private.tend_backup_labels_pre_restore_created_idx') is not null
    or position(
      'Protected pre-restore copy already exists'
      in pg_catalog.pg_get_functiondef(
        'public.tend_restore_account_backup(uuid,bigint,bigint,text,uuid)'::regprocedure
      )
    ) = 0
    or position(
      'retention-rotation'
      in pg_catalog.pg_get_constraintdef((
        select check_constraint.oid
          from pg_catalog.pg_constraint check_constraint
         where check_constraint.conrelid = 'private.tend_backup_labels'::regclass
           and check_constraint.conname = 'tend_backup_labels_restore_metadata_check'
      ))
    ) > 0
    or (select maximum_total_bytes from private.tend_backup_capacity where singleton) <> 134217728
    or (select maximum_account_bytes from private.tend_backup_capacity where singleton) <> 33554432
    or (select maximum_database_bytes from private.tend_backup_capacity where singleton) <> 405692000
    or (select maximum_response_bytes_per_month from private.tend_backup_capacity where singleton) <> 268435456 then
    raise exception 'A failed protected-rotation migration left partial schema, policy, or capacity changes';
  end if;
end;
$$;
