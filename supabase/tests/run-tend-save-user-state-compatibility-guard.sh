#!/usr/bin/env bash
set -euo pipefail

if ! command -v docker >/dev/null 2>&1 \
  || ! command -v psql >/dev/null 2>&1 \
  || ! command -v postgrest >/dev/null 2>&1; then
  echo "Docker, psql, and PostgREST are required for this disposable test." >&2
  exit 2
fi

repo_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
runtime_dir="$(mktemp -d "${TMPDIR:-/tmp}/tend-compat-guard.XXXXXX")"
container_name=''
server_pid=''
database_name=''
test_log="$runtime_dir/test.log"
config_path="$runtime_dir/postgrest.conf"
response_path="$runtime_dir/response.json"

cleanup() {
  if [ -n "$server_pid" ]; then
    kill "$server_pid" 2>/dev/null || true
    wait "$server_pid" 2>/dev/null || true
  fi
  if [ -n "$container_name" ] && docker inspect "$container_name" >/dev/null 2>&1; then
    docker stop "$container_name" >/dev/null 2>&1 || true
  fi
  rm -rf -- "$runtime_dir"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

backup_envelope="$(
  cd "$repo_root/foundation-preview"
  node --experimental-strip-types --input-type=module -e "
    import { createBackupCompatibilityEnvelope } from './tests/backup-compatibility-fixture.ts';
    const envelope = createBackupCompatibilityEnvelope(65);
    process.stdout.write(JSON.stringify(envelope));
  "
)"
backup_compatibility_envelopes="$(
  cd "$repo_root/foundation-preview"
  node --experimental-strip-types --input-type=module -e "
    import {
      createBackupCompatibilityEnvelope,
      SUPPORTED_AUTOMATIC_BACKUP_SCHEMAS
    } from './tests/backup-compatibility-fixture.ts';
    process.stdout.write(JSON.stringify(Object.fromEntries(
      SUPPORTED_AUTOMATIC_BACKUP_SCHEMAS.map(version => [
        String(version),
        createBackupCompatibilityEnvelope(version)
      ])
    )));
  "
)"
backup_v68_envelope="$(
  cd "$repo_root/foundation-preview"
  node --experimental-strip-types --input-type=module -e "
    import { createBackupCompatibilityEnvelope } from './tests/backup-compatibility-fixture.ts';
    process.stdout.write(JSON.stringify(createBackupCompatibilityEnvelope(68)));
  "
)"
backup_date="$(TZ=UTC date +%F)"
postgrest_version="$(postgrest --version)"
printf 'PostgREST %s\n' "$postgrest_version"

