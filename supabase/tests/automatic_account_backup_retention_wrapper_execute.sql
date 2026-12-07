\set ON_ERROR_STOP on

set session authorization :"backup_migration_executor";
\ir ../migrations/202612070002_backup_boundary_retention_proposal.sql
reset session authorization;
