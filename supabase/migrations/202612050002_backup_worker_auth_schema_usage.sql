begin;

do $$
begin
  if not exists (
    select 1
      from pg_catalog.pg_roles
     where rolname = 'tend_backup_worker'
  ) then
    raise exception 'The restricted backup worker role is missing'
      using errcode = '42501';
  end if;
  if not has_schema_privilege('tend_backup_worker', 'private', 'usage') then
    raise exception 'The restricted backup worker cannot access its private schema'
      using errcode = '42501';
  end if;
end;
$$;

do $$
begin
  if exists (
    select 1
      from pg_catalog.pg_namespace namespace
      cross join lateral pg_catalog.aclexplode(
        coalesce(
          namespace.nspacl,
          pg_catalog.acldefault('n', namespace.nspowner)
        )
      ) privilege
      join pg_catalog.pg_roles worker
        on worker.oid = privilege.grantee
     where namespace.nspname = 'auth'
       and worker.rolname = 'tend_backup_worker'
       and privilege.privilege_type = 'USAGE'
  ) then
    execute 'revoke usage on schema auth from tend_backup_worker';
  end if;
  if exists (
    select 1
      from pg_catalog.pg_proc function
      cross join lateral pg_catalog.aclexplode(
        coalesce(
          function.proacl,
          pg_catalog.acldefault('f', function.proowner)
        )
      ) privilege
      join pg_catalog.pg_roles worker
        on worker.oid = privilege.grantee
     where function.oid = 'auth.uid()'::regprocedure
       and worker.rolname = 'tend_backup_worker'
       and privilege.privilege_type = 'EXECUTE'
  ) then
    execute 'revoke execute on function auth.uid() from tend_backup_worker';
  end if;
end;
$$;

do $$
declare
  v_executor_name name := current_user;
  v_executor_oid oid;
  v_worker_oid oid;
  v_can_set_worker_role boolean;
  v_executor_is_grantor boolean;
  v_original_admin_option boolean;
  v_original_inherit_option boolean;
  v_original_set_option boolean;
  v_membership_cleanup text := '';
  v_membership_snapshot jsonb;
begin
  select oid into v_executor_oid
    from pg_catalog.pg_roles
   where rolname = v_executor_name;
  select oid into v_worker_oid
    from pg_catalog.pg_roles
   where rolname = 'tend_backup_worker';

  execute
    'select coalesce(jsonb_agg(to_jsonb(membership) order by membership.grantor), ''[]''::jsonb)
       from pg_catalog.pg_auth_members membership
      where membership.roleid = $1
        and membership.member = $2'
    into v_membership_snapshot
    using v_worker_oid, v_executor_oid;

  perform pg_catalog.set_config(
    'tend.backup_worker_executor',
    v_executor_name::text,
    true
  );
  perform pg_catalog.set_config(
    'tend.backup_worker_executor_oid',
    v_executor_oid::text,
    true
  );
  perform pg_catalog.set_config(
    'tend.backup_worker_oid',
    v_worker_oid::text,
    true
  );
  perform pg_catalog.set_config(
    'tend.backup_worker_membership_snapshot',
    v_membership_snapshot::text,
    true
  );

  if not exists (
    select 1
      from pg_catalog.pg_auth_members
     where roleid = v_worker_oid
       and member = v_executor_oid
  ) then
    if current_setting('server_version_num')::integer >= 160000 then
      execute pg_catalog.format(
        'grant tend_backup_worker to %I with admin false inherit false set true',
        v_executor_name
      );
    else
      execute pg_catalog.format(
        'grant tend_backup_worker to %I',
        v_executor_name
      );
    end if;
    v_membership_cleanup := 'revoke';
  elsif current_setting('server_version_num')::integer >= 160000 then
    execute
      'select coalesce(bool_or(set_option), false),
              coalesce(bool_or(grantor = $3), false),
              coalesce(bool_or(admin_option) filter (where grantor = $3), false),
              coalesce(bool_or(inherit_option) filter (where grantor = $3), false),
              coalesce(bool_or(set_option) filter (where grantor = $3), false)
         from pg_catalog.pg_auth_members
        where roleid = $1
          and member = $2'
      into v_can_set_worker_role,
           v_executor_is_grantor,
           v_original_admin_option,
           v_original_inherit_option,
           v_original_set_option
      using v_worker_oid, v_executor_oid, v_executor_oid;

    if not v_can_set_worker_role then
      if v_executor_is_grantor then
        execute pg_catalog.format(
          'grant tend_backup_worker to %I with set true',
          v_executor_name
        );
        perform pg_catalog.set_config(
          'tend.backup_worker_original_admin_option',
          v_original_admin_option::text,
          true
        );
        perform pg_catalog.set_config(
          'tend.backup_worker_original_inherit_option',
          v_original_inherit_option::text,
          true
        );
        perform pg_catalog.set_config(
          'tend.backup_worker_original_set_option',
          v_original_set_option::text,
          true
        );
        v_membership_cleanup := 'restore_options';
      else
        execute pg_catalog.format(
          'grant tend_backup_worker to %I with admin false inherit false set true',
          v_executor_name
        );
        v_membership_cleanup := 'revoke';
      end if;
    end if;
  end if;

  perform pg_catalog.set_config(
    'tend.backup_worker_membership_cleanup',
    v_membership_cleanup,
    true
  );
end;
$$;

grant create on schema private, public to tend_backup_worker;
set local role tend_backup_worker;

create or replace function private.tend_backup_request_user_id()
returns uuid
language sql
stable
set search_path = ''
as $$
  select coalesce(
    nullif(pg_catalog.current_setting('request.jwt.claim.sub', true), ''),
    (
      nullif(pg_catalog.current_setting('request.jwt.claims', true), '')::jsonb
      ->> 'sub'
    )
  )::uuid;
