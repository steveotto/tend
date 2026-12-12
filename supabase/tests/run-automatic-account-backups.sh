#!/usr/bin/env bash
set -euo pipefail

if [ "$#" -gt 1 ]; then
  echo "Usage: $0 [existing-test-database]" >&2
  exit 2
fi

database_created=0
test_database_created=0
capacity_database_created=0
wrapper_database_created=0
restore_grantor_role_created=0
worker_role_existed_before="$(psql --tuples-only --no-align --dbname postgres \
  --command="select exists (select 1 from pg_catalog.pg_roles where rolname = 'tend_backup_worker')")"
capacity_database_name="tend_backup_retention_capacity_$$"
wrapper_database_name="tend_backup_retention_wrapper_$$"
wrapper_executor_name="backup_retention_executor_$$"
restore_executor_name="historical_restore_executor_$$"
reapply_log="/tmp/tend-backup-migration-reapply-$$.log"
wrapper_log="/tmp/tend-backup-wrapper-$$.log"
if [ "$#" -eq 1 ]; then
  database_name="$1"
  case "$database_name" in
    ''|*[!a-zA-Z0-9_]*)
      echo "Database name must contain only letters, numbers, and underscores" >&2
      exit 2
      ;;
  esac
else
  database_name="tend_backup_test_$(date +%s)_$$"
  createdb "$database_name"
  database_created=1
  test_database_created=1
fi

cleanup() {
  rm -f "$reapply_log" "$wrapper_log"
  if [ "$wrapper_database_created" -eq 1 ]; then
    dropdb --if-exists "$wrapper_database_name"
    psql --set ON_ERROR_STOP=1 \
      --set "backup_migration_executor=$wrapper_executor_name" \
      --dbname postgres \
      --file /dev/stdin <<'SQL'
      select pg_catalog.set_config(
        'tend.test.backup_migration_executor',
        :'backup_migration_executor',
        false
      );
do $$
begin
  if to_regrole('tend_backup_worker') is not null then
    execute pg_catalog.format(
      'revoke tend_backup_worker from %I granted by %I',
      current_setting('tend.test.backup_migration_executor'),
      current_setting('tend.test.backup_migration_executor')
    );
    execute pg_catalog.format(
      'revoke tend_backup_worker from %I',
      current_setting('tend.test.backup_migration_executor')
    );
  end if;
end;
$$;
drop role if exists :"backup_migration_executor";
SQL
  fi
  if [ "$(psql --tuples-only --no-align --dbname postgres \
    --command="select exists (select 1 from pg_catalog.pg_roles where rolname = '$restore_executor_name')")" = "t" ]; then
    psql --set ON_ERROR_STOP=1 --dbname postgres \
      --command="revoke tend_backup_worker from $restore_executor_name; drop role $restore_executor_name"
  fi
  if [ "$restore_grantor_role_created" -eq 1 ]; then
    psql --set ON_ERROR_STOP=1 --dbname postgres <<'SQL'
do $$
begin
  if to_regrole('tend_backup_worker') is not null
    and to_regrole('supabase_admin') is not null then
    execute 'revoke tend_backup_worker from supabase_admin';
  end if;
end;
$$;
drop role if exists supabase_admin;
SQL
  fi
  if [ "$capacity_database_created" -eq 1 ]; then
    dropdb --if-exists "$capacity_database_name"
  fi
  if [ "$database_created" -eq 1 ]; then
    dropdb --if-exists "$database_name"
  fi
  if [ "$test_database_created" -eq 1 ] \
    && [ "$worker_role_existed_before" = "f" ]; then
    psql --set ON_ERROR_STOP=1 --dbname postgres <<'SQL'
do $$
begin
  if to_regrole('tend_backup_worker') is not null then
    execute 'revoke tend_backup_worker from postgres';
    execute 'drop role tend_backup_worker';
  end if;
end;
$$;
SQL
  fi
}
trap cleanup EXIT

foundation_root="$(cd "$(dirname "$0")/../../foundation-preview" && pwd)"
preview_envelope="$(
  cd "$foundation_root"
  node --experimental-strip-types --input-type=module -e "
    import { createBackupCompatibilityEnvelope } from './tests/backup-compatibility-fixture.ts';
    const version = process.env.TEND_TEST_ENVELOPE_SCHEMA_VERSION;
    if (version !== undefined && !['65', '66'].includes(version)) throw new Error('Baseline backup fixture version must be 65 or 66');
    const envelope = createBackupCompatibilityEnvelope(Number(version ?? '65'));
    process.stdout.write(JSON.stringify(envelope));
  "
)"
legacy_preview_envelope="$(
  cd "$foundation_root"
  node --experimental-strip-types --input-type=module -e "
    import { createBackupCompatibilityEnvelope } from './tests/backup-compatibility-fixture.ts';
    process.stdout.write(JSON.stringify(createBackupCompatibilityEnvelope(65)));
  "
)"