run_version() {
  local pg_version="$1"
  local safe_name="tend-compat-guard-pg${pg_version}-$$"
  local database
  local port
  local jwt_secret
  local api_port
  local token
  local status
  local first_pid
  local second_pid
  local first_status
  local second_status
  local revision
  local race_user='88000000-0000-4000-8000-000000000007'
  local api_user='88000000-0000-4000-8000-000000000006'

  container_name="$safe_name"
  database="tend_compat_guard_pg${pg_version}_$$"
  database_name="$database"
  docker run --rm --detach \
    --name "$container_name" \
    --env POSTGRES_HOST_AUTH_METHOD=trust \
    --publish 127.0.0.1::5432 \
    "postgres:$pg_version" >/dev/null

  port="$(docker port "$container_name" 5432/tcp | sed 's/.*://')"
  for _ in $(seq 1 60); do
    if pg_isready --host 127.0.0.1 --port "$port" --username postgres >/dev/null 2>&1; then
      break
    fi
    sleep 1
  done
  if ! pg_isready --host 127.0.0.1 --port "$port" --username postgres >/dev/null 2>&1; then
    echo "PostgreSQL $pg_version did not become ready." >&2
    exit 1
  fi

  export PGHOST=127.0.0.1 PGPORT="$port" PGUSER=postgres PGDATABASE=postgres
  createdb "$database"
  if ! psql --no-psqlrc --set ON_ERROR_STOP=1 --dbname "$database" \
    --set "backup_preview_envelope=$backup_envelope" \
    --set "backup_label_date=$backup_date" \
    --file "$repo_root/supabase/tests/automatic_account_backups.sql" \
    >"$test_log" 2>&1; then
    cat "$test_log" >&2
    echo "The existing disposable backup/restore foundation failed on PostgreSQL $pg_version." >&2
    exit 1
  fi

  if ! psql --no-psqlrc --set ON_ERROR_STOP=1 --dbname "$database" \
    --file "$repo_root/supabase/migrations/20261109164116_stale_revision_exceptions_p0001.sql" \
    >"$test_log" 2>&1; then
    cat "$test_log" >&2
    echo "The current stale-revision RPC migration failed on PostgreSQL $pg_version." >&2
    exit 1
  fi

  local rpc_before_guard
  rpc_before_guard="$(psql --no-psqlrc --tuples-only --no-align --dbname "$database" \
    --command="select pg_catalog.jsonb_build_array(function.proowner::regrole::text, function.prosecdef, function.proconfig, function.proacl, pg_catalog.md5(function.prosrc))::text from pg_catalog.pg_proc function where function.oid = 'public.tend_save_user_state(jsonb,bigint,integer)'::regprocedure")"

  if ! psql --no-psqlrc --set ON_ERROR_STOP=1 --dbname "$database" \
    --file "$repo_root/supabase/migrations/202612120001_tend_user_state_compatibility_guard.sql" \
    >"$test_log" 2>&1; then
    cat "$test_log" >&2
    echo "The compatibility migration failed on PostgreSQL $pg_version." >&2
    exit 1
  fi

  if ! psql --no-psqlrc --set ON_ERROR_STOP=1 --dbname "$database" \
    --set "backup_preview_envelope=$backup_envelope" \
    --file "$repo_root/supabase/tests/tend_save_user_state_compatibility_guard.sql" \
    >"$test_log" 2>&1; then
    cat "$test_log" >&2
    echo "The compatibility save/restore tests failed on PostgreSQL $pg_version." >&2
    exit 1
  fi

  if ! psql --no-psqlrc --set ON_ERROR_STOP=1 --dbname "$database" \
    --file "$repo_root/supabase/migrations/202612120002_backup_v68_compatibility.sql" \
    >"$test_log" 2>&1; then
    cat "$test_log" >&2
    echo "The v68 backup compatibility migration failed on PostgreSQL $pg_version." >&2
    exit 1
  fi

  if ! psql --no-psqlrc --set ON_ERROR_STOP=1 --dbname "$database" \
    --file "$repo_root/supabase/migrations/202612120003_backup_upgrade_restore.sql" \
    >"$test_log" 2>&1; then
    cat "$test_log" >&2
    echo "The explicit backup upgrade-restore migration failed on PostgreSQL $pg_version." >&2
    exit 1
  fi

  if ! psql --no-psqlrc --set ON_ERROR_STOP=1 --dbname "$database" \
    --set "backup_compatibility_envelopes=$backup_compatibility_envelopes" \
    --file "$repo_root/supabase/tests/tend_backup_v68_compatibility.sql" \
    >"$test_log" 2>&1; then
    cat "$test_log" >&2
    echo "The v65-v68 backup capture, preview, restore, or recovery tests failed on PostgreSQL $pg_version." >&2
    exit 1
  fi
  if ! bash "$repo_root/supabase/tests/historical_backup_restore_concurrency.sh" \
    "$database" "$backup_v68_envelope" "$backup_envelope" >"$test_log" 2>&1; then
    cat "$test_log" >&2
    echo "The concurrent v68 restore/save test failed on PostgreSQL $pg_version." >&2
    exit 1
  fi

  psql --no-psqlrc --set ON_ERROR_STOP=1 --dbname "$database" <<SQL >/dev/null
select pg_catalog.set_config('request.jwt.claim.sub', '$race_user', false);
select * from public.tend_save_user_state(
  '{"tend2AuthenticatedEnvelope":{"format":"tend.synthetic-preview","schemaVersion":65,"data":{}}}'::jsonb,
  0,
  1
);
create function private.tend_test_compatibility_write_delay()
returns trigger language plpgsql set search_path = '' as \$\$
begin
  if new.user_id = '$race_user'::uuid then
    perform pg_catalog.pg_sleep(0.35);
  end if;
  return new;
end;
\$\$;
create trigger aa_tend_test_compatibility_write_delay
before update on public.tend_user_state
for each row execute function private.tend_test_compatibility_write_delay();
SQL

  local concurrent_payload_one='{"p_state":{"tend2AuthenticatedEnvelope":{"format":"tend.synthetic-preview","schemaVersion":66,"data":{"race":"one"}}},"p_expected_revision":1,"p_schema_version":1}'
  local concurrent_payload_two='{"p_state":{"tend2AuthenticatedEnvelope":{"format":"tend.synthetic-preview","schemaVersion":66,"data":{"race":"two"}}},"p_expected_revision":1,"p_schema_version":1}'
  (
    psql --no-psqlrc --set ON_ERROR_STOP=1 --dbname "$database" \
      --command="select pg_catalog.set_config('request.jwt.claim.sub', '$race_user', false); select * from public.tend_save_user_state('$concurrent_payload_one'::jsonb -> 'p_state', 1, 1)" \
      >"$runtime_dir/concurrent-one.log" 2>&1
  ) &
  first_pid=$!
  (
    psql --no-psqlrc --set ON_ERROR_STOP=1 --dbname "$database" \
      --command="select pg_catalog.set_config('request.jwt.claim.sub', '$race_user', false); select * from public.tend_save_user_state('$concurrent_payload_two'::jsonb -> 'p_state', 1, 1)" \
      >"$runtime_dir/concurrent-two.log" 2>&1
  ) &
  second_pid=$!
  if wait "$first_pid"; then first_status=0; else first_status=1; fi
  if wait "$second_pid"; then second_status=0; else second_status=1; fi
  if [ "$first_status" -eq "$second_status" ]; then
    cat "$runtime_dir/concurrent-one.log" "$runtime_dir/concurrent-two.log" >&2
    echo "Expected exactly one concurrent save to succeed on PostgreSQL $pg_version." >&2
    exit 1
  fi
  if [ "$first_status" -eq 1 ] && ! grep -Fq 'Stale revision' "$runtime_dir/concurrent-one.log"; then
    cat "$runtime_dir/concurrent-one.log" >&2
    echo "The losing concurrent request did not retain the stale-revision response." >&2
    exit 1
  fi
  if [ "$second_status" -eq 1 ] && ! grep -Fq 'Stale revision' "$runtime_dir/concurrent-two.log"; then
    cat "$runtime_dir/concurrent-two.log" >&2
    echo "The losing concurrent request did not retain the stale-revision response." >&2
    exit 1
  fi
  revision="$(psql --no-psqlrc --tuples-only --no-align --dbname "$database" \
    --command="select revision from public.tend_user_state where user_id = '$race_user'")"
  if [ "$revision" != "2" ]; then
    echo "Concurrent save changed the revision by an unexpected amount on PostgreSQL $pg_version." >&2
    exit 1
  fi
  psql --no-psqlrc --set ON_ERROR_STOP=1 --dbname "$database" <<SQL >/dev/null
drop trigger aa_tend_test_compatibility_write_delay on public.tend_user_state;
drop function private.tend_test_compatibility_write_delay();
SQL

  jwt_secret="$(openssl rand -hex 32)"
  api_port="$(node - <<'NODE'
const net = require('node:net');
const server = net.createServer();
server.listen(0, '127.0.0.1', () => {
  process.stdout.write(String(server.address().port));
  server.close();
});
NODE
)"
  cat >"$config_path" <<CONFIG
