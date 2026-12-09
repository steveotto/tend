\set ON_ERROR_STOP on

set session authorization :"backup_migration_executor";
\set ON_ERROR_STOP on
select pg_catalog.set_config(
  'tend.test.backup_migration_executor',
  :'backup_migration_executor',
  false
);
\ir ../migrations/202612080001_historical_backup_restore.sql
reset session authorization;
