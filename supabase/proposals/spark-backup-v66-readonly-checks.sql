-- Read-only metadata/configuration checks. No account records are read.
with functions as (
  select label, signature::regprocedure as function_oid, baseline_hash, compatible_hash
    from (values
      ('capture', 'private.tend_backup_capture_source(uuid,bigint,integer,timestamptz,text,jsonb)',
       'c4c9c2e1bf00c2f74ec61a0c4bfc7c8c', 'ca197a84b4fde24f62a302c94d0220d4'),
      ('restore', 'public.tend_restore_account_backup(uuid,bigint,bigint,text,uuid)',
       '41ebc0248e914bb83c94b0a9eda43d62', '30a267cc5f0441aa63ecee1d13bb433a')
    ) f(label, signature, baseline_hash, compatible_hash)
), function_checks as (
  select jsonb_object_agg(f.label, jsonb_build_object(
    'signature', f.function_oid::text,
    'definition_state', case pg_catalog.md5(p.prosrc)
      when f.baseline_hash then 'baseline-v65-only'
      when f.compatible_hash then 'exact-v65-v66-package'
      else 'unexpected-stop' end,
    'body_md5', pg_catalog.md5(p.prosrc),
    'owner', pg_catalog.pg_get_userbyid(p.proowner),
    'security_definer', p.prosecdef,
    'settings', p.proconfig,
    'public_execute', exists (select 1 from pg_catalog.aclexplode(coalesce(p.proacl, pg_catalog.acldefault('f', p.proowner))) a where a.grantee=0 and a.privilege_type='EXECUTE'),
    'anon_execute', pg_catalog.has_function_privilege('anon',p.oid,'EXECUTE'),
    'authenticated_execute', pg_catalog.has_function_privilege('authenticated',p.oid,'EXECUTE')
  )) checks from functions f join pg_catalog.pg_proc p on p.oid=f.function_oid
), history as (
  select jsonb_object_agg(version, entries) counts from (
    select v.version, count(h.version) entries from (values
      ('202612070002'),('202612080001'),('202612080002'),('202612090001')
    ) v(version) left join supabase_migrations.schema_migrations h using(version) group by v.version
  ) counted
)
select jsonb_build_object(
  'checked_at', current_timestamp,
  'identity', jsonb_build_object('database',current_database(),'current_user',current_user,'session_user',session_user,'server_version',current_setting('server_version')),
  'functions', (select checks from function_checks),
  'history_counts', (select counts from history),
  'capacity', (select to_jsonb(c) from private.tend_backup_capacity c where singleton),
  'worker', (select jsonb_build_object('can_login',rolcanlogin,'inherits',rolinherit,'superuser',rolsuper,'bypasses_rls',rolbypassrls,
    'public_create',pg_catalog.has_schema_privilege(oid,'public','CREATE'),
    'private_create',pg_catalog.has_schema_privilege(oid,'private','CREATE')) from pg_catalog.pg_roles where rolname='tend_backup_worker'),
  'executor_memberships', (select coalesce(jsonb_agg(jsonb_build_object('grantor',g.rolname,'admin',m.admin_option,'inherit',m.inherit_option,'set',m.set_option)),'[]'::jsonb)
    from pg_catalog.pg_auth_members m join pg_catalog.pg_roles g on g.oid=m.grantor
    where m.member=current_user::regrole and m.roleid='tend_backup_worker'::regrole),
  'effective_worker_usage',pg_catalog.pg_has_role(current_user,'tend_backup_worker','USAGE'),
  'effective_worker_set',pg_catalog.pg_has_role(current_user,'tend_backup_worker','SET')
) as spark_backup_v66_checks;
