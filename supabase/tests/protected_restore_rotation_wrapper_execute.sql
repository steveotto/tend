\set ON_ERROR_STOP on

set session authorization :"backup_migration_executor";
\ir ../migrations/202612080002_protected_restore_rotation.sql
reset session authorization;
