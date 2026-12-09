begin;

do $restore_executor_membership$
declare
  v_executor oid := current_user::regrole;
  v_worker oid := 'tend_backup_worker'::regrole;
  v_executor_is_superuser boolean;
begin
  select role.rolsuper
    into v_executor_is_superuser
    from pg_catalog.pg_roles role
   where role.oid = v_executor;

  if exists (
    select 1
      from pg_catalog.pg_roles worker
     where worker.oid = v_worker
       and (
         worker.rolcanlogin
         or worker.rolinherit
         or worker.rolsuper
         or worker.rolbypassrls
       )
  ) then
    raise exception 'Backup worker role restrictions do not match the reviewed baseline';
  end if;

  if v_executor_is_superuser then
    return;
  end if;

  if current_setting('server_version_num')::integer < 160000 then
    raise exception 'Restore migrations require PostgreSQL 16 role membership options';
  end if;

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
    raise exception 'Restore migration requires the reviewed supabase_admin worker membership';
  end if;

  if pg_catalog.has_schema_privilege(v_worker, 'private', 'create')
    or pg_catalog.has_schema_privilege(v_worker, 'public', 'create') then
    raise exception 'Backup worker already has schema CREATE privileges';
  end if;

  execute pg_catalog.format(
    'grant %I to %I with admin false, inherit true, set true',
    'tend_backup_worker',
    current_user
  );

  if not pg_catalog.pg_has_role(current_user, 'tend_backup_worker', 'usage')
    or not pg_catalog.pg_has_role(current_user, 'tend_backup_worker', 'set') then
    raise exception 'Temporary Restore worker membership was not established';
  end if;
end;
$restore_executor_membership$;

-- REVIEW PACKAGE ONLY: requires separate approval before production application.
-- Changes only the pinned capture/Restore version predicates; no account data DML.
do $spark_backup_v66_compatibility$
declare
  v_target record;
  v_body text;
  v_updated text;
  v_definition text;
  v_before pg_catalog.pg_proc%rowtype;
  v_after pg_catalog.pg_proc%rowtype;
  v_capacity jsonb;
  v_worker oid := 'tend_backup_worker'::regrole;