db-uri = "postgresql://authenticator@127.0.0.1:${port}/${database}"
db-schemas = "public"
db-anon-role = "anon"
db-extra-search-path = "public, extensions"
server-host = "127.0.0.1"
server-port = $api_port
jwt-secret = "$jwt_secret"
log-level = "error"
CONFIG
  postgrest "$config_path" >"$runtime_dir/postgrest.log" 2>&1 &
  server_pid=$!
  for _ in $(seq 1 60); do
    if curl --silent --fail "http://127.0.0.1:$api_port/" >/dev/null; then
      break
    fi
    sleep 0.1
  done
  if ! curl --silent --fail "http://127.0.0.1:$api_port/" >/dev/null; then
    cat "$runtime_dir/postgrest.log" >&2
    echo "PostgREST did not become ready on PostgreSQL $pg_version." >&2
    exit 1
  fi

  token="$(JWT_SECRET="$jwt_secret" JWT_SUBJECT="$api_user" node - <<'NODE'
const crypto = require('node:crypto');
const encode = value => Buffer.from(JSON.stringify(value)).toString('base64url');
const secret = process.env.JWT_SECRET;
const subject = process.env.JWT_SUBJECT;
const unsigned = `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode({
  role: 'authenticated',
  sub: subject,
  aud: 'authenticated',
  exp: Math.floor(Date.now() / 1000) + 60
})}`;
process.stdout.write(`${unsigned}.${crypto.createHmac('sha256', secret).update(unsigned).digest('base64url')}`);
NODE
)"

  status="$(curl --silent --show-error --output "$response_path" --write-out '%{http_code}' \
    --request POST "http://127.0.0.1:$api_port/rpc/tend_save_user_state" \
    --header "Authorization: Bearer $token" \
    --header 'Content-Type: application/json' \
    --data '{"p_state":{"tend2AuthenticatedEnvelope":{"format":"tend.synthetic-preview","schemaVersion":65,"data":{}}},"p_expected_revision":0,"p_schema_version":1}')"
  case "$status" in
    2??) ;;
    *)
      cat "$response_path" >&2
      echo "PostgREST supported save failed with HTTP $status on PostgreSQL $pg_version." >&2
      exit 1
      ;;
  esac

  for payload in \
    '{"p_state":{"tend2AuthenticatedEnvelope":{"format":"tend.synthetic-preview","schemaVersion":68,"data":{}}},"p_expected_revision":1,"p_schema_version":1}'; do
    status="$(curl --silent --show-error --output "$response_path" --write-out '%{http_code}' \
      --request POST "http://127.0.0.1:$api_port/rpc/tend_save_user_state" \
      --header "Authorization: Bearer $token" \
      --header 'Content-Type: application/json' \
      --data "$payload")"
    case "$status" in
      2??) ;;
      *)
        cat "$response_path" >&2
        echo "PostgREST v68 supported save failed with HTTP $status on PostgreSQL $pg_version." >&2
        exit 1
        ;;
    esac

  done

  for payload in \
    '{"p_state":{"tend2AuthenticatedEnvelope":{"format":"tend.synthetic-preview","schemaVersion":65,"data":{}}},"p_expected_revision":2,"p_schema_version":1}' \
    '{"p_state":{"tend2AuthenticatedEnvelope":{"format":"tend.synthetic-preview","schemaVersion":69,"data":{}}},"p_expected_revision":2,"p_schema_version":1}' \
    '{"p_state":{"legacyField":true},"p_expected_revision":2,"p_schema_version":1}'; do
    status="$(curl --silent --show-error --output "$response_path" --write-out '%{http_code}' \
      --request POST "http://127.0.0.1:$api_port/rpc/tend_save_user_state" \
      --header "Authorization: Bearer $token" \
      --header 'Content-Type: application/json' \
      --data "$payload")"
    case "$status" in
      4??) ;;
      *)
        cat "$response_path" >&2
        echo "PostgREST compatibility rejection returned unexpected HTTP $status on PostgreSQL $pg_version." >&2
        exit 1
        ;;
    esac
    if ! grep -Fq 'TEND_COMPATIBILITY:' "$response_path"; then
      cat "$response_path" >&2
      echo "PostgREST did not return the actionable compatibility error on PostgreSQL $pg_version." >&2
      exit 1
    fi
    revision="$(psql --no-psqlrc --tuples-only --no-align --dbname "$database" \
      --command="select revision from public.tend_user_state where user_id = '$api_user'")"
    if [ "$revision" != "2" ]; then
      echo "A rejected PostgREST write changed the revision on PostgreSQL $pg_version." >&2
      exit 1
    fi
  done

  local backup_preview_user='88000000-0000-4000-8000-000000000008'
  local backup_label_id
  local backup_source_hash
  local backup_token
  backup_label_id="$(psql --no-psqlrc --tuples-only --no-align --dbname "$database" \
    --command="select id from private.tend_backup_labels where user_id = '$backup_preview_user' and kind = 'daily' and source_revision = 7")"
  backup_source_hash="$(psql --no-psqlrc --tuples-only --no-align --dbname "$database" \
    --command="select payload_hash from private.tend_backup_labels where id = '$backup_label_id'")"
  backup_token="$(JWT_SECRET="$jwt_secret" JWT_SUBJECT="$backup_preview_user" node - <<'NODE'
