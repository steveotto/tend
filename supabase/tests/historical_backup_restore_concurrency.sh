#!/usr/bin/env bash
set -euo pipefail

if [ "$#" -ne 2 ]; then
  echo "Usage: $0 database-name preview-envelope" >&2
  exit 2
fi

database_name="$1"
preview_envelope="$2"
case "$database_name" in
  ''|*[!a-zA-Z0-9_]*)
    echo "Database name must contain only letters, numbers, and underscores" >&2
    exit 2
    ;;
esac

lock_log="/tmp/tend-restore-lock-$$.log"
restore_log="/tmp/tend-restore-race-$$.log"
writer_pid=""

cleanup() {
  rm -f "$lock_log" "$restore_log"
}
trap cleanup EXIT

test_directory="$(cd "$(dirname "$0")" && pwd)"
psql --set ON_ERROR_STOP=1 \
  --set "backup_preview_envelope=$preview_envelope" \
  --dbname "$database_name" \
  --file "$test_directory/historical_backup_restore_concurrency_setup.sql"

psql --set ON_ERROR_STOP=1 --dbname "$database_name" >"$lock_log" 2>&1 <<'SQL' &
\set VERBOSITY verbose
select pg_catalog.set_config(
  'request.jwt.claim.sub',
  'a0000000-0000-4000-8000-000000000012',
  false
);
begin;
select revision
  from public.tend_user_state
 where user_id = 'a0000000-0000-4000-8000-000000000012'
 for update;
\echo restore_concurrency_lock_ready
select pg_catalog.pg_sleep(2);
update public.tend_user_state
   set state = jsonb_set(state, '{concurrencyMarker}', '"concurrent-save"'::jsonb),
       revision = 3,
       updated_at = clock_timestamp()
 where user_id = 'a0000000-0000-4000-8000-000000000012';
commit;
SQL
writer_pid=$!

lock_ready=0
for attempt in $(seq 1 50); do
  if grep -Fq 'restore_concurrency_lock_ready' "$lock_log"; then
    lock_ready=1
    break
  fi
  if ! kill -0 "$writer_pid" 2>/dev/null; then
    cat "$lock_log" >&2
    echo "The concurrent save finished before acquiring its test lock" >&2
    exit 1
  fi
  sleep 0.1
done
if [ "$lock_ready" -ne 1 ]; then
  cat "$lock_log" >&2
  echo "The concurrent save did not acquire its test lock" >&2
  exit 1
fi

if psql --set ON_ERROR_STOP=1 --dbname "$database_name" >"$restore_log" 2>&1 <<'SQL'; then
\set VERBOSITY verbose
select pg_catalog.set_config(
  'request.jwt.claim.sub',
  'a0000000-0000-4000-8000-000000000012',
  false
);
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
if ! grep -Fq '40001' "$restore_log" \
  || ! grep -Fq 'Stale account revision' "$restore_log"; then
  cat "$restore_log" >&2
  echo "The restore race did not fail with the expected revision conflict" >&2
  exit 1
fi

psql --set ON_ERROR_STOP=1 --dbname "$database_name" <<'SQL'
do $$
begin
  if (select revision
        from public.tend_user_state
       where user_id = 'a0000000-0000-4000-8000-000000000012') <> 3
    or (select state ->> 'concurrencyMarker'
          from public.tend_user_state
         where user_id = 'a0000000-0000-4000-8000-000000000012')
       <> 'concurrent-save'
    or exists (
      select 1
        from private.tend_backup_labels
       where user_id = 'a0000000-0000-4000-8000-000000000012'
         and kind = 'pre-restore'
    ) then
    raise exception 'The concurrent save was lost or the failed restore left a safety copy';
  end if;
end;
$$;
SQL
