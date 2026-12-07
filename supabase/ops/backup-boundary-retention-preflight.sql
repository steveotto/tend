with expected(version, purpose, must_be_applied) as (
  values
    ('202612050001', 'automatic account backups', true),
    ('202612050002', 'backup worker schema access', true),
    ('202612050003', 'backup RPC permissions', true),
    ('202612060001', 'backup preview contract', true),
    ('202612070002', 'boundary retention proposal', false)
)
select expected.version,
       expected.purpose,
       expected.must_be_applied,
       migrations.version is not null as is_applied
  from expected
  left join supabase_migrations.schema_migrations migrations
    on migrations.version = expected.version
 order by expected.version;

select current_user as executor,
       executor.rolsuper as executor_is_superuser,
       worker.rolsuper as worker_is_superuser,
       worker.rolbypassrls as worker_bypasses_rls,
       has_schema_privilege(current_user, 'private', 'usage') as executor_private_usage,
       has_schema_privilege(current_user, 'private', 'create') as executor_private_create,
       has_schema_privilege(current_user, 'public', 'usage') as executor_public_usage,
       has_schema_privilege(current_user, 'public', 'create') as executor_public_create,
       has_schema_privilege(current_user, 'auth', 'usage') as executor_auth_usage,
       has_schema_privilege('tend_backup_worker', 'private', 'usage') as worker_private_usage,
       has_schema_privilege('tend_backup_worker', 'private', 'create') as worker_private_create,
       has_schema_privilege('tend_backup_worker', 'public', 'usage') as worker_public_usage,
       has_schema_privilege('tend_backup_worker', 'public', 'create') as worker_public_create,
       has_table_privilege(current_user, 'auth.users', 'references') as executor_auth_user_references,
       has_table_privilege(current_user, 'private.tend_backup_capacity', 'select') as executor_capacity_select,
       has_table_privilege(current_user, 'private.tend_backup_capacity', 'update') as executor_capacity_update,
       has_table_privilege('tend_backup_worker', 'private.tend_backup_capacity', 'update') as worker_capacity_update,
       has_table_privilege(current_user, 'private.tend_backup_source_versions', 'select') as executor_source_select,
       has_table_privilege('tend_backup_worker', 'private.tend_backup_source_versions', 'select') as worker_source_select,
       pg_has_role(current_user, 'tend_backup_worker', 'usage') as executor_worker_inherit,
       pg_has_role(current_user, 'tend_backup_worker', 'set') as executor_can_set_worker,
       has_schema_privilege(current_user, 'supabase_migrations', 'usage') as migration_schema_usage,
       has_table_privilege(current_user, 'supabase_migrations.schema_migrations', 'select') as migration_history_select,
       has_table_privilege(current_user, 'supabase_migrations.schema_migrations', 'insert') as migration_history_insert,
       (select pg_get_userbyid(relation.relowner)
          from pg_catalog.pg_class relation
         where relation.oid = 'private.tend_backup_source_versions'::regclass)
         as source_versions_owner
  from pg_catalog.pg_roles executor
  cross join pg_catalog.pg_roles worker
 where executor.rolname = current_user
   and worker.rolname = 'tend_backup_worker';

select maximum_total_bytes as aggregate_logical_and_relation_threshold_bytes,
       maximum_account_bytes as per_account_logical_limit_bytes,
       maximum_database_bytes as overall_database_limit_bytes,
       maximum_response_bytes_per_month as monthly_response_budget_bytes,
       enabled
  from private.tend_backup_capacity
 where singleton;

select pg_catalog.pg_get_userbyid(membership.member) as member,
       pg_catalog.pg_get_userbyid(membership.grantor) as grantor,
       membership.admin_option,
       membership.inherit_option,
       membership.set_option
  from pg_catalog.pg_auth_members membership
 where membership.roleid = 'tend_backup_worker'::regrole
   and membership.member = current_user::regrole
 order by membership.grantor;

select object_name, owner_name
  from (
    select 'private.tend_backup_capacity'::text as object_name,
           pg_catalog.pg_get_userbyid(relation.relowner) as owner_name
      from pg_catalog.pg_class relation
     where relation.oid = 'private.tend_backup_capacity'::regclass
    union all
    select 'private.tend_backup_source_versions',
           pg_catalog.pg_get_userbyid(relation.relowner)
      from pg_catalog.pg_class relation
     where relation.oid = 'private.tend_backup_source_versions'::regclass
    union all
    select 'private.tend_backup_status',
           pg_catalog.pg_get_userbyid(relation.relowner)
      from pg_catalog.pg_class relation
     where relation.oid = 'private.tend_backup_status'::regclass
  ) objects
 order by object_name;
