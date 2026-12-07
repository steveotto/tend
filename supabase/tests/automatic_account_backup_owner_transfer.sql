\set ON_ERROR_STOP on

select pg_catalog.pg_backend_pid() as probe_id \gset
\set executor_role tend_backup_executor_:probe_id
\set worker_role tend_backup_worker_probe_:probe_id
\set probe_schema tend_backup_probe_:probe_id

begin;
create role :"executor_role" nologin createrole;
create schema :"probe_schema" authorization :"executor_role";
create role :"worker_role" nologin noinherit nosuperuser nobypassrls;
grant :"worker_role" to :"executor_role"
  with admin option;
grant :"worker_role" to :"executor_role"
  with inherit false;
grant :"worker_role" to :"executor_role"
  with set false;

set role :"executor_role";
grant :"worker_role" to current_user with inherit true;
grant :"worker_role" to current_user with set true;
grant create on schema :"probe_schema" to :"worker_role";

create function :"probe_schema".owner_transfer_probe()
returns integer
language sql
as 'select 1';

alter function :"probe_schema".owner_transfer_probe() owner to :"worker_role";
revoke create on schema :"probe_schema" from :"worker_role";
revoke :"worker_role" from current_user granted by current_user;

select pg_catalog.pg_get_userbyid(function.proowner) = :'worker_role' as owner_changed,
       not exists (
         select 1
           from pg_catalog.pg_auth_members membership
          where membership.roleid = :'worker_role'::regrole
            and membership.member = :'executor_role'::regrole
            and membership.grantor = :'executor_role'::regrole
       ) as temporary_membership_removed,
       exists (
         select 1
           from pg_catalog.pg_auth_members membership
          where membership.roleid = :'worker_role'::regrole
            and membership.member = :'executor_role'::regrole
            and membership.grantor = 'postgres'::regrole
            and membership.admin_option
            and not membership.inherit_option
            and not membership.set_option
       ) as original_membership_preserved,
       not pg_catalog.has_schema_privilege(:'worker_role', :'probe_schema', 'create')
         as schema_create_removed
  from pg_catalog.pg_proc function
  join pg_catalog.pg_namespace namespace on namespace.oid = function.pronamespace
 where namespace.nspname = :'probe_schema'
   and function.proname = 'owner_transfer_probe'
\gset

\if :owner_changed
\else
\echo 'A restricted migration executor could not transfer function ownership'
select 1 / 0;
\endif
\if :temporary_membership_removed
\else
\echo 'The migration executor retained its temporary worker-role membership'
select 1 / 0;
\endif
\if :original_membership_preserved
\else
\echo 'The migration executor original worker membership changed'
select 1 / 0;
\endif
\if :schema_create_removed
\else
\echo 'The backup worker retained schema creation privileges'
select 1 / 0;
\endif

rollback;
