\set ON_ERROR_STOP on

select pg_catalog.set_config(
  'tend.test.backup_migration_executor',
  :'backup_migration_executor',
  false
);

do $$
begin
  if (select maximum_account_bytes
        from private.tend_backup_capacity where singleton) <> 33554432
    or (select maximum_total_bytes
          from private.tend_backup_capacity where singleton) <> 134217728 then
    raise exception 'The wrapped migration did not apply the exact capacity values';
  end if;


  if pg_catalog.has_schema_privilege(
       'tend_backup_worker', 'private', 'create'
     )
    or pg_catalog.has_schema_privilege(
       'tend_backup_worker', 'public', 'create'
     ) then
    raise exception 'The wrapped migration left temporary schema CREATE authority';
  end if;

  if (
    select count(*)
      from pg_catalog.pg_proc function
     where function.oid in (
       'private.tend_backup_capture_source(uuid,bigint,integer,timestamptz,text,jsonb)'::regprocedure,
       'private.tend_backup_compact_source_versions(uuid,timestamptz)'::regprocedure,
       'private.tend_backup_restore_compacted_source_versions(timestamptz)'::regprocedure,
       'private.tend_backup_dispatch(timestamptz)'::regprocedure,
       'public.tend_initialize_account_backups(text)'::regprocedure
     )
       and pg_catalog.pg_get_userbyid(function.proowner) = 'tend_backup_worker'
       and function.prosecdef
  ) <> 5 then
    raise exception 'A wrapped migration function lost worker ownership';
  end if;

  if not exists (
    select 1
      from pg_catalog.pg_class relation
      join pg_catalog.pg_namespace namespace on namespace.oid = relation.relnamespace
     where namespace.nspname = 'private'
       and relation.relname = 'tend_backup_capture_gaps'
       and pg_catalog.pg_get_userbyid(relation.relowner)
         = current_setting('tend.test.backup_migration_executor')
  ) or not exists (
    select 1
      from pg_catalog.pg_class relation
      join pg_catalog.pg_namespace namespace on namespace.oid = relation.relnamespace
     where namespace.nspname = 'private'
       and relation.relname = 'tend_backup_compacted_source_versions'
       and pg_catalog.pg_get_userbyid(relation.relowner)
         = current_setting('tend.test.backup_migration_executor')
  ) then
    raise exception 'The wrapper changed ownership of the new metadata tables';
  end if;
end;
$$;
