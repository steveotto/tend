#!/usr/bin/env bash
set -euo pipefail

if [ "$#" -ne 3 ]; then
  echo "Usage: $0 database-name preview-envelope legacy-preview-envelope" >&2
  exit 2
fi

database_name="$1"
preview_envelope="$2"
legacy_preview_envelope="$3"
case "$database_name" in
  ''|*[!a-zA-Z0-9_]*)
    echo "Database name must contain only letters, numbers, and underscores" >&2
    exit 2
    ;;
esac

runtime_id="$$"
lock_log="/tmp/tend-restore-lock-$runtime_id.log"
restore_log="/tmp/tend-restore-race-$runtime_id.log"
upgrade_lock_log="/tmp/tend-upgrade-restore-lock-$runtime_id.log"
upgrade_restore_log="/tmp/tend-upgrade-restore-race-$runtime_id.log"
writer_pid=""

cleanup() {
  if [ -n "$writer_pid" ]; then
    kill "$writer_pid" 2>/dev/null || true
    wait "$writer_pid" 2>/dev/null || true
  fi
  rm -f "$lock_log" "$restore_log" "$upgrade_lock_log" "$upgrade_restore_log"
}
trap cleanup EXIT

test_directory="$(cd "$(dirname "$0")" && pwd)"
psql --set ON_ERROR_STOP=1 \
  --set "backup_preview_envelope=$preview_envelope" \
  --set "backup_legacy_preview_envelope=$legacy_preview_envelope" \
  --dbname "$database_name" \
  --file "$test_directory/historical_backup_restore_concurrency_setup.sql"

start_concurrent_save() {
  local user_id="$1"
  local log_path="$2"
  psql --set ON_ERROR_STOP=1 --dbname "$database_name" >"$log_path" 2>&1 <<SQL &
\set VERBOSITY verbose
select pg_catalog.set_config('request.jwt.claim.sub', '$user_id', false);
begin;
select revision
  from public.tend_user_state
 where user_id = '$user_id'
 for update;
\echo restore_concurrency_lock_ready
select pg_catalog.pg_sleep(2);
update public.tend_user_state
   set state = jsonb_set(state, '{concurrencyMarker}', '"concurrent-save"'::jsonb),
       revision = 3,
       updated_at = clock_timestamp()
 where user_id = '$user_id';
commit;
SQL
  writer_pid=$!
}

wait_for_lock() {
  local expected_marker="$1"
  local log_path="$2"
  for attempt in $(seq 1 50); do
    if grep -Fq "$expected_marker" "$log_path"; then
      return
    fi
    if ! kill -0 "$writer_pid" 2>/dev/null; then
      cat "$log_path" >&2
      echo "The concurrent save finished before acquiring its test lock" >&2
      exit 1
    fi
    sleep 0.1
  done
  cat "$log_path" >&2
  echo "The concurrent save did not acquire its test lock" >&2
  exit 1
}

assert_race_preserved_save() {
  local user_id="$1"
  local log_path="$2"
  if ! grep -Fq '40001' "$log_path" || ! grep -Fq 'Stale account revision' "$log_path"; then
    cat "$log_path" >&2
    echo "The restore race did not fail with the expected revision conflict" >&2
    exit 1
  fi
  psql --set ON_ERROR_STOP=1 --dbname "$database_name" <<SQL
select pg_catalog.set_config('tend.test.user_id', '$user_id', false);
do \$\$
declare
  v_user_id uuid := current_setting('tend.test.user_id')::uuid;
begin
  if (select revision from public.tend_user_state where user_id = v_user_id) <> 3
    or (select state ->> 'concurrencyMarker' from public.tend_user_state where user_id = v_user_id)
       <> 'concurrent-save'
    or exists (
      select 1
        from private.tend_backup_labels
       where user_id = v_user_id and kind = 'pre-restore'
    ) then
    raise exception 'The concurrent save was lost or the failed restore left a safety copy';
  end if;
end;
\$\$;
SQL
}

ordinary_user='a0000000-0000-4000-8000-000000000012'
start_concurrent_save "$ordinary_user" "$lock_log"
wait_for_lock 'restore_concurrency_lock_ready' "$lock_log"
if psql --set ON_ERROR_STOP=1 --dbname "$database_name" >"$restore_log" 2>&1 <<SQL; then
\set VERBOSITY verbose
select pg_catalog.set_config('request.jwt.claim.sub', '$ordinary_user', false);
select public.tend_restore_account_backup(
  'e0000000-0000-4000-8000-000000000012',
  2,
  1,
  (select payload_hash from private.tend_backup_labels
    where id = 'e0000000-0000-4000-8000-000000000012'),
  'd0000000-0000-4000-8000-000000000012'
);
SQL
  echo "Restore unexpectedly overwrote a concurrent account save" >&2
  exit 1
fi
wait "$writer_pid"
writer_pid=""
assert_race_preserved_save "$ordinary_user" "$restore_log"

upgrade_user='a0000000-0000-4000-8000-000000000013'
start_concurrent_save "$upgrade_user" "$upgrade_lock_log"
wait_for_lock 'restore_concurrency_lock_ready' "$upgrade_lock_log"
if psql --set ON_ERROR_STOP=1 --dbname "$database_name" >"$upgrade_restore_log" 2>&1 <<SQL; then
\set VERBOSITY verbose
select pg_catalog.set_config('request.jwt.claim.sub', '$upgrade_user', false);
with source as (
  select public.tend_preview_account_backup(
    'e0000000-0000-4000-8000-000000000013'
  ) -> 'sourceState' as state
), envelope as (
  select state, state -> 'tend2AuthenticatedEnvelope' as value
    from source
), data as (
  select state, value, value -> 'data' as value_data
    from envelope
), rhythms as (
  select coalesce(
      pg_catalog.jsonb_agg(
        rhythm.value || pg_catalog.jsonb_build_object(
          'snoozePeriods',
          coalesce(rhythm.value -> 'snoozePeriods', '[]'::jsonb)
        )
        order by rhythm.ordinality
      ),
      '[]'::jsonb
    ) as value
    from data
    cross join lateral pg_catalog.jsonb_array_elements(
      data.value_data -> 'savedRhythms'
    ) with ordinality as rhythm(value, ordinality)
), upgraded as (
  select (data.state - 'tend2AuthenticatedEnvelope')
      || pg_catalog.jsonb_build_object(
        'tend2AuthenticatedEnvelope',
        pg_catalog.jsonb_build_object(
          'format', 'tend.synthetic-preview',
          'schemaVersion', 68,
          'data', data.value_data || pg_catalog.jsonb_build_object(
            'savedRhythms', rhythms.value,
            'planningSettings', coalesce(data.value_data -> 'planningSettings', '[]'::jsonb),
            'planningPlans', coalesce(data.value_data -> 'planningPlans', '[]'::jsonb)
          )
        )
      ) as state
    from data cross join rhythms
)
select public.tend_restore_account_backup_upgrade(
  'e0000000-0000-4000-8000-000000000013',
  2,
  1,
  (
    select payload_hash
      from private.tend_backup_labels
     where id = 'e0000000-0000-4000-8000-000000000013'
  ),
  'd0000000-0000-4000-8000-000000000013',
  (select state from upgraded)
);
SQL
  echo "Upgrade restore unexpectedly overwrote a concurrent account save" >&2
  exit 1
fi
wait "$writer_pid"
writer_pid=""
assert_race_preserved_save "$upgrade_user" "$upgrade_restore_log"
