#!/usr/bin/env bash
set -euo pipefail

if [ "$#" -ne 1 ]; then
  echo "Usage: $0 test-database" >&2
  exit 2
fi

database_name="$1"
timezone_elapsed="/tmp/tend-backup-retention-timezone-$$"
schedule_elapsed="/tmp/tend-backup-retention-schedule-$$"
save_elapsed="/tmp/tend-backup-retention-save-$$"
trap 'rm -f "$timezone_elapsed" "$schedule_elapsed" "$save_elapsed"' EXIT

psql --set ON_ERROR_STOP=1 --dbname "$database_name" <<'SQL'
update private.tend_backup_capacity
   set maximum_account_bytes = 33554432,
       enabled = true
 where singleton;
update private.tend_backup_settings
   set time_block_settings = null,
       time_blocks_updated_at = null
 where user_id <> 'f0000000-0000-4000-8000-000000000006';
insert into auth.users (id, email)
values ('f0000000-0000-4000-8000-000000000006', 'backup-lock@example.test');
insert into private.tend_backup_settings (
  user_id, time_zone, time_zone_updated_at, time_zone_source,
  time_block_settings, time_blocks_updated_at
)
values (
  'f0000000-0000-4000-8000-000000000006',
  'UTC',
  clock_timestamp() - interval '2 days',
  'user-selected',
  '{"blocks":[{"id":"probe","name":"Probe","start":"00:01"}],"sleepStart":"22:00"}'::jsonb,
  clock_timestamp() - interval '2 days'
);
select set_config(
  'request.jwt.claim.sub',
  'f0000000-0000-4000-8000-000000000006',
  false
);
select private.tend_backup_capture_source(
  'f0000000-0000-4000-8000-000000000006',
  1,
  1,
  clock_timestamp() - interval '12 hours',
  'UTC',
  '{"tend2AuthenticatedEnvelope":{"format":"tend.synthetic-preview","schemaVersion":65,"data":{"timeBlocks":{"blocks":[{"id":"probe","name":"Probe","start":"00:01"}],"sleepStart":"22:00"},"probe":"initial"}}}'::jsonb
);
create table private.test_backup_lock_probe (user_id uuid primary key);
create function private.test_backup_dispatch_pause()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.user_id = 'f0000000-0000-4000-8000-000000000006' then
    insert into private.test_backup_lock_probe(user_id)
    values (new.user_id)
    on conflict do nothing;
    if found then
      perform pg_catalog.pg_sleep(3);
    end if;
  end if;
  return new;
end;
$$;
create trigger backup_dispatch_pause
  before insert on private.tend_backup_labels
  for each row execute function private.test_backup_dispatch_pause();
SQL

(psql --set ON_ERROR_STOP=1 --dbname "$database_name" \
  --command='select private.tend_backup_dispatch(clock_timestamp())' >/dev/null) &
dispatch_pid=$!
sleep 0.3

(
  start=$(date +%s)
  psql --set ON_ERROR_STOP=1 --dbname "$database_name" <<'SQL' >/dev/null
update private.tend_backup_settings
   set time_zone = 'America/New_York',
       time_zone_updated_at = clock_timestamp(),
       time_zone_source = 'user-selected'
 where user_id = 'f0000000-0000-4000-8000-000000000006';
SQL
  end=$(date +%s)
  echo $((end - start)) >"$timezone_elapsed"
) &
timezone_pid=$!

(
  start=$(date +%s)
  psql --set ON_ERROR_STOP=1 --dbname "$database_name" <<'SQL' >/dev/null
update private.tend_backup_settings
   set time_block_settings =
         '{"blocks":[{"id":"probe","name":"Probe","start":"12:00"}],"sleepStart":"22:00"}'::jsonb,
       time_blocks_updated_at = clock_timestamp()
 where user_id = 'f0000000-0000-4000-8000-000000000006';
SQL
  end=$(date +%s)
  echo $((end - start)) >"$schedule_elapsed"
) &
schedule_pid=$!

wait "$dispatch_pid"
wait "$timezone_pid"
wait "$schedule_pid"

timezone_seconds=$(cat "$timezone_elapsed")
schedule_seconds=$(cat "$schedule_elapsed")
if [ "$timezone_seconds" -lt 2 ] || [ "$schedule_seconds" -lt 2 ]; then
  echo "Concurrent time-zone/schedule updates did not wait for boundary dispatch" >&2
  exit 1
