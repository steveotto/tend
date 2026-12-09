#!/usr/bin/env bash
set -euo pipefail

if [ "$#" -ne 0 ]; then
  echo "Usage: $0" >&2
  exit 2
fi

container_name="tend-restore-wrapper-review-$$"
database_name="tend_restore_wrapper_review_$$"
executor_name="restore_wrapper_executor_$$"
test_log="$(mktemp /tmp/tend-restore-wrapper-review.XXXXXX)"

cleanup() {
  rm -f "$test_log"
  if docker inspect "$container_name" >/dev/null 2>&1; then
    docker stop "$container_name" >/dev/null 2>&1 || true
  fi
}
trap cleanup EXIT

docker run --rm --detach \
  --name "$container_name" \
  --env POSTGRES_HOST_AUTH_METHOD=trust \
  --publish 127.0.0.1::5432 \
  postgres:17.11 >/dev/null

port="$(docker port "$container_name" 5432/tcp | sed 's/.*://')"
for attempt in $(seq 1 60); do
  if pg_isready --host 127.0.0.1 --port "$port" --username postgres >/dev/null 2>&1; then
    break
  fi
  sleep 1
done

export PGHOST=127.0.0.1
export PGPORT="$port"
export PGUSER=postgres
export PGDATABASE=postgres

createdb "$database_name"

foundation_root="$(cd "$(dirname "$0")/../../foundation-preview" && pwd)"
preview_envelope="$(
  cd "$foundation_root"
  node --experimental-strip-types --input-type=module -e "
    import { createEmptyPreviewData, createPreviewEnvelope } from './src/domain/preview-state.ts';
    process.stdout.write(JSON.stringify(createPreviewEnvelope(createEmptyPreviewData())));
  "
)"

psql --set ON_ERROR_STOP=1 --dbname "$database_name" \
  --set "backup_preview_envelope=$preview_envelope" \
  --set backup_stop_before_retention=1 \
  --file "$(dirname "$0")/automatic_account_backups.sql" >"$test_log" 2>&1

psql --set ON_ERROR_STOP=1 --dbname "$database_name" \
  --file "$(dirname "$0")/../migrations/202612070002_backup_boundary_retention_proposal.sql" \
  >"$test_log" 2>&1

psql --set ON_ERROR_STOP=1 --dbname postgres <<'SQL'
create role supabase_admin
  nologin noinherit nosuperuser nobypassrls;
grant tend_backup_worker to supabase_admin
  with admin true, inherit false, set false;
SQL

psql --set ON_ERROR_STOP=1 --dbname postgres \
  --command="create role $executor_name nologin noinherit nosuperuser nobypassrls"

psql --set ON_ERROR_STOP=1 --dbname "$database_name" \
  --set "backup_migration_executor=$executor_name" \
  --file "$(dirname "$0")/restore_migration_executor_setup.sql"

psql --set ON_ERROR_STOP=1 --dbname "$database_name" \
  --set "backup_migration_executor=$executor_name" \
  --file "$(dirname "$0")/historical_backup_restore_wrapper_setup.sql"

psql --set ON_ERROR_STOP=1 --dbname "$database_name" \
  --set "backup_migration_executor=$executor_name" \
  --file "$(dirname "$0")/restore_migration_executor_preflight.sql"

if psql --set ON_ERROR_STOP=1 --dbname "$database_name" \
  --set "backup_migration_executor=$executor_name" \
  --file "$(dirname "$0")/historical_backup_restore_wrapper_execute.sql" \
  >"$test_log" 2>&1; then
  echo "The injected M1 failure unexpectedly allowed migration application" >&2
  exit 1
fi
grep -Fq "injected-restore-wrapper-failure" "$test_log"

psql --set ON_ERROR_STOP=1 --dbname "$database_name" \
  --set "backup_migration_executor=$executor_name" \
  --file "$(dirname "$0")/historical_backup_restore_wrapper_rollback_assertions.sql"

psql --set ON_ERROR_STOP=1 --dbname "$database_name" <<'SQL'
drop event trigger tend_test_reject_restore_context;
drop function public.tend_test_reject_restore_context();
SQL

psql --set ON_ERROR_STOP=1 --dbname "$database_name" \
  --set "backup_migration_executor=$executor_name" \
  --file "$(dirname "$0")/historical_backup_restore_wrapper_execute.sql"

psql --set ON_ERROR_STOP=1 --dbname "$database_name" \
  --set "backup_migration_executor=$executor_name" \
  --file "$(dirname "$0")/historical_backup_restore_wrapper_assertions.sql"

psql --set ON_ERROR_STOP=1 --dbname "$database_name" \
  --set "backup_migration_executor=$executor_name" \
  --file "$(dirname "$0")/protected_restore_rotation_wrapper_setup.sql"

if psql --set ON_ERROR_STOP=1 --dbname "$database_name" \
  --set "backup_migration_executor=$executor_name" \
  --file "$(dirname "$0")/protected_restore_rotation_wrapper_execute.sql" \
  >"$test_log" 2>&1; then
  echo "The injected M2 failure unexpectedly allowed migration application" >&2
  exit 1
fi
grep -Fq "injected-protected-rotation-wrapper-failure" "$test_log"

psql --set ON_ERROR_STOP=1 --dbname "$database_name" \
  --set "backup_migration_executor=$executor_name" \
  --file "$(dirname "$0")/protected_restore_rotation_wrapper_rollback_assertions.sql"

psql --set ON_ERROR_STOP=1 --dbname "$database_name" <<'SQL'
drop event trigger tend_test_reject_protected_rotation_index;
drop function public.tend_test_reject_protected_rotation_index();
SQL

psql --set ON_ERROR_STOP=1 --dbname "$database_name" \
  --set "backup_migration_executor=$executor_name" \
  --file "$(dirname "$0")/protected_restore_rotation_wrapper_execute.sql"

psql --set ON_ERROR_STOP=1 --dbname "$database_name" \
  --set "backup_migration_executor=$executor_name" \
  --file "$(dirname "$0")/protected_restore_rotation_wrapper_assertions.sql"

printf 'PASS: PostgreSQL 17.11 non-superuser M1/M2 success and injected-failure tests\n'
