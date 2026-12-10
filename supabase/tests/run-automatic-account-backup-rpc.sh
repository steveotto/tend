#!/usr/bin/env bash
set -euo pipefail

if ! command -v postgrest >/dev/null 2>&1; then
  echo "PostgREST is required for this test (install PostgREST 14 or newer)." >&2
  exit 2
fi

database_name="tend_backup_rpc_test_$(date +%s)_$$"
authenticator_role="${database_name}_auth"
authenticator_password="$(openssl rand -hex 32)"
jwt_secret='local-only-test-secret-never-reused-for-production'
database_created=0
role_created=0
postgres_role_created=0
server_pid=''
runtime_dir="$(mktemp -d "${TMPDIR:-/tmp}/tend-backup-rpc.XXXXXX")"
foundation_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../foundation-preview" && pwd)"
config_path="$runtime_dir/postgrest.conf"
log_path="$runtime_dir/postgrest.log"
response_path="$runtime_dir/response.json"
backup_label_date="$(TZ=America/New_York date +%F)"

cleanup() {
  if [ -n "$server_pid" ]; then
    kill "$server_pid" 2>/dev/null || true
    wait "$server_pid" 2>/dev/null || true
  fi
  if [ "$database_created" -eq 1 ]; then
    dropdb --if-exists "$database_name" >/dev/null
  fi
  if [ "$role_created" -eq 1 ]; then
    psql --no-psqlrc --set ON_ERROR_STOP=1 --dbname postgres \
      --command "revoke anon, authenticated from $authenticator_role; drop role $authenticator_role" \
      >/dev/null
  fi
  if [ "$postgres_role_created" -eq 1 ]; then
    dropuser postgres
  fi
  rm -f -- "$config_path" "$log_path" "$response_path"
  rmdir -- "$runtime_dir"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

preview_envelope="$(
  cd "$foundation_root"
  node --experimental-strip-types --input-type=module -e "
    import { createEmptyPreviewData, createPreviewEnvelope } from './src/domain/preview-state.ts';
    const envelope = createPreviewEnvelope(createEmptyPreviewData());
    const version = process.env.TEND_TEST_ENVELOPE_SCHEMA_VERSION;
    if (version !== undefined && version !== '65' && version !== '66') throw new Error('Test envelope version must be 65 or 66');
    if (version) envelope.schemaVersion = Number(version);
    process.stdout.write(JSON.stringify(envelope));
  "
)"

createdb "$database_name"
database_created=1
if ! psql --no-psqlrc --tuples-only --no-align --dbname postgres \
  --command "select 1 from pg_catalog.pg_roles where rolname = 'postgres'" | grep -q '^1$'; then
  createuser --superuser postgres
  postgres_role_created=1
fi
bash "$(dirname "$0")/run-automatic-account-backups.sh" "$database_name" >/dev/null

psql --no-psqlrc --set ON_ERROR_STOP=1 \
  --set "backup_preview_envelope=$preview_envelope" \
  --set "backup_label_date=$backup_label_date" \
  --dbname "$database_name" <<SQL
begin;
create role $authenticator_role
  login noinherit nosuperuser nocreatedb nocreaterole noreplication
  password '$authenticator_password';
grant anon, authenticated to $authenticator_role;
insert into auth.users (id, email)
values
  ('81000000-0000-4000-8000-000000000001', 'backup-rpc-a@example.test'),
  ('82000000-0000-4000-8000-000000000002', 'backup-rpc-b@example.test')
on conflict (id) do nothing;
update private.tend_backup_capacity
   set maximum_total_bytes = 134217728,
       maximum_account_bytes = 33554432,
       maximum_database_bytes = 405692000,
       maximum_response_bytes_per_month = 268435456,
       enabled = true
 where singleton;
select set_config('request.jwt.claim.sub', '81000000-0000-4000-8000-000000000001', true);
select public.tend_initialize_account_backups('America/New_York');
select public.tend_save_user_state(
  pg_catalog.jsonb_build_object(
    'tend2AuthenticatedEnvelope',
    :'backup_preview_envelope'::jsonb,
    'personDetails',
    '[{"personId":"person-a","photoDataUrl":"data:image/jpeg;base64,/9j/2Q=="},{"personId":"person-b","photoDataUrl":"data:image/jpeg;base64,/9j/2Q=="}]'::jsonb,
    'strength',
    '{"workouts":[{"id":"workout-later","rhythmId":"rhythm-a","completionId":"completion-a"}],"settings":{"muscleIntervals":{"chest":7},"preferredRestDays":{"chest":1}}}'::jsonb
  ),
  0,
  1
);
select private.tend_backup_scheduled_run();
select private.tend_backup_capture_boundary(
  '81000000-0000-4000-8000-000000000001',
  'daily',
  :'backup_label_date'::date,
  null,
  '00:30',
  'America/New_York',
  private.tend_backup_local_boundary(:'backup_label_date'::date + 1, '00:30', 'America/New_York')
);
commit;
SQL
role_created=1