psql --set ON_ERROR_STOP=1 --dbname "$database_name" \
  --file "$(dirname "$0")/automatic_account_backup_owner_transfer.sql"
psql --set ON_ERROR_STOP=1 --set "backup_preview_envelope=$preview_envelope" --dbname "$database_name" \
  --file "$(dirname "$0")/automatic_account_backups.sql"
psql --set ON_ERROR_STOP=1 --dbname "$database_name" \
  --file "$(dirname "$0")/../migrations/202612120001_tend_user_state_compatibility_guard.sql"
psql --set ON_ERROR_STOP=1 --dbname "$database_name" \
  --file "$(dirname "$0")/../migrations/202612120002_backup_v68_compatibility.sql"
psql --set ON_ERROR_STOP=1 --dbname "$database_name" \
  --file "$(dirname "$0")/../migrations/202612120003_backup_upgrade_restore.sql"
bash "$(dirname "$0")/historical_backup_restore_concurrency.sh" \
  "$database_name" "$preview_envelope" "$legacy_preview_envelope"
bash "$(dirname "$0")/automatic_account_backup_retention_concurrency.sh" "$database_name"

psql --set ON_ERROR_STOP=1 --dbname "$database_name" <<'SQL'
update private.tend_backup_capacity
   set maximum_account_bytes = 8388608
 where singleton;
SQL

createdb "$capacity_database_name"
capacity_database_created=1
psql --set ON_ERROR_STOP=1 --dbname "$capacity_database_name" \
  --file "$(dirname "$0")/automatic_account_backup_retention_capacity_setup.sql"
psql --set ON_ERROR_STOP=1 --dbname "$capacity_database_name" \
  --file "$(dirname "$0")/automatic_account_backup_retention_capacity.sql"

if psql --set ON_ERROR_STOP=1 --dbname "$database_name" \
  --file "$(dirname "$0")/../migrations/202612070002_backup_boundary_retention_proposal.sql" \
  >"$reapply_log" 2>&1; then
  echo "The already-applied retention migration unexpectedly ran a second time" >&2
  exit 1
fi
if ! grep -Fq 'tend_backup_capture_gaps' "$reapply_log" \
  || ! grep -Fq 'already exists' "$reapply_log"; then
  cat "$reapply_log" >&2
  echo "The second migration attempt did not fail safely at the existing migration objects" >&2
  exit 1
fi

psql --set ON_ERROR_STOP=1 --dbname "$database_name" <<'SQL'
do $$
begin
  if (select maximum_account_bytes
        from private.tend_backup_capacity where singleton) <> 8388608
    or (select maximum_total_bytes
          from private.tend_backup_capacity where singleton) <> 134217728
    or to_regclass('private.tend_backup_capture_gaps') is null
    or to_regclass('private.tend_backup_compacted_source_versions') is null then
    raise exception 'A repeated migration changed committed configuration or object state';
  end if;
end;
$$;
update private.tend_backup_capacity
   set maximum_account_bytes = 33554432
 where singleton;
SQL

if [ "$test_database_created" -eq 1 ] \
  && [ "$(psql --tuples-only --no-align --dbname postgres \
    --command='show server_version_num' | tr -d ' ')" -ge 160000 ]; then
  dropdb "$database_name"
  database_created=0
  psql --set ON_ERROR_STOP=1 --dbname postgres \
    --command="revoke tend_backup_worker from postgres"

  createdb "$wrapper_database_name"
  wrapper_database_created=1
  psql --set ON_ERROR_STOP=1 \
    --set "backup_preview_envelope=$preview_envelope" \
    --set backup_stop_before_retention=1 \
    --dbname "$wrapper_database_name" \
    --file "$(dirname "$0")/automatic_account_backups.sql"
  psql --set ON_ERROR_STOP=1 --dbname "$wrapper_database_name" \
    --set "backup_migration_executor=$wrapper_executor_name" \
    --file "$(dirname "$0")/automatic_account_backup_retention_wrapper_setup.sql"

  if psql --set ON_ERROR_STOP=1 --dbname "$wrapper_database_name" \
    --set "backup_migration_executor=$wrapper_executor_name" \
    --file "$(dirname "$0")/automatic_account_backup_retention_wrapper_execute.sql" \
    >"$wrapper_log" 2>&1; then
    echo "The injected wrapper failure unexpectedly allowed migration application" >&2
    exit 1
  fi
  if ! grep -Fq 'injected-retention-wrapper-failure' "$wrapper_log"; then
    cat "$wrapper_log" >&2
    echo "The migration wrapper did not reach the injected transactional failure" >&2
    exit 1
  fi

  psql --set ON_ERROR_STOP=1 \
    --set "backup_migration_executor=$wrapper_executor_name" \
    --dbname "$wrapper_database_name" \
    --file "$(dirname "$0")/automatic_account_backup_retention_rollback_assertions.sql"
  psql --set ON_ERROR_STOP=1 --dbname "$wrapper_database_name" <<'SQL'