begin
  if (select count(*) from supabase_migrations.schema_migrations where version = '202612070002') <> 1
    or (select count(*) from supabase_migrations.schema_migrations where version = '202612080001') <> 1
    or (select count(*) from supabase_migrations.schema_migrations where version = '202612080002') <> 1
    or (select count(*) from supabase_migrations.schema_migrations where version = '202612090001') <> 0 then
    raise exception 'v66 compatibility requires exactly recorded retention/M1/M2 and no M3 history row';
  end if;

  select to_jsonb(capacity) into strict v_capacity
    from private.tend_backup_capacity capacity where singleton for update;
  if (v_capacity ->> 'maximum_total_bytes')::bigint <> 134217728
    or (v_capacity ->> 'maximum_account_bytes')::bigint <> 33554432
    or (v_capacity ->> 'maximum_database_bytes')::bigint <> 405692000
    or (v_capacity ->> 'maximum_response_bytes_per_month')::bigint <> 268435456 then
    raise exception 'v66 compatibility requires the existing fixed backup capacity limits';
  end if;

  for v_target in
    select * from (values
      ('private.tend_backup_capture_source(uuid,bigint,integer,timestamptz,text,jsonb)'::regprocedure,
       'c4c9c2e1bf00c2f74ec61a0c4bfc7c8c', 'ca197a84b4fde24f62a302c94d0220d4', false),
      ('public.tend_restore_account_backup(uuid,bigint,bigint,text,uuid)'::regprocedure,
       '41ebc0248e914bb83c94b0a9eda43d62', '30a267cc5f0441aa63ecee1d13bb433a', true)
    ) as targets(function_oid, baseline_hash, updated_hash, is_restore)
  loop
    select * into strict v_before from pg_catalog.pg_proc where oid = v_target.function_oid;
    if v_before.proowner <> v_worker or not v_before.prosecdef
      or v_before.proconfig is distinct from array['search_path=""']::text[]
      or pg_catalog.md5(v_before.prosrc) <> v_target.baseline_hash then
      raise exception 'Installed definition, owner, or search_path does not match pinned baseline: %', v_target.function_oid;
    end if;
    if exists (
      select 1 from pg_catalog.aclexplode(coalesce(v_before.proacl, pg_catalog.acldefault('f', v_worker))) acl
       where acl.privilege_type = 'EXECUTE'
         and acl.grantee <> v_worker
         and (not v_target.is_restore or acl.grantee <> 'authenticated'::regrole)
    ) or (v_target.is_restore and not pg_catalog.has_function_privilege('authenticated', v_target.function_oid, 'EXECUTE')) then
      raise exception 'Function grants do not match reviewed least-privilege baseline: %', v_target.function_oid;
    end if;

    v_body := v_before.prosrc;
    if v_target.is_restore then
      v_updated := pg_catalog.replace(v_body,
        'or v_payload.source_schema_version <> 65',
        'or v_payload.source_schema_version not in (65, 66)');
      v_updated := pg_catalog.replace(v_updated,
        'or v_envelope_schema_version <> 65',
        'or v_envelope_schema_version not in (65, 66)');
    else
      v_updated := pg_catalog.replace(v_body,
        $old$or v_envelope -> 'schemaVersion' is distinct from '65'::jsonb$old$,
        $new$or (v_envelope -> 'schemaVersion' is distinct from '65'::jsonb
         and v_envelope -> 'schemaVersion' is distinct from '66'::jsonb)$new$);
    end if;
    if pg_catalog.md5(v_updated) <> v_target.updated_hash then
      raise exception 'Version-predicate replacement does not match pinned result: %', v_target.function_oid;
    end if;
    v_definition := pg_catalog.pg_get_functiondef(v_target.function_oid);
    if (pg_catalog.length(v_definition) - pg_catalog.length(pg_catalog.replace(v_definition, v_body, '')))
        <> pg_catalog.length(v_body) then
      raise exception 'Pinned function body did not occur exactly once: %', v_target.function_oid;
    end if;
    execute pg_catalog.replace(v_definition, v_body, v_updated);
    select * into strict v_after from pg_catalog.pg_proc where oid = v_target.function_oid;
    if pg_catalog.md5(v_after.prosrc) <> v_target.updated_hash
      or v_after.proowner is distinct from v_before.proowner
      or v_after.proacl is distinct from v_before.proacl
      or v_after.proconfig is distinct from v_before.proconfig
      or v_after.prosecdef is distinct from v_before.prosecdef then
      raise exception 'Compatibility update changed more than the pinned version predicates: %', v_target.function_oid;
    end if;
  end loop;
  if v_capacity is distinct from (select to_jsonb(capacity) from private.tend_backup_capacity capacity where singleton) then
    raise exception 'Compatibility update changed backup capacity configuration';
  end if;
end;
$spark_backup_v66_compatibility$;

do $restore_executor_membership_cleanup$
declare
  v_executor oid := current_user::regrole;
  v_worker oid := 'tend_backup_worker'::regrole;
  v_executor_is_superuser boolean;
begin
  select role.rolsuper
    into v_executor_is_superuser
    from pg_catalog.pg_roles role
   where role.oid = v_executor;

  if v_executor_is_superuser then
    if pg_catalog.has_schema_privilege('tend_backup_worker', 'private', 'create')
      or pg_catalog.has_schema_privilege('tend_backup_worker', 'public', 'create')
      or exists (
        select 1
          from pg_catalog.pg_roles worker
         where worker.oid = v_worker
           and (
             worker.rolcanlogin
             or worker.rolinherit
             or worker.rolsuper
             or worker.rolbypassrls
           )
      ) then
      raise exception 'Restore migration changed worker restrictions or schema CREATE privileges';
    end if;
    return;
  end if;

  execute pg_catalog.format(
    'revoke %I from %I granted by %I',
    'tend_backup_worker',
    current_user,
    current_user
  );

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
    )
    or pg_catalog.pg_has_role(current_user, 'tend_backup_worker', 'usage')
    or pg_catalog.pg_has_role(current_user, 'tend_backup_worker', 'set')
    or pg_catalog.has_schema_privilege('tend_backup_worker', 'private', 'create')
    or pg_catalog.has_schema_privilege('tend_backup_worker', 'public', 'create')
    or exists (
      select 1
        from pg_catalog.pg_roles worker
       where worker.oid = v_worker
         and (
           worker.rolcanlogin
           or worker.rolinherit
           or worker.rolsuper
           or worker.rolbypassrls
         )
    ) then
    raise exception 'Restore migration did not restore the reviewed worker membership and schema permissions';
  end if;
end;
$restore_executor_membership_cleanup$;

notify pgrst, 'reload schema';
commit;