rpc_port="$(node - <<'NODE'
const net = require('node:net');
const server = net.createServer();
server.listen(0, '127.0.0.1', () => {
  process.stdout.write(String(server.address().port));
  server.close();
});
NODE
)"
cat >"$config_path" <<CONFIG
db-uri = "postgresql://$authenticator_role:$authenticator_password@127.0.0.1:${PGPORT:-5432}/$database_name"
db-schemas = "public"
db-anon-role = "anon"
db-extra-search-path = "public, extensions"
server-host = "127.0.0.1"
server-port = $rpc_port
jwt-secret = "$jwt_secret"
log-level = "error"
CONFIG

postgrest "$config_path" >"$log_path" 2>&1 &
server_pid=$!
for _ in $(seq 1 50); do
  if curl --silent --fail "http://127.0.0.1:$rpc_port/" >/dev/null; then
    break
  fi
  if ! kill -0 "$server_pid" 2>/dev/null; then
    cat "$log_path" >&2
    exit 1
  fi
  sleep 0.1
done
if ! curl --silent --fail "http://127.0.0.1:$rpc_port/" >/dev/null; then
  cat "$log_path" >&2
  echo "PostgREST did not become ready" >&2
  exit 1
fi

token_for() {
  node - "$jwt_secret" "$1" <<'NODE'
const crypto = require('node:crypto');
const [secret, subject] = process.argv.slice(2);
const encode = value => Buffer.from(JSON.stringify(value)).toString('base64url');
const unsigned = `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode({
  role: 'authenticated',
  sub: subject,
  aud: 'authenticated',
  exp: Math.floor(Date.now() / 1000) + 60
})}`;
const signature = crypto.createHmac('sha256', secret).update(unsigned).digest('base64url');
process.stdout.write(`${unsigned}.${signature}`);
NODE
}

rpc_post() {
  local function_name="$1"
  local token="$2"
  local payload="$3"
  local response_path="$runtime_dir/response.json"
  local status
  status="$(curl --silent --show-error \
    --output "$response_path" \
    --write-out '%{http_code}' \
    --request POST "http://127.0.0.1:$rpc_port/rpc/$function_name" \
    --header "Authorization: Bearer $token" \
    --header 'Content-Type: application/json' \
    --data "$payload")"
  case "$status" in
    2??) cat "$response_path" ;;
    *)
      echo "PostgREST $function_name returned HTTP $status:" >&2
      cat "$response_path" >&2
      return 1
      ;;
  esac
}

token_a="$(token_for '81000000-0000-4000-8000-000000000001')"
token_b="$(token_for '82000000-0000-4000-8000-000000000002')"

initialize_a="$(rpc_post tend_initialize_account_backups "$token_a" '{"p_initial_time_zone":"America/New_York"}')"
initialize_b="$(rpc_post tend_initialize_account_backups "$token_b" '{"p_initial_time_zone":"Asia/Tokyo"}')"
history_a="$(rpc_post tend_list_account_backups "$token_a" '{}')"
history_b="$(rpc_post tend_list_account_backups "$token_b" '{}')"
unauthenticated_status="$(curl --silent --output /dev/null --write-out '%{http_code}' \
  --request POST "http://127.0.0.1:$rpc_port/rpc/tend_list_account_backups" \
  --header 'Content-Type: application/json' \
  --data '{}')"

INITIALIZE_A="$initialize_a" INITIALIZE_B="$initialize_b" \
HISTORY_A="$history_a" HISTORY_B="$history_b" \
UNAUTHENTICATED_STATUS="$unauthenticated_status" node - <<'NODE'
const assert = require('node:assert/strict');
const initializeA = JSON.parse(process.env.INITIALIZE_A);
const initializeB = JSON.parse(process.env.INITIALIZE_B);
const historyA = JSON.parse(process.env.HISTORY_A);
const historyB = JSON.parse(process.env.HISTORY_B);
const unauthenticatedStatus = Number(process.env.UNAUTHENTICATED_STATUS);

assert.equal(initializeA.timeZone, 'America/New_York', 'unexpected Account A settings');
assert.equal(initializeB.timeZone, 'Asia/Tokyo', 'unexpected Account B settings');
assert.equal(historyA.settings.timeZone, 'America/New_York');
assert.equal(historyB.settings.timeZone, 'Asia/Tokyo');
const idsA = new Set(historyA.labels.map(label => label.id));
const idsB = new Set(historyB.labels.map(label => label.id));
assert.ok([...idsA].every(id => !idsB.has(id)), 'one synthetic account received the other account’s labels');
assert.ok(unauthenticatedStatus < 200 || unauthenticatedStatus >= 300, 'unauthenticated history request unexpectedly succeeded');
NODE

echo "Authenticated PostgREST backup RPC isolation checks passed."

TEND_BACKUP_RPC_URL="http://127.0.0.1:$rpc_port" \
TEND_BACKUP_RPC_TOKEN="$token_a" \
TEND_BACKUP_RPC_CURRENT_DATE="$backup_label_date" \
  npm --prefix "$foundation_root" run test:components -- \
    --testTimeout=15000 tests/automatic-account-backup-rpc.component.test.tsx