drop event trigger tend_test_reject_retention_metadata;
drop function public.tend_test_reject_retention_metadata();
SQL

  psql --set ON_ERROR_STOP=1 --dbname "$wrapper_database_name" \
    --set "backup_migration_executor=$wrapper_executor_name" \
    --file "$(dirname "$0")/automatic_account_backup_retention_wrapper_execute.sql"
  psql --set ON_ERROR_STOP=1 --dbname "$wrapper_database_name" \
    --set "backup_migration_executor=$wrapper_executor_name" \
    --file "$(dirname "$0")/automatic_account_backup_retention_wrapper_assertions.sql"

  psql --set ON_ERROR_STOP=1 --dbname "$wrapper_database_name" <<SQL
grant tend_backup_worker to $wrapper_executor_name with admin option;
SQL

  if psql --set ON_ERROR_STOP=1 --dbname "$wrapper_database_name" \
    --set "backup_migration_executor=$wrapper_executor_name" \
    --file "$(dirname "$0")/automatic_account_backup_retention_wrapper_execute.sql" \
    >"$wrapper_log" 2>&1; then
    echo "The already-applied wrapped migration unexpectedly ran a second time" >&2
    exit 1
  fi
  if ! grep -Fq 'tend_backup_capture_gaps' "$wrapper_log" \
    || ! grep -Fq 'already exists' "$wrapper_log"; then
    cat "$wrapper_log" >&2
    echo "The repeated wrapped migration did not fail safely at existing objects" >&2
    exit 1
  fi
  psql --set ON_ERROR_STOP=1 --dbname "$wrapper_database_name" \
    --set "backup_migration_executor=$wrapper_executor_name" \
    --file "$(dirname "$0")/automatic_account_backup_retention_wrapper_assertions.sql"

  psql --set ON_ERROR_STOP=1 --dbname "$wrapper_database_name" <<'SQL'
create schema supabase_migrations;
create table supabase_migrations.schema_migrations (version text primary key);
insert into supabase_migrations.schema_migrations (version) values ('202612070002');
SQL
  psql --set ON_ERROR_STOP=1 --dbname "$wrapper_database_name" \
    --file "$(dirname "$0")/../ops/historical-backup-restore-readonly-checks.sql"

  if [ "$(psql --tuples-only --no-align --dbname postgres \
    --command="select exists (select 1 from pg_catalog.pg_roles where rolname = 'supabase_admin')")" = "f" ]; then
    psql --set ON_ERROR_STOP=1 --dbname postgres \
      --command="create role supabase_admin nologin noinherit nosuperuser nobypassrls"
    restore_grantor_role_created=1
  fi
  psql --set ON_ERROR_STOP=1 --dbname postgres <<SQL
grant tend_backup_worker to supabase_admin
  with admin true, inherit false, set false;
SQL
  psql --set ON_ERROR_STOP=1 --dbname postgres \
    --command="create role $restore_executor_name nologin noinherit nosuperuser nobypassrls"
  psql --set ON_ERROR_STOP=1 --dbname "$wrapper_database_name" \
    --set "backup_migration_executor=$restore_executor_name" \
    --file "$(dirname "$0")/historical_backup_restore_wrapper_setup.sql"

  if psql --set ON_ERROR_STOP=1 --dbname "$wrapper_database_name" \
    --set "backup_migration_executor=$restore_executor_name" \
    --file "$(dirname "$0")/historical_backup_restore_wrapper_execute.sql" \
    >"$wrapper_log" 2>&1; then
    echo "The injected restore wrapper failure unexpectedly allowed migration application" >&2
    exit 1
  fi
  if ! grep -Fq 'injected-restore-wrapper-failure' "$wrapper_log"; then
    cat "$wrapper_log" >&2
    echo "The restore migration wrapper did not reach the injected transactional failure" >&2
    exit 1
  fi

  psql --set ON_ERROR_STOP=1 --dbname "$wrapper_database_name" \
    --set "backup_migration_executor=$restore_executor_name" \
    --file "$(dirname "$0")/historical_backup_restore_wrapper_rollback_assertions.sql"
  psql --set ON_ERROR_STOP=1 --dbname "$wrapper_database_name" <<'SQL'
