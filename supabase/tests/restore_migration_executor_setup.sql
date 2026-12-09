\set ON_ERROR_STOP on

set session authorization supabase_admin;
grant tend_backup_worker to :"backup_migration_executor"
  with admin true, inherit false, set false;
reset session authorization;