const crypto = require('node:crypto');
const encode = value => Buffer.from(JSON.stringify(value)).toString('base64url');
const secret = process.env.JWT_SECRET;
const subject = process.env.JWT_SUBJECT;
const unsigned = `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode({
  role: 'authenticated',
  sub: subject,
  aud: 'authenticated',
  exp: Math.floor(Date.now() / 1000) + 60
})}`;
process.stdout.write(`${unsigned}.${crypto.createHmac('sha256', secret).update(unsigned).digest('base64url')}`);
NODE
)"
  status="$(curl --silent --show-error --output "$response_path" --write-out '%{http_code}' \
    --request POST "http://127.0.0.1:$api_port/rpc/tend_preview_account_backup" \
    --header "Authorization: Bearer $backup_token" \
    --header 'Content-Type: application/json' \
    --data "{\"p_label_id\":\"$backup_label_id\"}")"
  case "$status" in
    2??) ;;
    *)
      cat "$response_path" >&2
      echo "PostgREST v68 backup preview failed with HTTP $status on PostgreSQL $pg_version." >&2
      exit 1
      ;;
  esac
  for field in \
    '"sourceSchemaVersion"[[:space:]]*:[[:space:]]*68' \
    '"sourcePayloadHash"' \
    'scoreSnapshot' \
    'planningPlans' \
    'linkedSparkId'; do
    if ! grep -Eq "$field" "$response_path"; then
      cat "$response_path" >&2
      echo "PostgREST v68 preview omitted $field on PostgreSQL $pg_version." >&2
      exit 1
    fi
  done

  local backup_v65_label_id
  local backup_v65_hash
  local backup_v65_source_path="$runtime_dir/backup-v65-source.json"
  local backup_upgrade_request_path="$runtime_dir/backup-upgrade-request.json"
  backup_v65_label_id="$(psql --no-psqlrc --tuples-only --no-align --dbname "$database" \
    --command="select id from private.tend_backup_labels where user_id = '$backup_preview_user' and kind = 'daily' and source_revision = 1")"
  backup_v65_hash="$(psql --no-psqlrc --tuples-only --no-align --dbname "$database" \
    --command="select payload_hash from private.tend_backup_labels where id = '$backup_v65_label_id'")"
  psql --no-psqlrc --tuples-only --no-align --dbname "$database" \
    --command="select public.tend_preview_account_backup('$backup_v65_label_id'::uuid) -> 'sourceState' from (select pg_catalog.set_config('request.jwt.claim.sub', '$backup_preview_user', false)) context" \
    >"$backup_v65_source_path"
  SOURCE_PATH="$backup_v65_source_path" LABEL_ID="$backup_v65_label_id" SOURCE_HASH="$backup_v65_hash" node - <<'NODE' \
    >"$backup_upgrade_request_path"
