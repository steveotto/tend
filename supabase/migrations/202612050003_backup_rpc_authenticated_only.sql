begin;

do $$
declare
  v_function record;
begin
  for v_function in
    select signature
      from (values
        ('public.tend_initialize_account_backups(text)'),
        ('public.tend_set_backup_time_zone(text)'),
        ('public.tend_list_account_backups()'),
        ('public.tend_preview_account_backup(uuid)')
      ) as backup_rpc(signature)
  loop
    if to_regprocedure(v_function.signature) is null then
      raise exception 'Required backup RPC is missing: %', v_function.signature
        using errcode = '42883';
    end if;
    if not exists (
      select 1
        from pg_catalog.pg_proc function
        join pg_catalog.pg_roles owner_role on owner_role.oid = function.proowner
       where function.oid = to_regprocedure(v_function.signature)
         and owner_role.rolname = 'tend_backup_worker'
    ) then
      raise exception 'Backup RPC owner is not the restricted worker: %', v_function.signature
        using errcode = '42501';
    end if;
  end loop;
end;
$$;

revoke all on function public.tend_initialize_account_backups(text) from public, anon;
revoke all on function public.tend_set_backup_time_zone(text) from public, anon;
revoke all on function public.tend_list_account_backups() from public, anon;
revoke all on function public.tend_preview_account_backup(uuid) from public, anon;

grant execute on function public.tend_initialize_account_backups(text) to authenticated;
grant execute on function public.tend_set_backup_time_zone(text) to authenticated;
grant execute on function public.tend_list_account_backups() to authenticated;
grant execute on function public.tend_preview_account_backup(uuid) to authenticated;

do $$
declare
  v_function record;
  v_function_oid oid;
  v_authenticated_oid oid := (
    select oid from pg_catalog.pg_roles where rolname = 'authenticated'
  );
begin
  for v_function in
    select signature
      from (values
        ('public.tend_initialize_account_backups(text)'),
        ('public.tend_set_backup_time_zone(text)'),
        ('public.tend_list_account_backups()'),
        ('public.tend_preview_account_backup(uuid)')
      ) as backup_rpc(signature)
  loop
    v_function_oid := to_regprocedure(v_function.signature)::oid;
    if has_function_privilege('anon', v_function_oid, 'execute') then
      raise exception 'Anonymous execution remains enabled for %', v_function.signature
        using errcode = '42501';
    end if;
    if not has_function_privilege('authenticated', v_function_oid, 'execute')
      or not exists (
        select 1
          from pg_catalog.pg_proc function
          cross join lateral pg_catalog.aclexplode(
            coalesce(
              function.proacl,
              pg_catalog.acldefault('f', function.proowner)
            )
          ) privilege
         where function.oid = v_function_oid
           and privilege.grantee = v_authenticated_oid
           and privilege.privilege_type = 'EXECUTE'
      ) then
      raise exception 'Authenticated execution is not explicitly granted for %',
        v_function.signature using errcode = '42501';
    end if;
    if not has_function_privilege('tend_backup_worker', v_function_oid, 'execute') then
      raise exception 'The restricted worker lost owner execution for %',
        v_function.signature using errcode = '42501';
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
       where function.oid = v_function_oid
         and privilege.grantee = 0
         and privilege.privilege_type = 'EXECUTE'
    ) then
      raise exception 'PUBLIC execution remains enabled for %', v_function.signature
        using errcode = '42501';
    end if;
  end loop;
end;
$$;

notify pgrst, 'reload schema';
commit;