drop event trigger tend_test_reject_restore_context;
drop function public.tend_test_reject_restore_context();
SQL

  psql --set ON_ERROR_STOP=1 --dbname "$wrapper_database_name" \
    --set "backup_migration_executor=$restore_executor_name" \
    --file "$(dirname "$0")/historical_backup_restore_wrapper_execute.sql"
  psql --set ON_ERROR_STOP=1 --dbname "$wrapper_database_name" \
    --set "backup_migration_executor=$restore_executor_name" \
    --file "$(dirname "$0")/historical_backup_restore_wrapper_assertions.sql"
  psql --set ON_ERROR_STOP=1 --dbname "$wrapper_database_name" <<'SQL'
insert into supabase_migrations.schema_migrations (version) values ('202612080001');
do $$
begin
  if (select count(*) from supabase_migrations.schema_migrations
       where version = '202612070002') <> 1
    or (select count(*) from supabase_migrations.schema_migrations
         where version = '202612080001') <> 1 then
    raise exception 'Synthetic migration history did not record each applied migration exactly once';
  end if;
end;
$$;
SQL
  psql --set ON_ERROR_STOP=1 --dbname "$wrapper_database_name" \
    --file "$(dirname "$0")/../ops/historical-backup-restore-readonly-checks.sql"

  if psql --set ON_ERROR_STOP=1 --dbname "$wrapper_database_name" \
    --set "backup_migration_executor=$restore_executor_name" \
    --file "$(dirname "$0")/historical_backup_restore_wrapper_execute.sql" \
    >"$wrapper_log" 2>&1; then
    echo "The already-applied wrapped restore migration unexpectedly ran a second time" >&2
    exit 1
  fi
  if ! grep -Fq 'restore_request_id' "$wrapper_log" \
    || ! grep -Fq 'already exists' "$wrapper_log"; then
    cat "$wrapper_log" >&2
    echo "The repeated wrapped restore migration did not fail safely at existing objects" >&2
    exit 1
  fi
  psql --set ON_ERROR_STOP=1 --dbname "$wrapper_database_name" \
    --set "backup_migration_executor=$restore_executor_name" \
    --file "$(dirname "$0")/historical_backup_restore_wrapper_assertions.sql"

  psql --set ON_ERROR_STOP=1 --dbname "$wrapper_database_name" \
    --set "backup_migration_executor=$restore_executor_name" \
    --file "$(dirname "$0")/protected_restore_rotation_wrapper_setup.sql"

  if psql --set ON_ERROR_STOP=1 --dbname "$wrapper_database_name" \
    --set "backup_migration_executor=$restore_executor_name" \
    --file "$(dirname "$0")/protected_restore_rotation_wrapper_execute.sql" \
    >"$wrapper_log" 2>&1; then
    echo "The injected protected-rotation wrapper failure unexpectedly allowed migration application" >&2
    exit 1
  fi
  if ! grep -Fq 'injected-protected-rotation-wrapper-failure' "$wrapper_log"; then
    cat "$wrapper_log" >&2
    echo "The protected-rotation migration wrapper did not reach its injected transactional failure" >&2
    exit 1
  fi

  psql --set ON_ERROR_STOP=1 --dbname "$wrapper_database_name" \
    --set "backup_migration_executor=$restore_executor_name" \
    --file "$(dirname "$0")/protected_restore_rotation_wrapper_rollback_assertions.sql"
  psql --set ON_ERROR_STOP=1 --dbname "$wrapper_database_name" <<'SQL'
drop event trigger tend_test_reject_protected_rotation_index;
drop function public.tend_test_reject_protected_rotation_index();
SQL

  psql --set ON_ERROR_STOP=1 --dbname "$wrapper_database_name" \
    --set "backup_migration_executor=$restore_executor_name" \
    --file "$(dirname "$0")/protected_restore_rotation_wrapper_execute.sql"
  psql --set ON_ERROR_STOP=1 --dbname "$wrapper_database_name" \
    --set "backup_migration_executor=$restore_executor_name" \
    --file "$(dirname "$0")/protected_restore_rotation_wrapper_assertions.sql"
  psql --set ON_ERROR_STOP=1 --dbname "$wrapper_database_name" <<'SQL'
