\set ON_ERROR_STOP on

set session authorization :"backup_migration_executor";
\ir ../migrations/202612080001_historical_backup_restore.sql
reset session authorization;
