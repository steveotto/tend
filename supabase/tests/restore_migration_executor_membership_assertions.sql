\set ON_ERROR_STOP on

do $$
declare
  v_executor oid := current_setting('tend.test.backup_migration_executor')::regrole;
  v_worker oid := 'tend_backup_worker'::regrole;
begin
  if (
    select count(*)
      from pg_catalog.pg_auth_members membership
     where membership.member = v_executor
       and membership.roleid = v_worker
  ) <> 1
    or not exists (
      select 1
        from pg_catalog.pg_auth_members membership
        join pg_catalog.pg_roles grantor on grantor.oid = membership.grantor
       where membership.member = v_executor
         and membership.roleid = v_worker
         and grantor.rolname = 'supabase_admin'
         and membership.admin_option
         and not membership.inherit_option
         and not membership.set_option
    ) then
    raise exception 'Restore migration changed the original ADMIN-only worker membership';
  end if;

  if pg_catalog.pg_has_role(v_executor, v_worker, 'usage')
    or pg_catalog.pg_has_role(v_executor, v_worker, 'set')
    or pg_catalog.has_schema_privilege(v_worker, 'private', 'create')
    or pg_catalog.has_schema_privilege(v_worker, 'public', 'create') then
    raise exception 'Restore migration left temporary worker privileges active';
  end if;

  if exists (
    select 1
      from pg_catalog.pg_roles role
     where role.oid = v_worker
       and (
         role.rolcanlogin
         or role.rolinherit
         or role.rolsuper
         or role.rolbypassrls
       )
  ) or exists (
    select 1
      from pg_catalog.pg_roles role
     where role.oid = v_executor
       and role.rolsuper
  ) then
    raise exception 'Restore migration changed executor or worker role restrictions';
  end if;
end;
$$;