const fs = require('node:fs');
const state = JSON.parse(fs.readFileSync(process.env.SOURCE_PATH, 'utf8'));
const previous = state.tend2AuthenticatedEnvelope;
const data = JSON.parse(JSON.stringify(previous.data));
data.savedRhythms = (data.savedRhythms || []).map(rhythm => ({
  ...rhythm,
  snoozePeriods: rhythm.snoozePeriods || []
}));
data.planningSettings = data.planningSettings || [];
data.planningPlans = data.planningPlans || [];
state.tend2AuthenticatedEnvelope = {
  format: 'tend.synthetic-preview',
  schemaVersion: 68,
  data
};
process.stdout.write(JSON.stringify({
  p_label_id: process.env.LABEL_ID,
p_expected_revision: 11,
  p_expected_source_revision: 1,
  p_expected_payload_hash: process.env.SOURCE_HASH,
  p_request_id: 'd8000000-0000-4000-8000-000000000073',
  p_upgraded_state: state
}));
NODE
  status="$(curl --silent --show-error --output "$response_path" --write-out '%{http_code}' \
    --request POST "http://127.0.0.1:$api_port/rpc/tend_restore_account_backup_upgrade" \
    --header "Authorization: Bearer $backup_token" \
    --header 'Content-Type: application/json' \
    --data-binary "@$backup_upgrade_request_path")"
  case "$status" in
    2??) ;;
    *)
      cat "$response_path" >&2
      echo "PostgREST v65-to-v68 explicit upgrade restore failed with HTTP $status on PostgreSQL $pg_version." >&2
      exit 1
      ;;
  esac
  for field in '"upgradeApplied"[[:space:]]*:[[:space:]]*true' '"restoredRevision"[[:space:]]*:[[:space:]]*12'; do
    if ! grep -Eq "$field" "$response_path"; then
      cat "$response_path" >&2
      echo "PostgREST upgrade restore omitted $field on PostgreSQL $pg_version." >&2
      exit 1
    fi
  done
  if [ "$(psql --no-psqlrc --tuples-only --no-align --dbname "$database" \
    --command="select revision::text || ':' || (state #>> '{tend2AuthenticatedEnvelope,schemaVersion}') from public.tend_user_state where user_id = '$backup_preview_user'")" != "12:68" ]; then
    echo "PostgREST upgrade restore did not persist the v68 account at revision 12 on PostgreSQL $pg_version." >&2
    exit 1
  fi
  if [ "$(psql --no-psqlrc --tuples-only --no-align --dbname "$database" \
    --command="select payload_hash from private.tend_backup_labels where id = '$backup_v65_label_id'")" != "$backup_v65_hash" ]; then
    echo "PostgREST upgrade restore modified the original v65 backup on PostgreSQL $pg_version." >&2
    exit 1
  fi

  status="$(curl --silent --show-error --output "$response_path" --write-out '%{http_code}' \
    --request POST "http://127.0.0.1:$api_port/rpc/tend_restore_account_backup" \
    --header "Authorization: Bearer $backup_token" \
    --header 'Content-Type: application/json' \
    --data "{\"p_label_id\":\"$backup_label_id\",\"p_expected_revision\":12,\"p_expected_source_revision\":7,\"p_expected_payload_hash\":\"$backup_source_hash\",\"p_request_id\":\"d8000000-0000-4000-8000-000000000072\"}")"
  case "$status" in
    2??) ;;
    *)
      cat "$response_path" >&2
      echo "PostgREST v68 restore failed with HTTP $status on PostgreSQL $pg_version." >&2
      exit 1
      ;;
  esac
  if ! grep -Fq '"restoredRevision": 13' "$response_path"; then
    cat "$response_path" >&2
    echo "PostgREST v68 restore returned an unexpected revision on PostgreSQL $pg_version." >&2
    exit 1
  fi

  status="$(curl --silent --show-error --output "$response_path" --write-out '%{http_code}' \
    --request POST "http://127.0.0.1:$api_port/rpc/tend_preview_account_backup" \
    --header "Authorization: Bearer $token" \
    --header 'Content-Type: application/json' \
    --data "{\"p_label_id\":\"$backup_label_id\"}")"
  case "$status" in
    2??)
      cat "$response_path" >&2
      echo "PostgREST allowed another account to preview the v68 backup on PostgreSQL $pg_version." >&2
      exit 1
      ;;
    *)
      ;;
  esac
  if ! grep -Eq '"code"[[:space:]]*:[[:space:]]*"P0002"' "$response_path"; then
    cat "$response_path" >&2
    echo "PostgREST did not return the expected unavailable-backup error for another account on PostgreSQL $pg_version." >&2
    exit 1
  fi
  if grep -Fq 'Synthetic account fixture' "$response_path"; then
    echo "PostgREST leaked another account's backup document on PostgreSQL $pg_version." >&2
    exit 1
  fi

  if [ "$pg_version" = "17" ]; then
    if ! (
      cd "$repo_root/foundation-preview"
      VITE_PREVIEW_ACCESS_READY=true \
      VITE_TEND_SUPABASE_URL=https://synthetic.supabase.co \
      VITE_TEND_SUPABASE_PUBLISHABLE_KEY=synthetic-public-key \
      npm run build
    ) >>"$test_log" 2>&1; then
      cat "$test_log" >&2
      echo "The synthetic Pages browser artifact failed to build on PostgreSQL $pg_version." >&2
      exit 1
    fi
    local browser_token
    browser_token="$(JWT_SECRET="$jwt_secret" JWT_SUBJECT="$backup_preview_user" node - <<'NODE'
