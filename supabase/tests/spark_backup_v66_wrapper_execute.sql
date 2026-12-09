\set ON_ERROR_STOP on
set session authorization :"backup_migration_executor";
\ir ../migrations/202612090001_spark_backup_v66_compatibility.sql
reset session authorization;
