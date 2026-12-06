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

grant tend_backup_worker to current_user;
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
revoke tend_backup_worker from current_user;

drop policy if exists "Backup worker reads own state" on public.tend_user_state;
create policy "Backup worker reads own state"
  on public.tend_user_state for select to tend_backup_worker
  using (user_id = (select private.tend_backup_request_user_id()));

do $$
begin
  if has_schema_privilege('tend_backup_worker', 'private', 'create')
    or has_schema_privilege('tend_backup_worker', 'public', 'create')
    or exists (
      select 1
        from pg_catalog.pg_auth_members membership
        join pg_catalog.pg_roles worker on worker.oid = membership.roleid
        join pg_catalog.pg_roles executor on executor.oid = membership.member
       where worker.rolname = 'tend_backup_worker'
         and executor.rolname = current_user
    ) then
    raise exception 'The worker retained temporary schema or membership privileges'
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
