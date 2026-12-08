-- Review-only production preconditions/postchecks for migration 202612080001.
-- Do not run these checks until separately approved for the target environment.
begin read only;

select current_setting('server_version') as postgres_version;

select version, count(*) as entries
  from supabase_migrations.schema_migrations
 where version in ('202612070002', '202612080001')
 group by version
 order by version;
-- Before application expect 202612070002 once and 202612080001 absent;
-- after application expect each version exactly once.

select
  to_regclass('private.tend_backup_labels') is not null as backup_labels_exist,
  to_regclass('private.tend_backup_restore_context') is not null as restore_context_exists,
  to_regprocedure('public.tend_restore_account_backup(uuid,bigint,bigint,text,uuid)') is not null
    as restore_rpc_exists,
  exists (
    select 1
      from pg_catalog.pg_attribute attribute
     where attribute.attrelid = 'private.tend_backup_labels'::regclass
       and attribute.attname = 'restore_request_id'
       and not attribute.attisdropped
  ) as restore_metadata_exists,
  exists (
    select 1
      from pg_catalog.pg_policy policy
     where policy.polrelid = 'public.tend_user_state'::regclass
       and policy.polname = 'Backup worker restores own state'
  ) as restore_policy_exists;

select
  pg_catalog.pg_get_userbyid(function.proowner) as restore_rpc_owner,
  function.prosecdef as security_definer,
  function.proconfig as function_settings,
  case
    when to_regprocedure('public.tend_restore_account_backup(uuid,bigint,bigint,text,uuid)') is null
      then null
    else has_function_privilege(
      'anon',
      to_regprocedure('public.tend_restore_account_backup(uuid,bigint,bigint,text,uuid)'),
      'execute'
    )
  end as anon_can_execute,
  case
    when to_regprocedure('public.tend_restore_account_backup(uuid,bigint,bigint,text,uuid)') is null
      then null
    else has_function_privilege(
      'authenticated',
      to_regprocedure('public.tend_restore_account_backup(uuid,bigint,bigint,text,uuid)'),
      'execute'
    )
  end as authenticated_can_execute
  from pg_catalog.pg_proc function
 where function.oid =
   to_regprocedure('public.tend_restore_account_backup(uuid,bigint,bigint,text,uuid)');

select
  pg_catalog.pg_get_userbyid(function.proowner) as preview_rpc_owner,
  function.prosecdef as security_definer,
  function.proconfig as function_settings,
  position('sourcePayloadHash' in function.prosrc) > 0 as returns_snapshot_pin,
  has_function_privilege('anon', function.oid, 'execute') as anon_can_execute,
  has_function_privilege('authenticated', function.oid, 'execute') as authenticated_can_execute
  from pg_catalog.pg_proc function
 where function.oid = to_regprocedure('public.tend_preview_account_backup(uuid)');

select
  maximum_total_bytes,
  maximum_account_bytes,
  maximum_database_bytes,
  maximum_response_bytes_per_month,
  enabled
  from private.tend_backup_capacity
 where singleton;

commit;
