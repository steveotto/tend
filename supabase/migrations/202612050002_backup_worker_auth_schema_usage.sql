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
  if pg_catalog.to_regprocedure('auth.uid()') is null then
    raise exception 'The auth.uid() function is missing'
      using errcode = '42883';
  end if;
end;
$$;

grant usage on schema auth to tend_backup_worker;
grant execute on function auth.uid() to tend_backup_worker;

do $$
begin
  if not has_schema_privilege('tend_backup_worker', 'auth', 'usage') then
    raise exception 'The backup worker is missing auth schema usage'
      using errcode = '42501';
  end if;
  if not has_function_privilege('tend_backup_worker', 'auth.uid()', 'execute') then
    raise exception 'The backup worker is missing auth.uid() execute'
      using errcode = '42501';
  end if;
  if has_table_privilege('tend_backup_worker', 'auth.users', 'select')
    or has_schema_privilege('tend_backup_worker', 'auth', 'create') then
    raise exception 'The backup worker received broader auth privileges than intended'
      using errcode = '42501';
  end if;
end;
$$;

notify pgrst, 'reload schema';
commit;