const crypto = require('node:crypto');
const encode = value => Buffer.from(JSON.stringify(value)).toString('base64url');
const secret = process.env.JWT_SECRET;
const subject = process.env.JWT_SUBJECT;
const unsigned = `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode({
  role: 'authenticated',
  sub: subject,
  aud: 'authenticated',
  exp: Math.floor(Date.now() / 1000) + 3600
})}`;
process.stdout.write(`${unsigned}.${crypto.createHmac('sha256', secret).update(unsigned).digest('base64url')}`);
NODE
)"
    if ! (
      cd "$repo_root/foundation-preview"
      TEND_E2E_USER_ID="$backup_preview_user" \
      TEND_E2E_TOKEN="$browser_token" \
      TEND_E2E_POSTGREST_URL="http://127.0.0.1:$api_port" \
      TEND_E2E_V65_BACKUP_LABEL_ID="$backup_v65_label_id" \
      TEND_E2E_V65_BACKUP_HASH="$backup_v65_hash" \
      TEND_E2E_SCREENSHOT_DIR="${TEND_E2E_SCREENSHOT_DIR:-}" \
      node --experimental-strip-types tests/authenticated-account-postgrest.browser.ts
    ) >"$test_log" 2>&1; then
      cat "$test_log" >&2
      echo "The synthetic browser-to-PostgREST flow failed on PostgreSQL $pg_version." >&2
      exit 1
    fi
    cat "$test_log"
  fi

  psql --no-psqlrc --set ON_ERROR_STOP=1 --dbname "$database" <<SQL >/dev/null