fi

psql --set ON_ERROR_STOP=1 --dbname "$database_name" <<'SQL'
do $$
begin
  if not exists (
    select 1
      from private.tend_backup_settings
     where user_id = 'f0000000-0000-4000-8000-000000000006'
       and time_zone = 'America/New_York'
       and time_block_settings #>> '{blocks,0,start}' = '12:00'
  ) then
    raise exception 'Concurrent time-zone or schedule update was lost';
  end if;
end;
$$;

create table private.test_backup_delete_probe (user_id uuid primary key);
create function private.test_backup_source_delete_pause()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.user_id = 'f0000000-0000-4000-8000-000000000006' then
    insert into private.test_backup_delete_probe(user_id)
    values (old.user_id)
    on conflict do nothing;
    if found then
      perform pg_catalog.pg_sleep(3);
    end if;
  end if;
  return old;
end;
$$;
create trigger backup_delete_pause
  before delete on private.tend_backup_source_versions
  for each row execute function private.test_backup_source_delete_pause();
truncate private.test_backup_delete_probe;
select set_config(
  'request.jwt.claim.sub',
  'f0000000-0000-4000-8000-000000000006',
  false
);
select private.tend_backup_capture_source(
  'f0000000-0000-4000-8000-000000000006',
  2,
  1,
  clock_timestamp() - interval '2 seconds',
  'America/New_York',
  '{"tend2AuthenticatedEnvelope":{"format":"tend.synthetic-preview","schemaVersion":65,"data":{"timeBlocks":{"blocks":[{"id":"probe","name":"Probe","start":"12:00"}],"sleepStart":"22:00"},"probe":"second"}}}'::jsonb
);
select private.tend_backup_capture_source(
  'f0000000-0000-4000-8000-000000000006',
  3,
  1,
  clock_timestamp() - interval '1 second',
  'America/New_York',
  '{"tend2AuthenticatedEnvelope":{"format":"tend.synthetic-preview","schemaVersion":65,"data":{"timeBlocks":{"blocks":[{"id":"probe","name":"Probe","start":"12:00"}],"sleepStart":"22:00"},"probe":"third"}}}'::jsonb
);
SQL

(psql --set ON_ERROR_STOP=1 --dbname "$database_name" \
  --command='select private.tend_backup_dispatch(clock_timestamp())' >/dev/null) &
dispatch_pid=$!
sleep 0.3

(
  start=$(date +%s)
  psql --set ON_ERROR_STOP=1 --dbname "$database_name" <<'SQL' >/dev/null
select set_config(
  'request.jwt.claim.sub',
  'f0000000-0000-4000-8000-000000000006',
  false
);
select private.tend_backup_capture_source(
  'f0000000-0000-4000-8000-000000000006',
  4,
  1,
  clock_timestamp(),
  'America/New_York',
  '{"tend2AuthenticatedEnvelope":{"format":"tend.synthetic-preview","schemaVersion":65,"data":{"timeBlocks":{"blocks":[{"id":"probe","name":"Probe","start":"12:00"}],"sleepStart":"22:00"},"probe":"fourth"}}}'::jsonb
);
SQL
  end=$(date +%s)
  echo $((end - start)) >"$save_elapsed"
) &
save_pid=$!

wait "$dispatch_pid"
wait "$save_pid"
save_seconds=$(cat "$save_elapsed")
if [ "$save_seconds" -lt 2 ]; then
  echo "Concurrent source capture did not wait for cleanup/compaction" >&2
  exit 1
fi

psql --set ON_ERROR_STOP=1 --dbname "$database_name" <<'SQL'
do $$
begin
  if exists (
    select 1 from private.tend_backup_source_versions
     where user_id = 'f0000000-0000-4000-8000-000000000006'
       and revision = 2
  )
    or (select count(*) from private.tend_backup_source_versions
         where user_id = 'f0000000-0000-4000-8000-000000000006'
           and revision in (3, 4)) <> 2 then
    raise exception 'Source capture raced with or was lost during compaction';
  end if;
end;
$$;
SQL

printf 'Concurrent scheduler/settings/capture locks passed (timezone=%ss schedule=%ss save=%ss).\n' \
  "$timezone_seconds" "$schedule_seconds" "$save_seconds"