insert into supabase_migrations.schema_migrations (version) values ('202612080002');
do $$
begin
  if (select count(*) from supabase_migrations.schema_migrations
       where version = '202612080002') <> 1 then
    raise exception 'Synthetic migration history did not record protected-rotation exactly once';
  end if;
end;
$$;
SQL

  if psql --set ON_ERROR_STOP=1 --dbname "$wrapper_database_name" \
    --set "backup_migration_executor=$restore_executor_name" \
    --file "$(dirname "$0")/protected_restore_rotation_wrapper_execute.sql" \
    >"$wrapper_log" 2>&1; then
    echo "The already-applied protected-rotation migration unexpectedly ran a second time" >&2
    exit 1
  fi
  if ! grep -Fq 'tend_backup_labels_pre_restore_unique' "$wrapper_log" \
    || ! grep -Fq 'does not exist' "$wrapper_log"; then
    cat "$wrapper_log" >&2
    echo "The repeated protected-rotation migration did not fail safely at the replaced index" >&2
    exit 1
  fi
  psql --set ON_ERROR_STOP=1 --dbname "$wrapper_database_name" \
    --set "backup_migration_executor=$restore_executor_name" \
    --file "$(dirname "$0")/protected_restore_rotation_wrapper_assertions.sql"
  # M3 is review-only: exercise it on the disposable, restricted-executor database.
  psql --set ON_ERROR_STOP=1 --dbname "$wrapper_database_name" \
    --set "backup_migration_executor=$restore_executor_name" --set "backup_preview_envelope=$preview_envelope" \
    --file "$(dirname "$0")/spark_backup_v66_wrapper_setup.sql"
  if psql --set ON_ERROR_STOP=1 --dbname "$wrapper_database_name" \
    --set "backup_migration_executor=$restore_executor_name" \
    --file "$(dirname "$0")/spark_backup_v66_wrapper_execute.sql" >"$wrapper_log" 2>&1; then
    echo "Injected v66 compatibility failure unexpectedly committed" >&2
    exit 1
  fi
  if ! grep -Fq 'injected-v66-compatibility-failure' "$wrapper_log"; then
    cat "$wrapper_log" >&2
    exit 1
  fi
  psql --set ON_ERROR_STOP=1 --dbname "$wrapper_database_name" \
    --set "backup_migration_executor=$restore_executor_name" --set v66_applied=false \
    --file "$(dirname "$0")/spark_backup_v66_wrapper_assertions.sql"
  psql --set ON_ERROR_STOP=1 --dbname "$wrapper_database_name" <<'SQL'
drop event trigger tend_test_reject_v66_restore_change;
drop function public.tend_test_reject_v66_restore_change();
SQL
  psql --set ON_ERROR_STOP=1 --dbname "$wrapper_database_name" \
    --set "backup_migration_executor=$restore_executor_name" \
    --file "$(dirname "$0")/spark_backup_v66_wrapper_execute.sql"
  psql --set ON_ERROR_STOP=1 --dbname "$wrapper_database_name" \
    --set "backup_migration_executor=$restore_executor_name" --set v66_applied=true \
    --file "$(dirname "$0")/spark_backup_v66_wrapper_assertions.sql"
  if psql --set ON_ERROR_STOP=1 --dbname "$wrapper_database_name" \
    --set "backup_migration_executor=$restore_executor_name" \
    --file "$(dirname "$0")/spark_backup_v66_wrapper_execute.sql" >"$wrapper_log" 2>&1; then
    echo "Already-applied v66 compatibility unexpectedly ran twice" >&2
    exit 1
  fi
  if ! grep -Fq 'does not match pinned baseline' "$wrapper_log"; then
    cat "$wrapper_log" >&2
    exit 1
  fi
  psql --set ON_ERROR_STOP=1 --dbname "$wrapper_database_name" \
    --set "backup_migration_executor=$restore_executor_name" --set v66_applied=true \
    --file "$(dirname "$0")/spark_backup_v66_wrapper_assertions.sql"
  for tracking_attempt in 1 2; do
    psql --set ON_ERROR_STOP=1 --dbname "$wrapper_database_name" \
      --file "$(dirname "$0")/../proposals/spark-backup-v66-history-after-postchecks.sql"
  done
  psql --set ON_ERROR_STOP=1 --dbname "$wrapper_database_name" \
    --file "$(dirname "$0")/../proposals/spark-backup-v66-readonly-checks.sql"
  echo "v66 compatibility rollback, least-privilege cleanup, exact definitions and history checks passed."
else
  echo "Skipping separate-database wrapper checks for a caller-supplied database."
fi
