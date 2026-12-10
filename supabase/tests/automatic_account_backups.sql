\set ON_ERROR_STOP on

select set_config(
  'tend.test.backup_preview_envelope',
  :'backup_preview_envelope',
  false
);

do $$
begin
  if not exists (select 1 from pg_catalog.pg_roles where rolname = 'anon') then
    create role anon nologin;
  end if;
  if not exists (select 1 from pg_catalog.pg_roles where rolname = 'authenticated') then
    create role authenticated nologin;
  end if;
end;
$$;

create schema auth;
create table auth.users (
  id uuid primary key,
  email text,
  raw_user_meta_data jsonb not null default '{}'::jsonb
);
create function auth.uid()
returns uuid
language sql
stable
as $$
  select coalesce(
    nullif(current_setting('request.jwt.claim.sub', true), ''),
    (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')
  )::uuid;
$$;
grant usage on schema auth to anon, authenticated;
grant execute on function auth.uid() to anon, authenticated;

\ir ../migrations/202610160001_private_tend_accounts.sql
\ir ../migrations/202612050001_automatic_account_backups.sql

create temporary table backup_worker_memberships_before as
select to_jsonb(membership) as membership
  from pg_catalog.pg_auth_members membership
  join pg_catalog.pg_roles worker on worker.oid = membership.roleid
 where worker.rolname = 'tend_backup_worker';

create role tend_backup_migration_login nologin noinherit;
grant postgres to tend_backup_migration_login;
set session authorization tend_backup_migration_login;
set role postgres;

\ir ../migrations/202612050002_backup_worker_auth_schema_usage.sql

reset role;
reset session authorization;
revoke postgres from tend_backup_migration_login;
drop role tend_backup_migration_login;

do $$
begin
  if exists (
    select to_jsonb(membership)
      from pg_catalog.pg_auth_members membership
      join pg_catalog.pg_roles worker on worker.oid = membership.roleid
     where worker.rolname = 'tend_backup_worker'
    except
    select membership from pg_temp.backup_worker_memberships_before
  ) or exists (
    select membership from pg_temp.backup_worker_memberships_before
    except
    select to_jsonb(membership)
      from pg_catalog.pg_auth_members membership
      join pg_catalog.pg_roles worker on worker.oid = membership.roleid
     where worker.rolname = 'tend_backup_worker'
  ) then
    raise exception 'The migration changed backup-worker role memberships';
  end if;
end;
$$;

select current_user as migration_executor \gset
grant tend_backup_worker to :"migration_executor"
  with admin option;
do $$
begin
  if current_setting('server_version_num')::integer >= 160000 then
    execute 'grant tend_backup_worker to current_user with inherit false';
    execute 'grant tend_backup_worker to current_user with set false';
  end if;
end;
$$;
truncate pg_temp.backup_worker_memberships_before;
insert into pg_temp.backup_worker_memberships_before
select to_jsonb(membership)
  from pg_catalog.pg_auth_members membership
  join pg_catalog.pg_roles worker on worker.oid = membership.roleid
 where worker.rolname = 'tend_backup_worker';

\ir ../migrations/202612050002_backup_worker_auth_schema_usage.sql

create temporary table backup_scheduler_acl_before as
select function.oid, function.proacl
  from pg_catalog.pg_proc function
 where function.oid in (
   'private.tend_backup_dispatch(timestamptz)'::regprocedure,
   'private.tend_backup_scheduled_run()'::regprocedure
 );

create temporary table backup_worker_rpc_access_before as
select signature, has_function_privilege('tend_backup_worker', signature, 'execute') as can_execute
  from (values
    ('public.tend_initialize_account_backups(text)'),
    ('public.tend_set_backup_time_zone(text)'),
    ('public.tend_list_account_backups()'),
    ('public.tend_preview_account_backup(uuid)')
  ) as backup_rpc(signature);

grant execute on function public.tend_initialize_account_backups(text) to public;
grant execute on function public.tend_set_backup_time_zone(text) to public;
grant execute on function public.tend_list_account_backups() to public;
grant execute on function public.tend_preview_account_backup(uuid) to public;
revoke execute on function public.tend_initialize_account_backups(text) from authenticated;
revoke execute on function public.tend_set_backup_time_zone(text) from authenticated;
revoke execute on function public.tend_list_account_backups() from authenticated;
revoke execute on function public.tend_preview_account_backup(uuid) from authenticated;

\ir ../migrations/202612050003_backup_rpc_authenticated_only.sql
\ir ../migrations/202612050003_backup_rpc_authenticated_only.sql

do $$
begin
  if exists (
    select 1
      from backup_scheduler_acl_before before_acl
      join pg_catalog.pg_proc function on function.oid = before_acl.oid
     where function.proacl is distinct from before_acl.proacl
  ) or (select count(*) from backup_scheduler_acl_before) <> 2 then
    raise exception 'The ACL fix changed scheduler function permissions';
  end if;
  if exists (
    select 1
      from backup_worker_rpc_access_before before_access
     where before_access.can_execute
       is distinct from has_function_privilege(
         'tend_backup_worker',
         before_access.signature,
         'execute'
       )
  ) then
    raise exception 'The ACL fix changed restricted worker RPC access';
  end if;
end;
$$;

create temporary table backup_preview_rpc_acl_before as
select function.oid, function.proacl, function.proowner
  from pg_catalog.pg_proc function
 where function.oid = 'public.tend_preview_account_backup(uuid)'::regprocedure;

\if :{?backup_stop_before_retention}
\echo 'Backup prerequisites are ready; stopping before the retention migration.'
\quit
\endif

\ir ../migrations/202612060001_backup_preview_contract.sql
\ir ../migrations/202612060001_backup_preview_contract.sql
\ir ../migrations/202612070002_backup_boundary_retention_proposal.sql
\ir ../migrations/202612080001_historical_backup_restore.sql
\ir ../migrations/202612080002_protected_restore_rotation.sql

-- Review-only compatibility package is exercised solely in this disposable fixture.
create schema supabase_migrations;
create table supabase_migrations.schema_migrations (version text primary key);
insert into supabase_migrations.schema_migrations (version)
  values ('202612070002'), ('202612080001'), ('202612080002');
\ir ../migrations/202612090001_spark_backup_v66_compatibility.sql

do $$
begin
  if (select count(*) from backup_preview_rpc_acl_before) <> 1
    or exists (
      select 1
        from backup_preview_rpc_acl_before before_acl
        join pg_catalog.pg_proc function on function.oid = before_acl.oid
       where function.proacl is distinct from before_acl.proacl
          or function.proowner is distinct from before_acl.proowner
    ) then
    raise exception 'The preview contract migration changed RPC grants or ownership';
  end if;
end;
$$;

do $$
begin
  if (select maximum_total_bytes from private.tend_backup_capacity where singleton)
       <> 134217728
    or (select maximum_account_bytes from private.tend_backup_capacity where singleton)
       <> 33554432
    or (select maximum_database_bytes from private.tend_backup_capacity where singleton)
       <> 405692000
    or (select maximum_response_bytes_per_month from private.tend_backup_capacity where singleton)
       <> 268435456
    or (select enabled from private.tend_backup_capacity where singleton) then
    raise exception 'The proposal changed a capacity field outside the 32 MiB account cap';
  end if;

  if (
    select count(*)
      from pg_catalog.pg_proc function
     where function.oid in (
       'private.tend_backup_compact_source_versions(uuid,timestamptz)'::regprocedure,
       'private.tend_backup_restore_compacted_source_versions(timestamptz)'::regprocedure,
       'private.tend_backup_resolve_capture_gaps()'::regprocedure
     )
       and pg_catalog.pg_get_userbyid(function.proowner) = 'tend_backup_worker'
       and function.prosecdef
  ) <> 3 then
    raise exception 'A new retention helper is not restricted and worker-owned';
  end if;
  if has_function_privilege(
       'authenticated',
       'private.tend_backup_compact_source_versions(uuid,timestamptz)',
       'execute'
     )
    or has_function_privilege(
       'authenticated',
       'private.tend_backup_restore_compacted_source_versions(timestamptz)',
       'execute'
     )
    or has_function_privilege(
       'authenticated',
       'private.tend_backup_resolve_capture_gaps()',
       'execute'
     )
    or has_function_privilege(
       'authenticated',
       'private.tend_backup_dispatch(timestamptz)',
       'execute'
     )
    or not has_function_privilege(
       'tend_backup_worker',
       'private.tend_backup_dispatch(timestamptz)',
       'execute'
     )
    or not has_function_privilege(
       'postgres',
       'private.tend_backup_dispatch(timestamptz)',
       'execute'
     ) then
    raise exception 'Retention helper or scheduler execution access is incorrect';
  end if;
  if not has_table_privilege(
       'tend_backup_worker',
       'private.tend_backup_capture_gaps',
       'select'
     )
    or not has_table_privilege(
       'tend_backup_worker',
       'private.tend_backup_capture_gaps',
       'update'
     )
    or not has_table_privilege(
       'tend_backup_worker',
       'private.tend_backup_compacted_source_versions',
       'insert'
     )
    or not has_table_privilege(
       'tend_backup_worker',
       'private.tend_backup_compacted_source_versions',
       'delete'
     )
    or has_table_privilege(
       'authenticated',
       'private.tend_backup_capture_gaps',
       'select'
     )
    or has_table_privilege(
       'authenticated',
       'private.tend_backup_compacted_source_versions',
       'select'
     ) then
    raise exception 'Retention tables have an incorrect worker or application grant';
  end if;
  if not exists (
    select 1
      from pg_catalog.pg_trigger trigger
      join pg_catalog.pg_class relation on relation.oid = trigger.tgrelid
      join pg_catalog.pg_namespace namespace on namespace.oid = relation.relnamespace
     where trigger.tgname = 'tend_backup_resolve_capture_gaps_after_source_insert'
       and namespace.nspname = 'private'
       and relation.relname = 'tend_backup_source_versions'
       and not trigger.tgisinternal
  ) then
    raise exception 'The successful-source gap-resolution trigger is missing';
  end if;
end;
$$;

do $$
declare
  v_actual bigint;
  v_expected bigint;
  v_retention_indexes integer;
begin
  if (
    select count(*)
      from pg_catalog.pg_class relation
      join pg_catalog.pg_namespace namespace on namespace.oid = relation.relnamespace
     where namespace.nspname = 'private'
       and relation.relname in (
         'tend_backup_capture_gaps',
         'tend_backup_compacted_source_versions'
       )
       and relation.relkind = 'r'
  ) <> 2 then
    raise exception 'Both retention metadata tables must exist';
  end if;

  select count(*)
    into v_retention_indexes
    from pg_catalog.pg_index index
    join pg_catalog.pg_class relation on relation.oid = index.indrelid
    join pg_catalog.pg_namespace namespace on namespace.oid = relation.relnamespace
   where namespace.nspname = 'private'
     and relation.relname in (
       'tend_backup_capture_gaps',
       'tend_backup_compacted_source_versions'
     );
  if v_retention_indexes <> 5 then
    raise exception 'Expected all five indexes on the two retention metadata tables';
  end if;

  select sum(pg_catalog.pg_total_relation_size(
    pg_catalog.to_regclass(pg_catalog.format('private.%I', relation_name))
  ))
    into v_expected
    from (values
      ('tend_backup_assets'),
      ('tend_backup_payloads'),
      ('tend_backup_payload_assets'),
      ('tend_backup_source_versions'),
      ('tend_backup_labels'),
      ('tend_backup_settings'),
      ('tend_backup_status'),
      ('tend_backup_response_usage'),
      ('tend_backup_capture_gaps'),
      ('tend_backup_compacted_source_versions')
    ) as relations(relation_name);

  select private.tend_backup_relation_bytes() into v_actual;
  if v_actual is distinct from v_expected then
    raise exception 'The physical guard does not include the complete backup relation set';
  end if;

  if exists (
    select to_jsonb(membership)
      from pg_catalog.pg_auth_members membership
      join pg_catalog.pg_roles worker on worker.oid = membership.roleid
     where worker.rolname = 'tend_backup_worker'
    except
    select membership from pg_temp.backup_worker_memberships_before
  ) or exists (
    select membership from pg_temp.backup_worker_memberships_before
    except
    select to_jsonb(membership)
      from pg_catalog.pg_auth_members membership
      join pg_catalog.pg_roles worker on worker.oid = membership.roleid
     where worker.rolname = 'tend_backup_worker'
  ) then
    raise exception 'The deployment wrapper did not restore worker membership options';
  end if;
end;
$$;

select set_config('request.jwt.claim.sub', '', false);
select set_config('request.jwt.claims', '', false);
set role anon;
do $$
declare
  v_call text;
  v_denied boolean;
begin
  for v_call in
    select call
      from (values
        ('select public.tend_initialize_account_backups(''UTC'')'),
        ('select public.tend_set_backup_time_zone(''UTC'')'),
        ('select public.tend_list_account_backups()'),
        ('select public.tend_preview_account_backup(''00000000-0000-4000-8000-000000000000''::uuid)')
      ) as backup_call(call)
  loop
    v_denied := false;
    begin
      execute v_call;
    exception when insufficient_privilege then
      v_denied := true;
    end;
    if not v_denied then
      raise exception 'Anonymous role executed a restricted backup RPC: %', v_call;
    end if;
  end loop;
end;
$$;
reset role;

do $$
declare
  v_auth_user_id uuid;
  v_backup_user_id uuid;
begin
  perform set_config('request.jwt.claim.sub', 'a0000000-0000-4000-8000-000000000001', true);
  perform set_config(
    'request.jwt.claims',
    '{"sub":"b0000000-0000-4000-8000-000000000002"}',
    true
  );
  select auth.uid(), private.tend_backup_request_user_id()
    into v_auth_user_id, v_backup_user_id;
  if v_auth_user_id is distinct from v_backup_user_id
    or v_backup_user_id <> 'a0000000-0000-4000-8000-000000000001' then
    raise exception 'Backup request identity did not preserve legacy claim precedence';
  end if;

  perform set_config('request.jwt.claim.sub', '', true);
  select auth.uid(), private.tend_backup_request_user_id()
    into v_auth_user_id, v_backup_user_id;
  if v_auth_user_id is distinct from v_backup_user_id
    or v_backup_user_id <> 'b0000000-0000-4000-8000-000000000002' then
    raise exception 'Backup request identity did not fall back to JSON claims';
  end if;

  perform set_config('request.jwt.claims', '', true);
  if private.tend_backup_request_user_id() is not null then
    raise exception 'Missing JWT claims produced a backup request identity';
  end if;
end;
$$;

select set_config('request.jwt.claim.sub', 'a0000000-0000-4000-8000-000000000001', true);
set role tend_backup_worker;
do $$
declare
  v_auth_access_denied boolean := false;
begin
  if private.tend_backup_request_user_id()
      <> 'a0000000-0000-4000-8000-000000000001' then
    raise exception 'Restricted worker could not resolve the authenticated request identity';
  end if;
  begin
    perform auth.uid();
  exception when insufficient_privilege then
    v_auth_access_denied := true;
  end;
  if not v_auth_access_denied then
    raise exception 'Restricted worker resolved auth.uid() without auth-schema usage';
  end if;
end;
$$;
reset role;

do $$
begin
  if has_table_privilege('authenticated', 'private.tend_backup_assets', 'select')
    or has_table_privilege('authenticated', 'private.tend_backup_payloads', 'select')
    or has_table_privilege('authenticated', 'private.tend_backup_source_versions', 'select')
    or has_table_privilege('authenticated', 'private.tend_backup_labels', 'select')
    or has_table_privilege('authenticated', 'private.tend_backup_response_usage', 'select') then
    raise exception 'Authenticated users received direct backup-table access';
  end if;
  if has_table_privilege('tend_backup_worker', 'public.tend_user_state', 'select')
    = false
    or has_table_privilege('tend_backup_worker', 'public.tend_user_state', 'update')
    or has_table_privilege('tend_backup_worker', 'public.tend_user_state', 'insert')
    or has_table_privilege('tend_backup_worker', 'public.tend_user_state', 'delete') then
    raise exception 'The backup worker canonical-state grant is not read-only';
  end if;
  if exists (
    select 1 from pg_catalog.pg_roles
     where rolname = 'tend_backup_worker'
       and (
         rolcanlogin
         or rolsuper
         or rolinherit
         or rolbypassrls
         or rolcreatedb
         or rolcreaterole
         or rolreplication
       )
  ) then
    raise exception 'The backup worker role is not restricted';
  end if;
  if has_schema_privilege('tend_backup_worker', 'private', 'create')
    or has_schema_privilege('tend_backup_worker', 'public', 'create') then
    raise exception 'The backup worker retained schema creation privileges';
  end if;
  if has_schema_privilege('tend_backup_worker', 'auth', 'usage')
    or has_schema_privilege('tend_backup_worker', 'auth', 'create')
    or has_table_privilege('tend_backup_worker', 'auth.users', 'select') then
    raise exception 'The backup worker retains auth-schema access';
  end if;
  if pg_catalog.pg_get_userbyid((
    select proowner
      from pg_catalog.pg_proc
     where oid = 'private.tend_backup_request_user_id()'::regprocedure
  )) <> 'tend_backup_worker'
    or has_function_privilege(
      'authenticated',
      'private.tend_backup_request_user_id()',
      'execute'
    ) then
    raise exception 'The private backup request identity helper is not restricted';
  end if;
  if exists (
    select 1
      from pg_catalog.pg_proc function
      join pg_catalog.pg_namespace namespace on namespace.oid = function.pronamespace
     where namespace.nspname in ('private', 'public')
       and pg_catalog.pg_get_userbyid(function.proowner) = 'tend_backup_worker'
       and position('auth.uid()' in function.prosrc) > 0
  ) then
    raise exception 'A backup worker function still depends on auth.uid()';
  end if;
  if exists (
    select to_jsonb(membership)
      from pg_catalog.pg_auth_members membership
      join pg_catalog.pg_roles worker on worker.oid = membership.roleid
     where worker.rolname = 'tend_backup_worker'
    except
    select membership from pg_temp.backup_worker_memberships_before
  ) or exists (
    select membership from pg_temp.backup_worker_memberships_before
    except
    select to_jsonb(membership)
      from pg_catalog.pg_auth_members membership
      join pg_catalog.pg_roles worker on worker.oid = membership.roleid
     where worker.rolname = 'tend_backup_worker'
  ) then
    raise exception 'The migration changed backup-worker role memberships';
  end if;
  if has_function_privilege(
    'authenticated',
    'private.tend_backup_dispatch(timestamptz)',
    'execute'
  ) then
    raise exception 'Authenticated users can invoke the scheduler';
  end if;
  if has_function_privilege(
    'authenticated',
    'private.tend_backup_scheduled_run()',
    'execute'
  ) or has_function_privilege(
    'authenticated',
    'private.tend_backup_capture_source(uuid,bigint,integer,timestamptz,text,jsonb)',
    'execute'
  ) then
    raise exception 'Authenticated users can invoke privileged backup routines';
  end if;
  if has_function_privilege('anon', 'public.tend_preview_account_backup(uuid)', 'execute') then
    raise exception 'Anonymous users can preview account backups';
  end if;
  if to_regprocedure('public.tend_restore_account_backup(uuid)') is not null then
    raise exception 'A production restore RPC must not be enabled in this activation';
  end if;
  if (
    select count(*)
      from pg_catalog.pg_proc function
      join pg_catalog.pg_namespace namespace on namespace.oid = function.pronamespace
     where namespace.nspname = 'public'
       and function.proname in (
         'tend_initialize_account_backups',
         'tend_set_backup_time_zone',
         'tend_list_account_backups',
         'tend_preview_account_backup'
       )
       and pg_catalog.pg_get_userbyid(function.proowner) = 'tend_backup_worker'
  ) <> 4 then
    raise exception 'Authenticated backup RPCs are not owned by the restricted worker';
  end if;
  if (select maximum_total_bytes from private.tend_backup_capacity where singleton) <> 134217728
    or (select maximum_account_bytes from private.tend_backup_capacity where singleton) <> 33554432
    or (select maximum_response_bytes_per_month from private.tend_backup_capacity where singleton) <> 268435456
    or (select enabled from private.tend_backup_capacity where singleton) then
    raise exception 'Fixed backup caps or disabled-by-default activation state are incorrect';
  end if;
end;
$$;

insert into auth.users (id, email) values
  ('a0000000-0000-4000-8000-000000000001', 'backup-a@example.test'),
  ('b0000000-0000-4000-8000-000000000002', 'backup-b@example.test'),
  ('c0000000-0000-4000-8000-000000000003', 'backup-c@example.test'),
  ('90000000-0000-4000-8000-000000000007', 'backup-resilience@example.test');

do $$
declare
  v_result jsonb;
begin
  perform set_config('request.jwt.claim.sub', 'b0000000-0000-4000-8000-000000000002', true);
  v_result := public.tend_list_account_backups();
  if v_result #>> '{status,state}' <> 'waiting'
    or v_result #> '{status,lastAttemptAt}' is distinct from 'null'::jsonb
    or v_result #> '{status,lastSuccessAt}' is distinct from 'null'::jsonb
    or v_result #> '{status,lastBoundaryAt}' is distinct from 'null'::jsonb
    or v_result #> '{status,lastErrorCode}' is distinct from 'null'::jsonb then
    raise exception 'Uninitialized backup status response is incomplete';
  end if;
end;
$$;

select set_config('request.jwt.claim.sub', 'a0000000-0000-4000-8000-000000000001', false);
insert into public.tend_user_state (user_id, state, schema_version, revision)
values (
  'c0000000-0000-4000-8000-000000000003',
  '{"syntheticAccount":"C"}',
  1,
  1
);
set role tend_backup_worker;
do $$
begin
  if exists (
    select 1
      from public.tend_user_state
     where user_id = 'c0000000-0000-4000-8000-000000000003'
  ) then
    raise exception 'The backup worker read another account canonical state';
  end if;
end;
$$;
reset role;
set role authenticated;
select public.tend_initialize_account_backups('America/New_York');
select public.tend_initialize_account_backups('Europe/Paris');
reset role;

do $$
declare
  v_zone text;
  v_state jsonb;
  v_envelope jsonb := current_setting('tend.test.backup_preview_envelope')::jsonb;
  v_revision bigint;
  v_updated_at timestamptz;
  v_result record;
  v_photo text := 'data:image/jpeg;base64,/9j/2Q==';
begin
  if private.tend_backup_scheduled_run() <> 0 then
    raise exception 'Disabled automatic backups ran a scheduled capture';
  end if;

  select time_zone into strict v_zone
    from private.tend_backup_settings
   where user_id = 'a0000000-0000-4000-8000-000000000001';
  if v_zone <> 'America/New_York' then
    raise exception 'A second browser changed the captured account time zone';
  end if;

  v_state := jsonb_build_object(
    'people', jsonb_build_array(),
    'prayers', jsonb_build_array(),
    'personDetails', jsonb_build_array(
      jsonb_build_object('personId', 'person-a', 'photoDataUrl', v_photo),
      jsonb_build_object('personId', 'person-b', 'photoDataUrl', v_photo)
    ),
    'datedRhythmCompletions', jsonb_build_array(
      jsonb_build_object('id', 'completion-a', 'rhythmId', 'rhythm-a')
    ),
    'timeBlocks', jsonb_build_object(
      'blocks', jsonb_build_array(
        jsonb_build_object('id', 'test-block', 'name', 'Test block', 'start', '12:00')
      ),
      'sleepStart', '22:00'
    ),
    'strength', jsonb_build_object(
      'workouts', jsonb_build_array(
        jsonb_build_object(
          'id', 'workout-a',
          'rhythmId', 'rhythm-a',
          'completionId', 'completion-a'
        )
      )
    ),
    'tend2AuthenticatedEnvelope', v_envelope
  );
  select revision, updated_at
    into v_revision, v_updated_at
    from public.tend_save_user_state(v_state, 0, 1);
  if v_revision <> 1 then
    raise exception 'Synthetic account save did not create its first revision';
  end if;
  if exists (
    select 1 from private.tend_backup_source_versions
     where user_id = 'a0000000-0000-4000-8000-000000000001'
  ) then
    raise exception 'The migration captured account data before activation';
  end if;
  if (select state from private.tend_backup_status
       where user_id = 'a0000000-0000-4000-8000-000000000001') <> 'waiting' then
    raise exception 'Disabled backup status was not reported as waiting';
  end if;

  update private.tend_backup_capacity set enabled = true where singleton;
  perform public.tend_initialize_account_backups('America/New_York');
  if (select count(*) from private.tend_backup_assets
       where user_id = 'a0000000-0000-4000-8000-000000000001') <> 1 then
    raise exception 'Repeated synthetic photos were not deduplicated (assets %, status %, code %)',
      (select count(*) from private.tend_backup_assets
        where user_id = 'a0000000-0000-4000-8000-000000000001'),
      (select state from private.tend_backup_status
        where user_id = 'a0000000-0000-4000-8000-000000000001'),
      (select last_error_code from private.tend_backup_status
        where user_id = 'a0000000-0000-4000-8000-000000000001');
  end if;
  if (select count(*) from private.tend_backup_payload_assets
       where user_id = 'a0000000-0000-4000-8000-000000000001') <> 1 then
    raise exception 'Repeated photos created duplicate payload references';
  end if;
  if (select count(*) from private.tend_backup_source_versions
       where user_id = 'a0000000-0000-4000-8000-000000000001'
         and revision = 1) <> 1 then
    raise exception 'The successful canonical save was not journaled';
  end if;
  if (select state from private.tend_backup_status
       where user_id = 'a0000000-0000-4000-8000-000000000001') <> 'ready' then
    raise exception 'Successful backup source journaling was not reported';
  end if;
end;
$$;

do $$
declare
  v_user_id uuid := 'c0000000-0000-4000-8000-000000000003';
  v_state jsonb;
  v_revision bigint;
  v_now timestamptz := clock_timestamp();
  v_captured integer;
begin
  perform set_config('request.jwt.claim.sub', v_user_id::text, true);
  v_state := jsonb_build_object(
    'people', jsonb_build_array(),
    'prayers', jsonb_build_array(),
    'tend2AuthenticatedEnvelope', jsonb_build_object(
      'format', 'tend.synthetic-preview',
      'schemaVersion', 65,
      'data', jsonb_build_object(
        'people', jsonb_build_array(),
        'personDetails', jsonb_build_array(),
        'savedRhythms', jsonb_build_array(),
        'datedRhythmCompletions', jsonb_build_array(),
        'timeBlocks', jsonb_build_object(
          'blocks', jsonb_build_array(
            jsonb_build_object('id', 'test-block', 'name', 'Test block', 'start', '00:00')
          ),
          'sleepStart', '22:00'
        ),
        'strength', jsonb_build_object('workouts', jsonb_build_array())
      )
    )
  );
  select revision into strict v_revision
    from public.tend_save_user_state(v_state, 1, 1);
  if v_revision <> 2 then
    raise exception 'Synthetic scheduler account state was not saved';
  end if;

  perform public.tend_initialize_account_backups('UTC');
  perform set_config(
    'request.jwt.claim.sub',
    'b0000000-0000-4000-8000-000000000002',
    true
  );
  update public.tend_user_state
     set revision = 3,
         updated_at = v_now
   where user_id = v_user_id;
  if exists (
    select 1
      from private.tend_backup_source_versions
     where user_id = v_user_id and revision = 3
  ) then
    raise exception 'Mismatched request identity journaled another account save';
  end if;

  perform set_config('request.jwt.claim.sub', v_user_id::text, true);
  update public.tend_user_state
     set revision = 4,
         updated_at = v_now + interval '1 second'
   where user_id = v_user_id;
  if not exists (
    select 1
      from private.tend_backup_source_versions
     where user_id = v_user_id and revision = 4
  ) then
    raise exception 'Matching request identity failed to journal the account save';
  end if;

  update private.tend_backup_settings
     set time_zone_updated_at = v_now - interval '7 days',
         time_block_settings = v_state #> '{tend2AuthenticatedEnvelope,data,timeBlocks}',
         time_blocks_updated_at = v_now - interval '7 days'
   where user_id = v_user_id;
  update private.tend_backup_source_versions
     set saved_at = v_now - interval '2 days'
   where user_id = v_user_id;

  perform set_config('request.jwt.claim.sub', '', true);
  perform set_config('request.jwt.claims', '', true);
  v_captured := private.tend_backup_scheduled_run();
  if v_captured < 1 then
    raise exception 'Scheduled capture did not run without JWT claims';
  end if;
  if not exists (
    select 1
      from private.tend_backup_labels
     where user_id = v_user_id
       and kind = 'daily'
       and status = 'ready'
  ) then
    raise exception 'Scheduler did not create a ready backup without JWT claims';
  end if;
end;
$$;

do $$
declare
  v_now timestamptz := clock_timestamp();
  v_local_date date := (v_now at time zone 'UTC')::date + 10;
  v_boundary timestamptz;
  v_next_boundary timestamptz;
  v_original_state jsonb;
  v_later_state jsonb;
  v_payload_hash text;
  v_asset_hash text;
  v_payload_integrity_error text;
  v_photo_integrity_error text;
  v_label private.tend_backup_labels%rowtype;
  v_preview jsonb;
  v_before_state jsonb;
  v_after_state jsonb;
begin
  v_boundary := private.tend_backup_local_boundary(v_local_date, '11:30', 'UTC');
  select state into strict v_original_state
    from public.tend_user_state
   where user_id = 'a0000000-0000-4000-8000-000000000001';
  v_later_state := jsonb_set(v_original_state, '{strength,workouts,0,id}', '"workout-later"');

  update private.tend_backup_settings
     set time_zone = 'UTC',
         time_zone_updated_at = v_boundary - interval '1 day',
         time_block_settings = (
           select document #> '{tend2AuthenticatedEnvelope,data,timeBlocks}'
             from private.tend_backup_payloads
            where user_id = 'a0000000-0000-4000-8000-000000000001'
         ),
         time_blocks_updated_at = v_boundary - interval '1 day'
   where user_id = 'a0000000-0000-4000-8000-000000000001';

  update private.tend_backup_source_versions
     set saved_at = v_boundary - interval '1 second'
   where user_id = 'a0000000-0000-4000-8000-000000000001' and revision = 1;
  perform private.tend_backup_capture_source(
    'a0000000-0000-4000-8000-000000000001',
    2,
    1,
    v_boundary + interval '1 second',
    'UTC',
    v_later_state
  );
  select payload_hash into strict v_payload_hash
    from private.tend_backup_source_versions
   where user_id = 'a0000000-0000-4000-8000-000000000001' and revision = 1;

  perform private.tend_backup_dispatch(v_boundary + interval '5 minutes');

  select * into strict v_label
    from private.tend_backup_labels
   where user_id = 'a0000000-0000-4000-8000-000000000001'
     and kind = 'block'
     and local_date = v_local_date
     and block_id = 'lunch';
  if v_label.source_revision <> 1 or v_label.payload_hash <> v_payload_hash then
    raise exception 'Delayed processing selected a later source revision instead of the boundary version';
  end if;

  select state into strict v_before_state
    from public.tend_user_state
   where user_id = 'a0000000-0000-4000-8000-000000000001';
  v_preview := public.tend_preview_account_backup(v_label.id);
  if not (v_preview ?& array[
    'id', 'kind', 'localDate', 'blockId', 'timeZone', 'boundaryAt',
    'sourceRevision', 'sourceSchemaVersion', 'archiveFormatVersion',
    'status', 'unavailableReason', 'protected', 'sourceState'
  ]) then
    raise exception 'Authenticated preview RPC omitted required frontend contract fields';
  end if;
  if v_preview ->> 'status' is distinct from v_label.status
    or v_preview ->> 'unavailableReason' is distinct from v_label.unavailable_reason
    or v_preview ->> 'protected' is distinct from v_label.protected::text
    or (v_preview ->> 'sourceSchemaVersion')::integer <> 1
    or (v_preview ->> 'archiveFormatVersion')::integer <> 1 then
    raise exception 'Authenticated preview RPC returned incorrect label or version metadata';
  end if;
  select state into strict v_after_state
    from public.tend_user_state
   where user_id = 'a0000000-0000-4000-8000-000000000001';
  if v_after_state is distinct from v_before_state then
    raise exception 'Read-only backup preview changed canonical account data';
  end if;
  if v_preview #>> '{sourceState,personDetails,0,photoDataUrl}'
      <> 'data:image/jpeg;base64,/9j/2Q=='
    or v_preview #>> '{sourceState,personDetails,1,photoDataUrl}'
      <> 'data:image/jpeg;base64,/9j/2Q==' then
    raise exception 'Read-only preview failed to reconstruct deduplicated photos';
  end if;
  if v_preview #>> '{sourceState,strength,workouts,0,completionId}'
      <> 'completion-a' then
    raise exception 'Read-only preview lost the workout completion relationship';
  end if;

  begin
    update private.tend_backup_payloads
       set document = jsonb_set(document, '{syntheticIntegrityProbe}', 'true'::jsonb, true)
     where user_id = v_label.user_id and payload_hash = v_label.payload_hash;
    perform public.tend_preview_account_backup(v_label.id);
  exception when sqlstate '22000' then
    get stacked diagnostics v_payload_integrity_error = message_text;
  end;
  if v_payload_integrity_error <> 'Backup payload integrity check failed' then
    raise exception 'Preview did not reject a payload whose stored content hash changed';
  end if;

  select asset_hash into strict v_asset_hash
    from private.tend_backup_payload_assets
   where user_id = v_label.user_id and payload_hash = v_label.payload_hash
   order by asset_hash
   limit 1;
  begin
    update private.tend_backup_assets
       set image_bytes = pg_catalog.decode('ffd8ff', 'hex')
     where user_id = v_label.user_id and sha256 = v_asset_hash;
    perform public.tend_preview_account_backup(v_label.id);
  exception when sqlstate '22000' then
    get stacked diagnostics v_photo_integrity_error = message_text;
  end;
  if v_photo_integrity_error <> 'Backup photo integrity check failed' then
    raise exception 'Preview did not reject a photo asset whose content hash changed';
  end if;

  v_next_boundary := private.tend_backup_local_boundary(
    v_local_date + 1, '12:00', 'UTC'
  );
  perform private.tend_backup_dispatch(v_next_boundary + interval '5 minutes');
  if exists (
    select 1 from private.tend_backup_labels
     where user_id = 'a0000000-0000-4000-8000-000000000001'
       and kind = 'block'
       and local_date = v_local_date + 1
  ) then
    raise exception 'An unchanged time block created a duplicate checkpoint';
  end if;
end;
$$;

select set_config(
  'test.backup_label_id',
  (
    select id::text
      from private.tend_backup_labels
     where user_id = 'a0000000-0000-4000-8000-000000000001'
       and kind = 'daily'
       and status = 'ready'
     order by boundary_at desc
     limit 1
  ),
  false
);
select set_config(
  'request.jwt.claim.sub',
  'a0000000-0000-4000-8000-000000000001',
  false
);
set role authenticated;
do $$
declare
  v_label_id uuid := current_setting('test.backup_label_id')::uuid;
  v_result jsonb;
  v_denied boolean := false;
begin
  v_result := public.tend_list_account_backups();
  if not exists (
    select 1
      from jsonb_array_elements(v_result -> 'labels') label
     where label ->> 'id' = v_label_id::text
  ) then
    raise exception 'Authenticated Account A could not list its own backup';
  end if;
  v_result := public.tend_preview_account_backup(v_label_id);
  if v_result ->> 'id' <> v_label_id::text then
    raise exception 'Authenticated Account A could not preview its own backup';
  end if;
  v_result := public.tend_set_backup_time_zone('America/New_York');
  if v_result ->> 'timeZone' <> 'America/New_York' then
    raise exception 'Authenticated Account A could not update its own backup setting';
  end if;

  perform set_config(
    'request.jwt.claim.sub',
    'b0000000-0000-4000-8000-000000000002',
    true
  );
  v_result := public.tend_list_account_backups();
  if exists (
    select 1
      from jsonb_array_elements(v_result -> 'labels') label
     where label ->> 'id' = v_label_id::text
  ) then
    raise exception 'Authenticated Account B listed Account A backup data';
  end if;
  begin
    perform public.tend_preview_account_backup(v_label_id);
  exception when sqlstate 'P0002' then
    v_denied := true;
  end;
  if not v_denied then
    raise exception 'Authenticated Account B previewed Account A backup data';
  end if;
end;
$$;
reset role;

do $$
declare
  v_label_id uuid;
  v_before_boundary timestamptz;
  v_before_zone text;
  v_result jsonb;
  v_unauthorized boolean := false;
begin
  select id, boundary_at, time_zone
    into strict v_label_id, v_before_boundary, v_before_zone
    from private.tend_backup_labels
   where user_id = 'a0000000-0000-4000-8000-000000000001'
     and kind = 'daily'
     and status = 'ready';

  perform set_config('request.jwt.claim.sub', 'b0000000-0000-4000-8000-000000000002', true);
  v_result := public.tend_initialize_account_backups('Europe/Paris');
  if v_result ->> 'timeZone' <> 'Europe/Paris' then
    raise exception 'Account B did not receive its own time-zone setting';
  end if;

  begin
    perform public.tend_preview_account_backup(v_label_id);
  exception when sqlstate 'P0002' then
    v_unauthorized := true;
  end;
  if not v_unauthorized then
    raise exception 'Account B could preview Account A backup data';
  end if;

  perform set_config('request.jwt.claim.sub', 'a0000000-0000-4000-8000-000000000001', true);
  v_result := public.tend_set_backup_time_zone('Europe/Paris');
  if v_result ->> 'timeZone' <> 'Europe/Paris' then
    raise exception 'Manual time-zone change was not persisted';
  end if;
  if not exists (
    select 1
      from private.tend_backup_labels
     where id = v_label_id
       and boundary_at = v_before_boundary
       and time_zone = v_before_zone
       and time_zone = 'UTC'
  ) then
    raise exception 'Manual time-zone change relabeled an existing backup';
  end if;
end;
$$;

do $$
declare
  v_user_id uuid := 'b0000000-0000-4000-8000-000000000002';
  v_state jsonb;
  v_revision bigint;
  v_updated_at timestamptz;
  v_photo text := 'data:image/jpeg;base64,/9j/2Q==';
begin
  perform set_config('request.jwt.claim.sub', v_user_id::text, true);
  v_state := jsonb_build_object(
    'people', jsonb_build_array(),
    'prayers', jsonb_build_array(),
    'tend2AuthenticatedEnvelope', jsonb_build_object(
      'format', 'tend.synthetic-preview',
      'schemaVersion', 65,
      'data', jsonb_build_object(
        'people', jsonb_build_array(),
        'personDetails', jsonb_build_array(
          jsonb_build_object('personId', 'person-b', 'photoDataUrl', v_photo)
        ),
        'savedRhythms', jsonb_build_array(),
        'datedRhythmCompletions', jsonb_build_array(),
        'timeBlocks', jsonb_build_object(
          'blocks', jsonb_build_array(
            jsonb_build_object('id', 'test-block', 'name', 'Test block', 'start', '12:00')
          ),
          'sleepStart', '22:00'
        ),
        'strength', jsonb_build_object('workouts', jsonb_build_array())
      )
    )
  );
  select revision, updated_at
    into v_revision, v_updated_at
    from public.tend_save_user_state(v_state, 0, 1);
  if v_revision <> 1 then
    raise exception 'Account B synthetic save failed';
  end if;
  if (select count(*) from private.tend_backup_assets where sha256 = (
    select sha256 from private.tend_backup_assets
     where user_id = 'a0000000-0000-4000-8000-000000000001'
  )) <> 2 then
    raise exception 'Identical photos were not isolated by account ownership';
  end if;
end;
$$;

do $$
declare
  v_original_state jsonb;
  v_saved_state jsonb;
  v_revision bigint;
  v_updated_at timestamptz;
  v_user_id uuid := 'a0000000-0000-4000-8000-000000000001';
begin
  perform set_config('request.jwt.claim.sub', v_user_id::text, true);
  update private.tend_backup_capacity
     set maximum_account_bytes = 1
   where singleton;
  select state into strict v_original_state
    from public.tend_user_state where user_id = v_user_id;
  v_saved_state := jsonb_set(
    v_original_state,
    '{newSyntheticField}',
    '"primary save must survive backup capacity"'
  );
  select revision, updated_at
    into v_revision, v_updated_at
    from public.tend_save_user_state(v_saved_state, 1, 1);
  if v_revision <> 2 then
    raise exception 'Backup capacity failure rolled back the account save';
  end if;
  if (select state from private.tend_backup_status where user_id = v_user_id) <> 'unavailable'
    or (select last_error_code from private.tend_backup_status where user_id = v_user_id)
      <> 'capacity-reached' then
    raise exception 'Backup capacity failure was not surfaced separately';
  end if;
  if (select state from public.tend_user_state where user_id = v_user_id)
      ->> 'newSyntheticField' <> 'primary save must survive backup capacity' then
    raise exception 'The canonical save did not persist after backup capacity was reached';
  end if;
end;
$$;

do $$
declare
  v_label private.tend_backup_labels%rowtype;
  v_cleanup_at timestamptz := clock_timestamp() + interval '60 days';
begin
  select * into strict v_label
    from private.tend_backup_labels
   where user_id = 'a0000000-0000-4000-8000-000000000001'
     and kind = 'daily'
     and status = 'ready'
   order by boundary_at
   limit 1;
  insert into private.tend_backup_labels (
    user_id, kind, local_date, time_zone, boundary_at, source_revision,
    payload_hash, status, protected
  )
  values (
    v_label.user_id,
    'pre-restore',
    v_label.local_date,
    v_label.time_zone,
    v_label.boundary_at,
    v_label.source_revision,
    v_label.payload_hash,
    'ready',
    true
  );
  insert into private.tend_backup_labels (
    user_id, kind, local_date, time_zone, boundary_at, source_revision,
    payload_hash, status, protected
  )
  values (
    v_label.user_id,
    'daily',
    v_label.local_date - 30,
    v_label.time_zone,
    v_label.boundary_at - interval '30 days',
    v_label.source_revision,
    v_label.payload_hash,
    'ready',
    false
  );

  perform private.tend_backup_dispatch(v_cleanup_at);
  if exists (
    select 1 from private.tend_backup_labels
     where user_id = v_label.user_id
       and kind = 'daily'
       and local_date = v_label.local_date - 30
  ) then
    raise exception 'Retention cleanup kept expired daily history';
  end if;
  if not exists (
    select 1 from private.tend_backup_labels
     where user_id = v_label.user_id
       and kind = 'pre-restore'
       and protected
  ) then
    raise exception 'Retention cleanup deleted a protected recovery copy';
  end if;
  if not exists (
    select 1 from public.tend_user_state
     where user_id = v_label.user_id
  ) then
    raise exception 'Retention cleanup deleted current canonical account state';
  end if;
end;
$$;

do $$
declare
  v_month_start date := date_trunc('month', clock_timestamp() at time zone 'UTC')::date;
  v_before_bytes bigint;
  v_after_bytes bigint;
  v_rejected boolean := false;
begin
  select response_bytes
    into v_before_bytes
    from private.tend_backup_response_usage
   where month_start = v_month_start;
  update private.tend_backup_capacity
     set maximum_response_bytes_per_month = 1
   where singleton;
  begin
    perform public.tend_list_account_backups();
  exception when sqlstate '54000' then
    v_rejected := true;
  end;
  if not v_rejected then
    raise exception 'Automatic backup reads exceeded the response budget';
  end if;
  select response_bytes
    into v_after_bytes
    from private.tend_backup_response_usage
   where month_start = v_month_start;
  if coalesce(v_after_bytes, 0) <> coalesce(v_before_bytes, 0) then
    raise exception 'Rejected response bytes were charged to the monthly budget';
  end if;
end;
$$;

do $$
declare
  v_spring_midnight timestamptz;
  v_spring_block timestamptz;
  v_fall_ambiguous timestamptz;
begin
  v_spring_midnight := private.tend_backup_local_boundary(
    date '2026-03-08', '00:00', 'America/New_York'
  );
  v_spring_block := private.tend_backup_local_boundary(
    date '2026-03-08', '03:00', 'America/New_York'
  );
  v_fall_ambiguous := private.tend_backup_local_boundary(
    date '2026-11-01', '01:30', 'America/New_York'
  );
  if v_spring_midnight <> timestamptz '2026-03-08 05:00:00+00'
    or v_spring_block <> timestamptz '2026-03-08 07:00:00+00'
    or v_fall_ambiguous <> timestamptz '2026-11-01 06:30:00+00' then
    raise exception 'IANA boundary conversion failed across daylight-saving changes';
  end if;
end;
$$;

\ir automatic_account_backup_retention_proposal.sql

create function public.tend_test_reject_backup_source()
returns trigger
language plpgsql
as $$
begin
  if new.user_id = '90000000-0000-4000-8000-000000000007'
    and current_setting('tend.test.fail_backup_source', true) = 'true' then
    raise exception 'synthetic backup source failure';
  end if;
  return new;
end;
$$;

create trigger tend_test_reject_backup_source
  before insert on private.tend_backup_source_versions
  for each row execute function public.tend_test_reject_backup_source();

create function public.tend_test_reject_backup_status()
returns trigger
language plpgsql
as $$
begin
  if new.user_id = '90000000-0000-4000-8000-000000000007'
    and current_setting('tend.test.fail_backup_status', true) = 'true' then
    raise exception 'synthetic backup status failure' using errcode = '42501';
  end if;
  return new;
end;
$$;

create trigger tend_test_reject_backup_status
  before insert or update on private.tend_backup_status
  for each row execute function public.tend_test_reject_backup_status();

select set_config('tend.test.resilience_base_state', :'backup_preview_envelope', false)
\gset

do $$
declare
  v_user_id uuid := '90000000-0000-4000-8000-000000000007';
  v_state jsonb;
  v_result jsonb;
  v_revision bigint;
  v_error text;
  v_status jsonb;
  v_protected_labels_before bigint;
  v_assets_before bigint;
begin
  select count(*) into v_protected_labels_before
    from private.tend_backup_labels
   where user_id = 'a0000000-0000-4000-8000-000000000001'
     and protected;
  select count(*) into v_assets_before
    from private.tend_backup_assets
   where user_id = 'a0000000-0000-4000-8000-000000000001';

  update private.tend_backup_capacity
     set enabled = true,
         maximum_total_bytes = 134217728,
         maximum_account_bytes = 33554432,
         maximum_database_bytes = 405692000,
         maximum_response_bytes_per_month = 268435456
   where singleton;
  perform set_config('request.jwt.claim.sub', v_user_id::text, true);
  perform public.tend_initialize_account_backups('UTC');

  v_state := jsonb_build_object(
    'tend2AuthenticatedEnvelope',
    current_setting('tend.test.resilience_base_state')::jsonb
  ) || jsonb_build_object('revisionMarker', 1);
  select revision into strict v_revision
    from public.tend_save_user_state(v_state, 0, 1);
  if v_revision <> 1 then
    raise exception 'The resilience account initial save did not commit';
  end if;
  v_error := null;
  begin
    perform private.tend_backup_capture_source(
      v_user_id,
      1,
      1,
      (select updated_at from public.tend_user_state where user_id = v_user_id),
      (select time_zone from private.tend_backup_settings where user_id = v_user_id),
      v_state
    );
    raise exception 'rollback source validation probe' using errcode = 'P0002';
  exception when others then
    get stacked diagnostics v_error = message_text;
  end;
  if v_error <> 'rollback source validation probe' then
    raise exception 'The resilience source fixture is invalid: %', v_error;
  end if;
  v_error := null;

  perform set_config('tend.test.fail_backup_source', 'true', true);
  v_state := jsonb_set(v_state, '{revisionMarker}', '2'::jsonb);
  select revision into strict v_revision
    from public.tend_save_user_state(v_state, 1, 1);
  perform set_config('tend.test.fail_backup_source', 'false', true);
  if v_revision <> 2
    or (select state from public.tend_user_state where user_id = v_user_id) <> v_state then
    raise exception 'An unexpected backup capture failure rolled back the account save';
  end if;

  v_result := public.tend_list_account_backups();
  v_status := v_result -> 'status';
  if v_status ->> 'state' <> 'unavailable'
    or v_status ->> 'lastErrorCode' <> 'backup-capture-failed'
    or (v_status ->> 'latestAccountRevision')::bigint <> 2
    or (v_status ->> 'latestSourceRevision')::bigint <> 1
    or v_status ->> 'latestCaptureGapErrorCode' <> 'backup-capture-failed'
    or v_status ->> 'hasUnresolvedCaptureGap' <> 'true' then
    raise exception 'The failed capture status did not describe the unprotected revision: %', v_status;
  end if;

  v_state := jsonb_set(v_state, '{revisionMarker}', '3'::jsonb);
  select revision into strict v_revision
    from public.tend_save_user_state(v_state, 2, 1);
  if v_revision <> 3 then
    raise exception 'The later account save after a failed capture did not commit';
  end if;
  v_result := public.tend_list_account_backups();
  v_status := v_result -> 'status';
  if v_status ->> 'state' <> 'ready'
    or (v_status ->> 'latestAccountRevision')::bigint <> 3
    or (v_status ->> 'latestSourceRevision')::bigint <> 3
    or v_status ->> 'hasUnresolvedCaptureGap' <> 'false'
    or v_status -> 'latestCaptureGapErrorCode' <> 'null'::jsonb then
    raise exception 'A later successful capture did not resolve the recorded gap';
  end if;

  revoke select on private.tend_backup_capacity from tend_backup_worker;
  v_state := jsonb_set(v_state, '{revisionMarker}', '4'::jsonb);
  begin
    select revision into strict v_revision
      from public.tend_save_user_state(v_state, 3, 1);
  exception when others then
    v_error := sqlerrm;
  end;
  grant select on private.tend_backup_capacity to tend_backup_worker;
  if v_error is not null or v_revision <> 4
    or (select state from public.tend_user_state where user_id = v_user_id) <> v_state then
    raise exception 'A backup permission failure prevented the account save: %', v_error;
  end if;
  v_result := public.tend_list_account_backups();
  v_status := v_result -> 'status';
  if (v_status ->> 'latestAccountRevision')::bigint <> 4
    or (v_status ->> 'latestSourceRevision')::bigint <> 3 then
    raise exception 'The backup status did not expose a permission-failed revision gap';
  end if;

  update private.tend_backup_capacity
     set maximum_account_bytes = 1
   where singleton;
  perform set_config('tend.test.fail_backup_status', 'true', true);
  v_state := jsonb_set(v_state, '{revisionMarker}', '5'::jsonb);
  select revision into strict v_revision
    from public.tend_save_user_state(v_state, 4, 1);
  perform set_config('tend.test.fail_backup_status', 'false', true);
  if v_revision <> 5
    or (select state from public.tend_user_state where user_id = v_user_id) <> v_state then
    raise exception 'Failure to record backup status rolled back the account save';
  end if;
  v_result := public.tend_list_account_backups();
  v_status := v_result -> 'status';
  if (v_status ->> 'latestAccountRevision')::bigint <> 5
    or (v_status ->> 'latestSourceRevision')::bigint <> 3
    or v_status ->> 'hasUnresolvedCaptureGap' <> 'true'
    or v_status ->> 'latestCaptureGapErrorCode' <> 'capacity-reached' then
    raise exception 'The backup gap was not retained when status recording failed';
  end if;

  update private.tend_backup_capacity
     set maximum_account_bytes = 33554432
   where singleton;
  v_state := jsonb_set(v_state, '{revisionMarker}', '6'::jsonb);
  select revision into strict v_revision
    from public.tend_save_user_state(v_state, 5, 1);
  if v_revision <> 6 then
    raise exception 'The successful post-failure account save did not commit';
  end if;
  v_result := public.tend_list_account_backups();
  v_status := v_result -> 'status';
  if v_status ->> 'state' <> 'ready'
    or (v_status ->> 'latestAccountRevision')::bigint <> 6
    or (v_status ->> 'latestSourceRevision')::bigint <> 6
    or v_status ->> 'hasUnresolvedCaptureGap' <> 'false'
    or v_status -> 'latestCaptureGapErrorCode' <> 'null'::jsonb then
    raise exception 'The latest successful capture did not restore backup coverage';
  end if;

  if (select count(*) from private.tend_backup_labels
       where user_id = 'a0000000-0000-4000-8000-000000000001'
         and protected) <> v_protected_labels_before
    or (select count(*) from private.tend_backup_assets
         where user_id = 'a0000000-0000-4000-8000-000000000001')
       <> v_assets_before then
    raise exception 'Synthetic account saves changed another account backup or assets';
  end if;
end;
$$;

drop trigger tend_test_reject_backup_source on private.tend_backup_source_versions;
drop function public.tend_test_reject_backup_source();
drop trigger tend_test_reject_backup_status on private.tend_backup_status;
drop function public.tend_test_reject_backup_status();

select set_config(
  'request.jwt.claim.sub',
  '90000000-0000-4000-8000-000000000007',
  false
);
set role authenticated;
do $$
declare
  v_state jsonb;
  v_revision bigint;
begin
  select state, revision
    into strict v_state, v_revision
    from public.tend_user_state
   where user_id = auth.uid();
  if v_revision <> 6 or v_state ->> 'revisionMarker' <> '6' then
    raise exception 'A second authenticated device could not read the committed revision';
  end if;
end;
$$;
reset role;

\ir historical_backup_restore.sql
\ir protected_restore_retention_capacity.sql

select 'automatic account backup SQL integration assertions passed' as result;
revoke tend_backup_worker from :"migration_executor";
do $$
begin
  if exists (
    select 1
      from pg_catalog.pg_auth_members membership
     where membership.roleid = 'tend_backup_worker'::regrole
       and membership.member = current_user::regrole
  ) then
    raise exception 'The migration executor retained temporary backup-worker membership';
  end if;
end;
$$;