insert into auth.users (id, email)
values ('88000000-0000-4000-8000-000000000009', 'compat-rollback@example.test')
on conflict (id) do nothing;
select pg_catalog.set_config('request.jwt.claim.sub', '88000000-0000-4000-8000-000000000009', false);
select * from public.tend_save_user_state(
  '{"tend2AuthenticatedEnvelope":{"format":"tend.synthetic-preview","schemaVersion":65,"data":{}}}',
  0,
  1
);
SQL

  local state_backup_snapshot_before
  local state_backup_snapshot_after
  local rpc_after_rollback
  local upgrade_rpc_count_after_rollback
  local guard_trigger_count
  local guard_function_count
  local rollback_guard_revision
  state_backup_snapshot_before="$(psql --no-psqlrc --tuples-only --no-align --dbname "$database" \
    --command="select pg_catalog.md5(coalesce((select string_agg(user_id::text || ':' || pg_catalog.md5(state::text) || ':' || revision::text || ':' || updated_at::text, '|' order by user_id) from public.tend_user_state where user_id in ('$api_user'::uuid, '$race_user'::uuid, '88000000-0000-4000-8000-000000000005'::uuid, '$backup_preview_user'::uuid, '88000000-0000-4000-8000-000000000009'::uuid)), '') || ':' || (select pg_catalog.count(*)::text from private.tend_backup_labels where user_id in ('88000000-0000-4000-8000-000000000005'::uuid, '$backup_preview_user'::uuid)) || ':' || (select pg_catalog.count(*)::text from private.tend_backup_source_versions where user_id in ('88000000-0000-4000-8000-000000000005'::uuid, '$backup_preview_user'::uuid)))")"
  if ! psql --no-psqlrc --set ON_ERROR_STOP=1 --dbname "$database" \
    --file "$repo_root/supabase/proposals/rollback_202612120003_backup_upgrade_restore.sql" \
    >"$test_log" 2>&1; then
    cat "$test_log" >&2
    echo "The explicit backup upgrade-restore rollback failed on PostgreSQL $pg_version." >&2
    exit 1
  fi
  upgrade_rpc_count_after_rollback="$(psql --no-psqlrc --tuples-only --no-align --dbname "$database" \
    --command="select pg_catalog.count(*) from pg_catalog.pg_proc where oid = pg_catalog.to_regprocedure('public.tend_restore_account_backup_upgrade(uuid,bigint,bigint,text,uuid,jsonb)')")"
  if [ "$upgrade_rpc_count_after_rollback" != "0" ]; then
    echo "Upgrade restore RPC remained available after rollback on PostgreSQL $pg_version." >&2
    exit 1
  fi
  if ! psql --no-psqlrc --set ON_ERROR_STOP=1 --dbname "$database" \
    --file "$repo_root/supabase/proposals/rollback_202612120002_backup_v68_compatibility.sql" \
    >"$test_log" 2>&1; then
    cat "$test_log" >&2
    echo "The v68 backup compatibility rollback failed on PostgreSQL $pg_version." >&2
    exit 1
  fi
  if ! psql --no-psqlrc --set ON_ERROR_STOP=1 --dbname "$database" \
    --set VERBOSITY=verbose \
    --file /dev/stdin >"$test_log" 2>&1 <<'SQL'; then