$$;

revoke all on function private.tend_backup_request_user_id()
  from public, anon, authenticated;

do $$
declare
  v_function record;
  v_definition text;
begin
  for v_function in
    select function.oid
      from pg_catalog.pg_proc function
      join pg_catalog.pg_namespace namespace
        on namespace.oid = function.pronamespace
      join pg_catalog.pg_roles owner_role
        on owner_role.oid = function.proowner
     where namespace.nspname in ('private', 'public')
       and owner_role.rolname = 'tend_backup_worker'
       and position('auth.uid()' in function.prosrc) > 0
  loop
    v_definition := pg_catalog.pg_get_functiondef(v_function.oid);
    execute pg_catalog.replace(
      v_definition,
      'auth.uid()',
      'private.tend_backup_request_user_id()'
    );
  end loop;
end;
$$;

reset role;
revoke create on schema private, public from tend_backup_worker;
do $$
declare
  v_executor_name name := current_setting(
    'tend.backup_worker_executor',
    true
  );
  v_membership_cleanup text := current_setting(
    'tend.backup_worker_membership_cleanup',
    true
  );
begin
  if v_membership_cleanup in ('revoke', 'restore_options') then
    execute pg_catalog.format('set local role %I', v_executor_name);
    if v_membership_cleanup = 'revoke' then
      execute pg_catalog.format(
        'revoke tend_backup_worker from %I',
        v_executor_name
      );
    else
      execute pg_catalog.format(
        'grant tend_backup_worker to %I with admin %s inherit %s set %s',
        v_executor_name,
        current_setting('tend.backup_worker_original_admin_option', true),
        current_setting('tend.backup_worker_original_inherit_option', true),
        current_setting('tend.backup_worker_original_set_option', true)
      );
    end if;
    execute 'reset role';
  end if;
end;
$$;

drop policy if exists "Backup worker reads own state" on public.tend_user_state;
create policy "Backup worker reads own state"
  on public.tend_user_state for select to tend_backup_worker
  using (user_id = (select private.tend_backup_request_user_id()));

do $$
declare
  v_executor_oid oid := current_setting(
    'tend.backup_worker_executor_oid',
    true
  )::oid;
  v_worker_oid oid := current_setting('tend.backup_worker_oid', true)::oid;
  v_membership_snapshot jsonb := current_setting(
    'tend.backup_worker_membership_snapshot',
    true
  )::jsonb;
  v_membership_after jsonb;
begin
  execute
    'select coalesce(jsonb_agg(to_jsonb(membership) order by membership.grantor), ''[]''::jsonb)
       from pg_catalog.pg_auth_members membership
      where membership.roleid = $1
        and membership.member = $2'
    into v_membership_after
    using v_worker_oid, v_executor_oid;

  if has_schema_privilege('tend_backup_worker', 'private', 'create')
    or has_schema_privilege('tend_backup_worker', 'public', 'create') then
    raise exception 'The worker retained temporary schema privileges'
      using errcode = '42501';
  end if;
  if v_membership_after is distinct from v_membership_snapshot then
    raise exception 'The migration changed backup-worker membership state'
      using errcode = '42501';
  end if;
  if has_schema_privilege('tend_backup_worker', 'auth', 'usage')
    or has_schema_privilege('tend_backup_worker', 'auth', 'create')
    or has_table_privilege('tend_backup_worker', 'auth.users', 'select') then
    raise exception 'The backup worker retains unauthorized auth schema access'
      using errcode = '42501';
  end if;
  if exists (
    select 1
      from pg_catalog.pg_proc function
      cross join lateral pg_catalog.aclexplode(
        coalesce(
          function.proacl,
          pg_catalog.acldefault('f', function.proowner)
        )
      ) privilege
     where function.oid = 'auth.uid()'::regprocedure
       and privilege.grantee = (
         select oid from pg_catalog.pg_roles where rolname = 'tend_backup_worker'
       )
       and privilege.privilege_type = 'EXECUTE'
  ) then
    raise exception 'The backup worker retains a direct auth.uid() execute grant'
      using errcode = '42501';
  end if;
  if has_function_privilege(
    'authenticated',
    'private.tend_backup_request_user_id()',
    'execute'
  ) then
    raise exception 'Authenticated users can invoke the private identity helper'
      using errcode = '42501';
  end if;
  if exists (
    select 1
      from pg_catalog.pg_proc function
      join pg_catalog.pg_namespace namespace
        on namespace.oid = function.pronamespace
      join pg_catalog.pg_roles owner_role
        on owner_role.oid = function.proowner
     where namespace.nspname in ('private', 'public')
       and owner_role.rolname = 'tend_backup_worker'
       and position('auth.uid()' in function.prosrc) > 0
  ) then
    raise exception 'A backup worker function still depends on auth.uid()'
      using errcode = '42501';
  end if;
  if not exists (
    select 1
      from pg_catalog.pg_policy policy
      join pg_catalog.pg_class relation on relation.oid = policy.polrelid
      join pg_catalog.pg_namespace namespace on namespace.oid = relation.relnamespace
     where namespace.nspname = 'public'
       and relation.relname = 'tend_user_state'
       and policy.polname = 'Backup worker reads own state'
       and pg_catalog.pg_get_expr(policy.polqual, policy.polrelid)
         like '%tend_backup_request_user_id%'
  ) then
    raise exception 'The backup worker RLS policy does not use request identity'
      using errcode = '42501';
  end if;
end;
$$;

notify pgrst, 'reload schema';
commit;