select pg_catalog.set_config('request.jwt.claim.sub', '88000000-0000-4000-8000-000000000009', false);
select * from public.tend_save_user_state(
  '{"tend2AuthenticatedEnvelope":{"format":"tend.synthetic-preview","schemaVersion":68,"data":{}}}',
  1,
  1
);
SQL
    if ! grep -Fq 'TEND_COMPATIBILITY:' "$test_log"; then
      cat "$test_log" >&2
      echo "The v68 save was not rejected by the restored v66 compatibility policy on PostgreSQL $pg_version." >&2
      exit 1
    fi
  else
    echo "The restored v66 compatibility policy accepted a v68 save on PostgreSQL $pg_version." >&2
    exit 1
  fi
  rollback_guard_revision="$(psql --no-psqlrc --tuples-only --no-align --dbname "$database" \
    --command="select revision from public.tend_user_state where user_id = '88000000-0000-4000-8000-000000000009'")"
  if [ "$rollback_guard_revision" != "1" ]; then
    echo "A v68 save rejected after rollback changed the account revision on PostgreSQL $pg_version." >&2
    exit 1
  fi
  if ! psql --no-psqlrc --set ON_ERROR_STOP=1 --dbname "$database" \
    --file "$repo_root/supabase/proposals/rollback_202612120001_tend_user_state_compatibility_guard.sql" \
    >"$test_log" 2>&1; then
    cat "$test_log" >&2
    echo "The compatibility rollback failed on PostgreSQL $pg_version." >&2
    exit 1
  fi
  state_backup_snapshot_after="$(psql --no-psqlrc --tuples-only --no-align --dbname "$database" \
    --command="select pg_catalog.md5(coalesce((select string_agg(user_id::text || ':' || pg_catalog.md5(state::text) || ':' || revision::text || ':' || updated_at::text, '|' order by user_id) from public.tend_user_state where user_id in ('$api_user'::uuid, '$race_user'::uuid, '88000000-0000-4000-8000-000000000005'::uuid, '$backup_preview_user'::uuid, '88000000-0000-4000-8000-000000000009'::uuid)), '') || ':' || (select pg_catalog.count(*)::text from private.tend_backup_labels where user_id in ('88000000-0000-4000-8000-000000000005'::uuid, '$backup_preview_user'::uuid)) || ':' || (select pg_catalog.count(*)::text from private.tend_backup_source_versions where user_id in ('88000000-0000-4000-8000-000000000005'::uuid, '$backup_preview_user'::uuid)))")"
  rpc_after_rollback="$(psql --no-psqlrc --tuples-only --no-align --dbname "$database" \
    --command="select pg_catalog.jsonb_build_array(function.proowner::regrole::text, function.prosecdef, function.proconfig, function.proacl, pg_catalog.md5(function.prosrc))::text from pg_catalog.pg_proc function where function.oid = 'public.tend_save_user_state(jsonb,bigint,integer)'::regprocedure")"
  guard_trigger_count="$(psql --no-psqlrc --tuples-only --no-align --dbname "$database" \
    --command="select pg_catalog.count(*) from pg_catalog.pg_trigger where tgrelid = 'public.tend_user_state'::regclass and tgname = 'tend_user_state_compatibility_guard' and not tgisinternal")"
  guard_function_count="$(psql --no-psqlrc --tuples-only --no-align --dbname "$database" \
    --command="select pg_catalog.count(*) from pg_catalog.pg_proc where oid in (pg_catalog.to_regprocedure('private.tend_guard_user_state_compatibility()'), pg_catalog.to_regprocedure('private.tend_validate_user_state_compatibility(jsonb,jsonb)'))")"
  if [ "$state_backup_snapshot_before" != "$state_backup_snapshot_after" ] \
    || [ "$rpc_before_guard" != "$rpc_after_rollback" ] \
    || [ "$guard_trigger_count" != "0" ] \
    || [ "$guard_function_count" != "0" ]; then
    echo "Rollback changed canonical/backups/RPC configuration or left guard objects on PostgreSQL $pg_version." >&2
    exit 1
  fi

  printf 'PASS: PostgreSQL %s save/import guard, supported restore, rejected old restore, stale/concurrent writes, PostgREST HTTP contract\n' "$pg_version"
  printf 'PASS: PostgreSQL %s rollback preserved canonical state, backups, and original RPC configuration\n' "$pg_version"

  kill "$server_pid"
  wait "$server_pid" 2>/dev/null || true
  server_pid=''
  docker stop "$container_name" >/dev/null
  container_name=''
  database_name=''
  unset PGHOST PGPORT PGUSER PGDATABASE
}

run_version 14
run_version 17
