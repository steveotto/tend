begin;

create schema if not exists private;
create schema if not exists extensions;

do $$
declare
  v_worker_role pg_catalog.pg_roles%rowtype;
begin
  select *
    into v_worker_role
    from pg_catalog.pg_roles
   where rolname = 'tend_backup_worker';

  if not found then
    create role tend_backup_worker nologin noinherit nosuperuser nobypassrls;
  elsif v_worker_role.rolcanlogin
    or v_worker_role.rolsuper
    or v_worker_role.rolinherit
    or v_worker_role.rolbypassrls
    or v_worker_role.rolcreatedb
    or v_worker_role.rolcreaterole
    or v_worker_role.rolreplication then
    raise exception 'Existing backup worker role has unsafe attributes'
      using errcode = '42501';
  end if;
end;
$$;

create extension if not exists pgcrypto with schema extensions;

grant usage on schema private, auth, extensions to tend_backup_worker;
grant execute on function auth.uid() to tend_backup_worker;

create table private.tend_backup_capacity (
  singleton boolean primary key default true check (singleton),
  maximum_total_bytes bigint not null check (maximum_total_bytes > 0),
  maximum_account_bytes bigint not null check (maximum_account_bytes > 0),
  maximum_database_bytes bigint not null check (maximum_database_bytes > 0),
  maximum_response_bytes_per_month bigint not null check (maximum_response_bytes_per_month > 0),
  enabled boolean not null default false,
  updated_at timestamptz not null default clock_timestamp()
);

insert into private.tend_backup_capacity (
  singleton,
  maximum_total_bytes,
  maximum_account_bytes,
  maximum_database_bytes,
  maximum_response_bytes_per_month
)
values (true, 134217728, 8388608, 405692000, 268435456)
on conflict (singleton) do nothing;

create table private.tend_backup_settings (
  user_id uuid primary key references auth.users(id),
  time_zone text not null,
  time_zone_updated_at timestamptz not null,
  time_zone_source text not null check (time_zone_source in ('first-browser', 'user-selected')),
  time_block_settings jsonb,
  time_blocks_updated_at timestamptz,
  created_at timestamptz not null default clock_timestamp(),
  check ((time_block_settings is null) = (time_blocks_updated_at is null))
);

create table private.tend_backup_assets (
  user_id uuid not null references auth.users(id),
  sha256 text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  byte_length integer not null check (byte_length between 1 and 450000),
  image_bytes bytea not null,
  created_at timestamptz not null default clock_timestamp(),
  orphaned_at timestamptz,
  primary key (user_id, sha256),
  check (octet_length(image_bytes) > 0)
);

create table private.tend_backup_payloads (
  user_id uuid not null references auth.users(id),
  payload_hash text not null check (payload_hash ~ '^[0-9a-f]{64}$'),
  archive_format_version integer not null check (archive_format_version > 0),
  source_schema_version integer not null check (source_schema_version > 0),
  document jsonb not null check (jsonb_typeof(document) = 'object'),
  document_bytes bigint not null check (document_bytes > 0),
  created_at timestamptz not null default clock_timestamp(),
  orphaned_at timestamptz,
  primary key (user_id, payload_hash)
);

create table private.tend_backup_payload_assets (
  user_id uuid not null,
  payload_hash text not null,
  asset_hash text not null,
  primary key (user_id, payload_hash, asset_hash),
  foreign key (user_id, payload_hash)
    references private.tend_backup_payloads(user_id, payload_hash) on delete cascade,
  foreign key (user_id, asset_hash)
    references private.tend_backup_assets(user_id, sha256) on delete restrict
);

create table private.tend_backup_source_versions (
  user_id uuid not null references auth.users(id),
  revision bigint not null check (revision > 0),
  source_schema_version integer not null check (source_schema_version > 0),
  saved_at timestamptz not null,
  time_zone text not null,
  payload_hash text not null,
  primary key (user_id, revision),
  foreign key (user_id, payload_hash)
    references private.tend_backup_payloads(user_id, payload_hash) on delete restrict
);

create index tend_backup_source_versions_boundary_idx
  on private.tend_backup_source_versions (user_id, saved_at desc, revision desc);

create table private.tend_backup_labels (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id),
  kind text not null check (kind in ('daily', 'block', 'pre-restore')),
  local_date date not null,
  block_id text,
  time_zone text not null,
  boundary_at timestamptz not null,
  source_revision bigint,
  payload_hash text,
  status text not null check (status in ('ready', 'unavailable')),
  unavailable_reason text,
  policy_version integer not null default 1 check (policy_version > 0),
  protected boolean not null default false,
  created_at timestamptz not null default clock_timestamp(),
  check (
    (kind = 'block' and block_id is not null)
    or (kind <> 'block' and block_id is null)
  ),
  check (
    (status = 'ready' and source_revision is not null and payload_hash is not null
      and unavailable_reason is null)
    or (status = 'unavailable' and source_revision is null and payload_hash is null
      and unavailable_reason is not null)
  ),
  foreign key (user_id, source_revision)
    references private.tend_backup_source_versions(user_id, revision) on delete restrict,
  foreign key (user_id, payload_hash)
    references private.tend_backup_payloads(user_id, payload_hash) on delete restrict
);

create unique index tend_backup_labels_daily_unique
  on private.tend_backup_labels (user_id, local_date)
  where kind = 'daily';

create unique index tend_backup_labels_block_unique
  on private.tend_backup_labels (user_id, local_date, block_id)
  where kind = 'block';

create unique index tend_backup_labels_pre_restore_unique
  on private.tend_backup_labels (user_id)
  where kind = 'pre-restore';

create index tend_backup_labels_account_date_idx
  on private.tend_backup_labels (user_id, local_date desc, boundary_at desc);

create table private.tend_backup_status (
  user_id uuid primary key references auth.users(id),
  state text not null check (state in ('waiting', 'ready', 'unavailable', 'error')),
  last_attempt_at timestamptz,
  last_success_at timestamptz,
  last_boundary_at timestamptz,
  last_error_code text,
  updated_at timestamptz not null default clock_timestamp()
);

create table private.tend_backup_response_usage (
  month_start date primary key,
  response_bytes bigint not null default 0 check (response_bytes >= 0),
  updated_at timestamptz not null default clock_timestamp()
);

revoke all on schema private from public, anon, authenticated;
grant usage on schema private to tend_backup_worker;
revoke all on all tables in schema private from public, anon, authenticated;
grant select, insert, update, delete on all tables in schema private to tend_backup_worker;
grant usage, select on all sequences in schema private to tend_backup_worker;
grant select on public.tend_user_state to tend_backup_worker;
revoke create on schema public from public, anon, authenticated;

drop policy if exists "Backup worker reads own state" on public.tend_user_state;
create policy "Backup worker reads own state"
  on public.tend_user_state for select to tend_backup_worker
  using (user_id = (select auth.uid()));

create or replace function private.tend_backup_sha256(p_bytes bytea)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_schema text;
  v_digest text;
begin
  select namespace.nspname
    into strict v_schema
    from pg_catalog.pg_extension extension
    join pg_catalog.pg_namespace namespace on namespace.oid = extension.extnamespace
   where extension.extname = 'pgcrypto';

  execute pg_catalog.format(
    'select pg_catalog.encode(%I.digest($1, %L), %L)',
    v_schema,
    'sha256',
    'hex'
  )
    into v_digest
    using p_bytes;
  return v_digest;
end;
$$;

create or replace function private.tend_backup_timezone_is_valid(p_time_zone text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_time_zone is not null
    and exists (
      select 1
        from pg_catalog.pg_timezone_names
       where name = p_time_zone
    );
$$;

create or replace function private.tend_backup_validate_time_blocks(p_value jsonb)
returns boolean
language plpgsql
immutable
security definer
set search_path = ''
as $$
declare
  v_block jsonb;
  v_id text;
  v_name text;
  v_start text;
  v_sleep_start text;
  v_previous_minutes integer := -1;
  v_minutes integer;
  v_ids text[] := array[]::text[];
  v_names text[] := array[]::text[];
  v_count integer;
begin
  if pg_catalog.jsonb_typeof(p_value) <> 'object'
    or pg_catalog.jsonb_typeof(p_value -> 'blocks') <> 'array'
    or pg_catalog.jsonb_typeof(p_value -> 'sleepStart') <> 'string' then
    return false;
  end if;

  v_count := pg_catalog.jsonb_array_length(p_value -> 'blocks');
  if v_count < 1 or v_count > 32 then
    return false;
  end if;
  v_sleep_start := p_value ->> 'sleepStart';
  if v_sleep_start !~ '^(?:[01][0-9]|2[0-3]):[0-5][0-9]$' then
    return false;
  end if;

  for v_block in
    select value from pg_catalog.jsonb_array_elements(p_value -> 'blocks')
  loop
    if pg_catalog.jsonb_typeof(v_block) <> 'object'
      or pg_catalog.jsonb_typeof(v_block -> 'id') <> 'string'
      or pg_catalog.jsonb_typeof(v_block -> 'name') <> 'string'
      or pg_catalog.jsonb_typeof(v_block -> 'start') <> 'string' then
      return false;
    end if;
    v_id := v_block ->> 'id';
    v_name := pg_catalog.btrim(v_block ->> 'name');
    v_start := v_block ->> 'start';
    if v_id = '' or v_name = ''
      or v_start !~ '^(?:[01][0-9]|2[0-3]):[0-5][0-9]$'
      or v_id = any(v_ids)
      or pg_catalog.lower(v_name) = any(v_names) then
      return false;
    end if;

    v_minutes := pg_catalog.split_part(v_start, ':', 1)::integer * 60
      + pg_catalog.split_part(v_start, ':', 2)::integer;
    if v_minutes <= v_previous_minutes then
      return false;
    end if;
    v_previous_minutes := v_minutes;
    v_ids := pg_catalog.array_append(v_ids, v_id);
    v_names := pg_catalog.array_append(v_names, pg_catalog.lower(v_name));
  end loop;

  return (
    pg_catalog.split_part(v_sleep_start, ':', 1)::integer * 60
      + pg_catalog.split_part(v_sleep_start, ':', 2)::integer
  ) > v_previous_minutes;
end;
$$;

create or replace function private.tend_backup_externalize_json(
  p_user_id uuid,
  p_value jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_result jsonb;
  v_key text;
  v_value jsonb;
  v_data_url text;
  v_base64 text;
  v_bytes bytea;
  v_hash text;
  v_stored_hash text;
  v_stored_length integer;
  v_stored_bytes bytea;
  v_prefix constant text := 'data:image/jpeg;base64,';
begin
  if pg_catalog.jsonb_typeof(p_value) = 'object' then
    v_result := '{}'::jsonb;
    for v_key, v_value in
      select key, value from pg_catalog.jsonb_each(p_value)
    loop
      if v_key = 'photoDataUrl' then
        if pg_catalog.jsonb_typeof(v_value) <> 'string'
          or v_value #>> '{}' = '' then
          raise exception 'Invalid backup photo source' using errcode = '22023';
        end if;
        v_data_url := v_value #>> '{}';
        if pg_catalog.left(v_data_url, pg_catalog.length(v_prefix)) <> v_prefix
          or pg_catalog.length(v_data_url) > 450000 then
          raise exception 'Invalid backup photo source' using errcode = '22023';
        end if;
        v_base64 := pg_catalog.substr(v_data_url, pg_catalog.length(v_prefix) + 1);
        if v_base64 = ''
          or v_base64 !~ '^[A-Za-z0-9+/]*={0,2}$'
          or pg_catalog.length(v_base64) % 4 <> 0 then
          raise exception 'Invalid backup photo source' using errcode = '22023';
        end if;
        v_bytes := pg_catalog.decode(v_base64, 'base64');
        if pg_catalog.octet_length(v_bytes) = 0
          or pg_catalog.replace(pg_catalog.encode(v_bytes, 'base64'), E'\n', '') <> v_base64 then
          raise exception 'Invalid backup photo source' using errcode = '22023';
        end if;
        v_hash := private.tend_backup_sha256(v_bytes);

        insert into private.tend_backup_assets (
          user_id, sha256, byte_length, image_bytes
        )
        values (
          p_user_id, v_hash, pg_catalog.octet_length(v_bytes), v_bytes
        )
        on conflict (user_id, sha256) do nothing;

        select sha256, byte_length, image_bytes
          into v_stored_hash, v_stored_length, v_stored_bytes
          from private.tend_backup_assets
         where user_id = p_user_id and sha256 = v_hash;
        if v_stored_hash is distinct from v_hash
          or v_stored_length is distinct from pg_catalog.octet_length(v_bytes)
          or v_stored_bytes is distinct from v_bytes
          or private.tend_backup_sha256(v_stored_bytes) is distinct from v_hash then
          raise exception 'Backup photo integrity check failed' using errcode = '22000';
        end if;

        v_result := v_result || pg_catalog.jsonb_build_object(
          v_key,
          pg_catalog.jsonb_build_object('__tendBackupAsset', v_hash)
        );
      else
        v_result := v_result || pg_catalog.jsonb_build_object(
          v_key,
          private.tend_backup_externalize_json(p_user_id, v_value)
        );
      end if;
    end loop;
    return v_result;
  elsif pg_catalog.jsonb_typeof(p_value) = 'array' then
    select coalesce(
      pg_catalog.jsonb_agg(
        private.tend_backup_externalize_json(p_user_id, value)
        order by ordinal
      ),
      '[]'::jsonb
    )
      into v_result
      from pg_catalog.jsonb_array_elements(p_value) with ordinality as values(value, ordinal);
    return v_result;
  end if;
  return p_value;
end;
$$;

create or replace function private.tend_backup_asset_references(p_value jsonb)
returns text[]
language plpgsql
immutable
security definer
set search_path = ''
as $$
declare
  v_key text;
  v_value jsonb;
  v_result text[] := array[]::text[];
  v_nested text[];
  v_hash text;
begin
  if pg_catalog.jsonb_typeof(p_value) = 'object' then
    for v_key, v_value in
      select key, value from pg_catalog.jsonb_each(p_value)
    loop
      if v_key = 'photoDataUrl'
        and pg_catalog.jsonb_typeof(v_value) = 'object'
        and pg_catalog.jsonb_typeof(v_value -> '__tendBackupAsset') = 'string' then
        v_hash := v_value ->> '__tendBackupAsset';
        if v_hash !~ '^[0-9a-f]{64}$' then
          raise exception 'Invalid backup photo reference' using errcode = '22000';
        end if;
        v_result := pg_catalog.array_append(v_result, v_hash);
      else
        v_nested := private.tend_backup_asset_references(v_value);
        v_result := v_result || v_nested;
      end if;
    end loop;
  elsif pg_catalog.jsonb_typeof(p_value) = 'array' then
    for v_value in
      select value from pg_catalog.jsonb_array_elements(p_value)
    loop
      v_nested := private.tend_backup_asset_references(v_value);
      v_result := v_result || v_nested;
    end loop;
  end if;

  select coalesce(array_agg(distinct asset_hash order by asset_hash), array[]::text[])
    into v_result
    from unnest(v_result) as refs(asset_hash);
  return v_result;
end;
$$;

create or replace function private.tend_backup_expand_json(
  p_user_id uuid,
  p_value jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_result jsonb;
  v_key text;
  v_value jsonb;
  v_hash text;
  v_bytes bytea;
  v_expected_hash text;
  v_data_url text;
  v_prefix constant text := 'data:image/jpeg;base64,';
begin
  if pg_catalog.jsonb_typeof(p_value) = 'object' then
    v_result := '{}'::jsonb;
    for v_key, v_value in
      select key, value from pg_catalog.jsonb_each(p_value)
    loop
      if v_key = 'photoDataUrl'
        and pg_catalog.jsonb_typeof(v_value) = 'object'
        and pg_catalog.jsonb_typeof(v_value -> '__tendBackupAsset') = 'string' then
        v_hash := v_value ->> '__tendBackupAsset';
        select image_bytes into v_bytes
          from private.tend_backup_assets
         where user_id = p_user_id and sha256 = v_hash;
        if not found then
          raise exception 'Backup photo asset is unavailable' using errcode = '22000';
        end if;
        v_expected_hash := private.tend_backup_sha256(v_bytes);
        if v_expected_hash is distinct from v_hash then
          raise exception 'Backup photo integrity check failed' using errcode = '22000';
        end if;
        v_data_url := v_prefix
          || pg_catalog.replace(pg_catalog.encode(v_bytes, 'base64'), E'\n', '');
        v_result := v_result || pg_catalog.jsonb_build_object(v_key, v_data_url);
      else
        v_result := v_result || pg_catalog.jsonb_build_object(
          v_key,
          private.tend_backup_expand_json(p_user_id, v_value)
        );
      end if;
    end loop;
    return v_result;
  elsif pg_catalog.jsonb_typeof(p_value) = 'array' then
    select coalesce(
      pg_catalog.jsonb_agg(
        private.tend_backup_expand_json(p_user_id, value)
        order by ordinal
      ),
      '[]'::jsonb
    )
      into v_result
      from pg_catalog.jsonb_array_elements(p_value) with ordinality as values(value, ordinal);
    return v_result;
  end if;
  return p_value;
end;
$$;

create or replace function private.tend_backup_relation_bytes()
returns bigint
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(sum(pg_catalog.pg_total_relation_size(
    pg_catalog.to_regclass(pg_catalog.format('private.%I', relation_name))
  )), 0)::bigint
    from (values
      ('tend_backup_assets'),
      ('tend_backup_payloads'),
      ('tend_backup_payload_assets'),
      ('tend_backup_source_versions'),
      ('tend_backup_labels'),
      ('tend_backup_settings'),
      ('tend_backup_status'),
      ('tend_backup_response_usage')
    ) as relations(relation_name);
$$;

create or replace function private.tend_backup_capture_source(
  p_user_id uuid,
  p_revision bigint,
  p_source_schema_version integer,
  p_saved_at timestamptz,
  p_time_zone text,
  p_state jsonb
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_envelope jsonb;
  v_time_blocks jsonb;
  v_archived_state jsonb;
  v_payload_hash text;
  v_asset_hash text;
  v_asset_hashes text[];
  v_document_bytes bigint;
  v_account_bytes bigint;
  v_total_bytes bigint;
  v_max_account_bytes bigint;
  v_max_total_bytes bigint;
  v_max_database_bytes bigint;
  v_current_database_bytes bigint;
  v_existing_document jsonb;
  v_existing_source_payload_hash text;
  v_timezone text;
begin
  if p_user_id is null or p_revision is null or p_revision < 1
    or p_source_schema_version is distinct from 1
    or p_state is null or pg_catalog.jsonb_typeof(p_state) <> 'object'
    or p_saved_at is null
    or auth.uid() is null or auth.uid() is distinct from p_user_id then
    raise exception 'Invalid backup source document' using errcode = '22023';
  end if;

  select maximum_total_bytes, maximum_account_bytes, maximum_database_bytes
    into v_max_total_bytes, v_max_account_bytes, v_max_database_bytes
    from private.tend_backup_capacity
   where singleton
   for update;
  if v_max_account_bytes is null then
    raise exception 'Backup capacity configuration is missing' using errcode = '55000';
  end if;

  v_envelope := p_state -> 'tend2AuthenticatedEnvelope';
  if pg_catalog.jsonb_typeof(v_envelope) <> 'object'
    or v_envelope ->> 'format' <> 'tend.synthetic-preview'
    or v_envelope -> 'schemaVersion' is distinct from '65'::jsonb
    or pg_catalog.jsonb_typeof(v_envelope -> 'data') <> 'object' then
    raise exception 'Unsupported or incomplete backup source envelope' using errcode = '22023';
  end if;

  v_time_blocks := v_envelope -> 'data' -> 'timeBlocks';
  if not private.tend_backup_validate_time_blocks(v_time_blocks) then
    raise exception 'Invalid backup time-block settings' using errcode = '22023';
  end if;
  if not private.tend_backup_timezone_is_valid(p_time_zone) then
    raise exception 'Invalid backup time zone' using errcode = '22023';
  end if;

  v_archived_state := private.tend_backup_externalize_json(p_user_id, p_state);
  v_asset_hashes := private.tend_backup_asset_references(v_archived_state);
  v_document_bytes := pg_catalog.octet_length(v_archived_state::text);

  select coalesce(sum(document_bytes), 0) + coalesce((
    select sum(byte_length) from private.tend_backup_assets where user_id = p_user_id
  ), 0)
    into v_account_bytes
    from private.tend_backup_payloads
   where user_id = p_user_id;

  select coalesce(sum(document_bytes), 0) + coalesce((
    select sum(byte_length) from private.tend_backup_assets
  ), 0)
    into v_total_bytes
    from private.tend_backup_payloads;

  v_payload_hash := private.tend_backup_sha256(
    pg_catalog.convert_to(v_archived_state::text, 'UTF8')
  );
  select document
    into v_existing_document
    from private.tend_backup_payloads
   where user_id = p_user_id
     and payload_hash = v_payload_hash;

  if v_existing_document is not null and v_existing_document is distinct from v_archived_state then
    raise exception 'Backup payload hash collision detected' using errcode = '22000';
  end if;

  if v_existing_document is null
    and v_account_bytes + v_document_bytes > v_max_account_bytes then
    raise exception 'Backup account capacity reached' using errcode = '54000';
  end if;
  if v_existing_document is null
    and v_total_bytes + v_document_bytes > v_max_total_bytes then
    raise exception 'Backup project capacity reached' using errcode = '54000';
  end if;

  v_timezone := p_time_zone;
  insert into private.tend_backup_settings (
    user_id,
    time_zone,
    time_zone_updated_at,
    time_zone_source
  )
  values (p_user_id, v_timezone, p_saved_at, 'first-browser')
  on conflict (user_id) do nothing;

  update private.tend_backup_settings
     set time_block_settings = v_time_blocks,
         time_blocks_updated_at = p_saved_at
   where user_id = p_user_id
     and time_block_settings is distinct from v_time_blocks;

  insert into private.tend_backup_payloads (
    user_id,
    payload_hash,
    archive_format_version,
    source_schema_version,
    document,
    document_bytes
  )
  values (
    p_user_id,
    v_payload_hash,
    1,
    (v_envelope ->> 'schemaVersion')::integer,
    v_archived_state,
    v_document_bytes
  )
  on conflict (user_id, payload_hash) do nothing;

  foreach v_asset_hash in array v_asset_hashes
  loop
    insert into private.tend_backup_payload_assets (user_id, payload_hash, asset_hash)
    values (p_user_id, v_payload_hash, v_asset_hash)
    on conflict do nothing;
    update private.tend_backup_assets
       set orphaned_at = null
     where user_id = p_user_id and sha256 = v_asset_hash;
  end loop;

  insert into private.tend_backup_source_versions (
    user_id,
    revision,
    source_schema_version,
    saved_at,
    time_zone,
    payload_hash
  )
  values (
    p_user_id,
    p_revision,
    p_source_schema_version,
    p_saved_at,
    v_timezone,
    v_payload_hash
  )
  on conflict (user_id, revision) do nothing;

  if not found then
    select payload_hash into v_existing_source_payload_hash
      from private.tend_backup_source_versions
     where user_id = p_user_id and revision = p_revision;
    if v_existing_source_payload_hash is distinct from v_payload_hash then
      raise exception 'Backup source revision collision detected' using errcode = '22000';
    end if;
  end if;

  v_current_database_bytes := pg_catalog.pg_database_size(pg_catalog.current_database());
  if v_current_database_bytes > v_max_database_bytes
    or private.tend_backup_relation_bytes() > v_max_total_bytes then
    raise exception 'Backup database capacity reached' using errcode = '54000';
  end if;

  insert into private.tend_backup_status (
    user_id, state, last_attempt_at, last_success_at, last_error_code, updated_at
  )
  values (p_user_id, 'ready', clock_timestamp(), clock_timestamp(), null, clock_timestamp())
  on conflict (user_id) do update
    set state = 'ready',
        last_attempt_at = excluded.last_attempt_at,
        last_success_at = excluded.last_success_at,
        last_error_code = null,
        updated_at = excluded.updated_at;
  return true;
end;
$$;

create or replace function private.tend_backup_record_failure(
  p_user_id uuid,
  p_code text,
  p_attempted_at timestamptz default clock_timestamp()
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into private.tend_backup_status (
    user_id, state, last_attempt_at, last_error_code, updated_at
  )
  values (
    p_user_id,
    'unavailable',
    p_attempted_at,
    coalesce(nullif(p_code, ''), 'backup-capture-failed'),
    clock_timestamp()
  )
  on conflict (user_id) do update
    set state = 'unavailable',
        last_attempt_at = excluded.last_attempt_at,
        last_error_code = excluded.last_error_code,
        updated_at = excluded.updated_at;
end;
$$;

create or replace function private.tend_backup_after_account_save()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_time_zone text;
  v_error_code text;
begin
  if not exists (
    select 1 from private.tend_backup_capacity
     where singleton and enabled
  ) then
    return new;
  end if;

  if auth.uid() is null or auth.uid() is distinct from new.user_id then
    perform private.tend_backup_record_failure(new.user_id, 'source-identity-unverified', new.updated_at);
    return new;
  end if;

  select time_zone
    into v_time_zone
    from private.tend_backup_settings
   where user_id = new.user_id;
  if v_time_zone is null then
    perform private.tend_backup_record_failure(new.user_id, 'time-zone-not-initialized', new.updated_at);
    return new;
  end if;

  begin
    perform private.tend_backup_capture_source(
      new.user_id,
      new.revision,
      new.schema_version,
      new.updated_at,
      v_time_zone,
      new.state
    );
  exception when others then
    v_error_code := case sqlstate
      when '54000' then 'capacity-reached'
      when '22000' then 'source-integrity-failed'
      when '22023' then 'source-validation-failed'
      else 'backup-capture-failed'
    end;
    perform private.tend_backup_record_failure(new.user_id, v_error_code, new.updated_at);
  end;
  return new;
end;
$$;

create trigger tend_backup_capture_account_state
  after insert or update of state, schema_version, revision, updated_at
  on public.tend_user_state
  for each row execute function private.tend_backup_after_account_save();

create or replace function private.tend_backup_local_boundary(
  p_local_date date,
  p_local_time text,
  p_time_zone text
)
returns timestamptz
language sql
stable
security definer
set search_path = ''
as $$
  select ((p_local_date::text || ' ' || p_local_time)::timestamp without time zone)
    at time zone p_time_zone;
$$;

create or replace function private.tend_backup_capture_boundary(
  p_user_id uuid,
  p_kind text,
  p_local_date date,
  p_block_id text,
  p_local_time text,
  p_time_zone text,
  p_boundary_at timestamptz
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_source private.tend_backup_source_versions%rowtype;
  v_previous_hash text;
begin
  select *
    into v_source
    from private.tend_backup_source_versions
   where user_id = p_user_id
     and saved_at <= p_boundary_at
   order by saved_at desc, revision desc
   limit 1;

  if not found then
    insert into private.tend_backup_labels (
      user_id, kind, local_date, block_id, time_zone, boundary_at,
      status, unavailable_reason
    )
    values (
      p_user_id, p_kind, p_local_date, p_block_id, p_time_zone, p_boundary_at,
      'unavailable', 'no-source-version-at-or-before-boundary'
    )
    on conflict do nothing;
    return false;
  end if;

  if p_kind = 'block' then
    select payload_hash
      into v_previous_hash
      from private.tend_backup_labels
     where user_id = p_user_id
       and status = 'ready'
       and boundary_at < p_boundary_at
     order by boundary_at desc
     limit 1;
    if v_previous_hash is not null and v_previous_hash = v_source.payload_hash then
      return false;
    end if;
  end if;

  insert into private.tend_backup_labels (
    user_id, kind, local_date, block_id, time_zone, boundary_at,
    source_revision, payload_hash, status, protected
  )
  values (
    p_user_id, p_kind, p_local_date, p_block_id, p_time_zone, p_boundary_at,
    v_source.revision, v_source.payload_hash, 'ready', false
  )
  on conflict do nothing;

  update private.tend_backup_payloads
     set orphaned_at = null
   where user_id = p_user_id and payload_hash = v_source.payload_hash;
  update private.tend_backup_assets asset
     set orphaned_at = null
    from private.tend_backup_payload_assets reference
   where reference.user_id = p_user_id
     and reference.payload_hash = v_source.payload_hash
     and asset.user_id = reference.user_id
     and asset.sha256 = reference.asset_hash;
  return true;
end;
$$;

create or replace function private.tend_backup_dispatch(
  p_now timestamptz default clock_timestamp()
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_setting private.tend_backup_settings%rowtype;
  v_local_date date;
  v_day date;
  v_block jsonb;
  v_boundary timestamptz;
  v_captured integer := 0;
  v_last_error text;
  v_backup_state text;
begin
  if not exists (
    select 1 from private.tend_backup_capacity
     where singleton and enabled
  ) then
    return 0;
  end if;

  for v_setting in
    select *
      from private.tend_backup_settings
     where time_block_settings is not null
     order by user_id
  loop
    v_last_error := null;
    v_local_date := (p_now at time zone v_setting.time_zone)::date;

    for v_day in
      select generated_day::date
        from pg_catalog.generate_series(
          v_local_date - 5,
          v_local_date - 1,
          interval '1 day'
        ) as generated(generated_day)
    loop
      v_boundary := private.tend_backup_local_boundary(
        v_day + 1,
        '00:00',
        v_setting.time_zone
      );
      if v_boundary <= p_now and v_boundary > v_setting.time_zone_updated_at then
        begin
          if private.tend_backup_capture_boundary(
            v_setting.user_id, 'daily', v_day, null, '00:00',
            v_setting.time_zone, v_boundary
          ) then
            v_captured := v_captured + 1;
          end if;
        exception when others then
          v_last_error := case sqlstate
            when '54000' then 'capacity-reached'
            when '22000' then 'source-integrity-failed'
            when '22023' then 'source-validation-failed'
            else 'backup-dispatch-failed'
          end;
          perform private.tend_backup_record_failure(
            v_setting.user_id, v_last_error, p_now
          );
        end;
      end if;
    end loop;

    for v_block in
      select value
        from pg_catalog.jsonb_array_elements(
          v_setting.time_block_settings -> 'blocks'
        )
    loop
      v_boundary := private.tend_backup_local_boundary(
        v_local_date,
        v_block ->> 'start',
        v_setting.time_zone
      );
      if v_boundary <= p_now
        and v_boundary > greatest(
          v_setting.time_zone_updated_at,
          v_setting.time_blocks_updated_at
        ) then
        begin
          if private.tend_backup_capture_boundary(
            v_setting.user_id,
            'block',
            v_local_date,
            v_block ->> 'id',
            v_block ->> 'start',
            v_setting.time_zone,
            v_boundary
          ) then
            v_captured := v_captured + 1;
          end if;
        exception when others then
          v_last_error := case sqlstate
            when '54000' then 'capacity-reached'
            when '22000' then 'source-integrity-failed'
            when '22023' then 'source-validation-failed'
            else 'backup-dispatch-failed'
          end;
          perform private.tend_backup_record_failure(
            v_setting.user_id, v_last_error, p_now
          );
        end;
      end if;
    end loop;

    delete from private.tend_backup_labels
     where user_id = v_setting.user_id
       and not protected
       and (
         (kind = 'daily' and local_date < v_local_date - 5)
         or (kind = 'block' and local_date < v_local_date)
       );

    v_backup_state := case when exists (
      select 1
        from private.tend_backup_labels
       where user_id = v_setting.user_id and status = 'unavailable'
         and boundary_at >= p_now - interval '1 day'
    ) or v_last_error is not null then 'unavailable' else 'ready' end;

    insert into private.tend_backup_status (
      user_id, state, last_attempt_at, last_success_at, last_boundary_at,
      last_error_code, updated_at
    )
    values (
      v_setting.user_id,
      v_backup_state,
      p_now,
      case when v_backup_state = 'ready' then p_now else null end,
      p_now,
      null,
      p_now
    )
    on conflict (user_id) do update
      set state = excluded.state,
          last_attempt_at = excluded.last_attempt_at,
          last_success_at = case
            when excluded.state = 'ready' then excluded.last_success_at
            else private.tend_backup_status.last_success_at
          end,
          last_boundary_at = excluded.last_boundary_at,
          last_error_code = case
            when v_last_error is not null then v_last_error
            when excluded.state = 'ready' then null
            else private.tend_backup_status.last_error_code
          end,
          updated_at = excluded.updated_at;
  end loop;

  delete from private.tend_backup_source_versions source
   where source.saved_at < p_now - interval '48 hours'
     and not exists (
       select 1
         from private.tend_backup_labels label
        where label.user_id = source.user_id
          and label.source_revision = source.revision
     );

  update private.tend_backup_payloads payload
     set orphaned_at = coalesce(payload.orphaned_at, p_now)
   where not exists (
       select 1 from private.tend_backup_source_versions source
        where source.user_id = payload.user_id
          and source.payload_hash = payload.payload_hash
     )
     and not exists (
       select 1 from private.tend_backup_labels label
        where label.user_id = payload.user_id
          and label.payload_hash = payload.payload_hash
     );

  delete from private.tend_backup_payloads payload
   where payload.orphaned_at < p_now - interval '24 hours'
     and not exists (
       select 1 from private.tend_backup_source_versions source
        where source.user_id = payload.user_id
          and source.payload_hash = payload.payload_hash
     )
     and not exists (
       select 1 from private.tend_backup_labels label
        where label.user_id = payload.user_id
          and label.payload_hash = payload.payload_hash
          and label.protected
     );

  update private.tend_backup_assets asset
     set orphaned_at = coalesce(asset.orphaned_at, p_now)
   where not exists (
       select 1 from private.tend_backup_payload_assets reference
        where reference.user_id = asset.user_id
          and reference.asset_hash = asset.sha256
     );

  delete from private.tend_backup_assets asset
   where asset.orphaned_at < p_now - interval '24 hours'
     and not exists (
       select 1 from private.tend_backup_payload_assets reference
        where reference.user_id = asset.user_id
          and reference.asset_hash = asset.sha256
     );

  return v_captured;
end;
$$;

create or replace function private.tend_backup_scheduled_run()
returns integer
language sql
security definer
set search_path = ''
as $$
  select private.tend_backup_dispatch(clock_timestamp());
$$;

create or replace function private.tend_backup_charge_response(
  p_response jsonb
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_month_start date := pg_catalog.date_trunc('month', clock_timestamp() at time zone 'UTC')::date;
  v_response_bytes bigint := pg_catalog.octet_length(p_response::text);
  v_maximum bigint;
  v_total bigint;
begin
  select maximum_response_bytes_per_month
    into strict v_maximum
    from private.tend_backup_capacity
   where singleton;

  insert into private.tend_backup_response_usage (month_start, response_bytes)
  values (v_month_start, 0)
  on conflict (month_start) do nothing;

  select response_bytes
    into strict v_total
    from private.tend_backup_response_usage
   where month_start = v_month_start
   for update;
  if v_total + v_response_bytes > v_maximum then
    raise exception 'Automatic backup response budget reached' using errcode = '54000';
  end if;
  update private.tend_backup_response_usage
     set response_bytes = v_total + v_response_bytes,
         updated_at = clock_timestamp()
   where month_start = v_month_start;
end;
$$;

create or replace function public.tend_initialize_account_backups(
  p_initial_time_zone text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_time_zone text;
  v_now timestamptz := clock_timestamp();
  v_state public.tend_user_state%rowtype;
  v_has_state boolean;
  v_error_code text;
  v_result jsonb;
begin
  if v_user_id is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  if not private.tend_backup_timezone_is_valid(p_initial_time_zone) then
    raise exception 'A valid IANA time zone is required' using errcode = '22023';
  end if;

  insert into private.tend_backup_settings (
    user_id, time_zone, time_zone_updated_at, time_zone_source
  )
  values (v_user_id, p_initial_time_zone, v_now, 'first-browser')
  on conflict (user_id) do nothing;

  select time_zone
    into strict v_time_zone
    from private.tend_backup_settings
   where user_id = v_user_id;

  select *
    into v_state
    from public.tend_user_state
   where user_id = v_user_id;
  v_has_state := found;
  if not exists (
    select 1 from private.tend_backup_capacity
     where singleton and enabled
  ) then
    insert into private.tend_backup_status (
      user_id, state, last_attempt_at, last_error_code, updated_at
    )
    values (v_user_id, 'waiting', v_now, 'backup-capture-disabled', v_now)
    on conflict (user_id) do update
      set state = 'waiting',
          last_attempt_at = excluded.last_attempt_at,
          last_error_code = excluded.last_error_code,
          updated_at = excluded.updated_at;
  elsif v_has_state then
    begin
      perform private.tend_backup_capture_source(
        v_user_id,
        v_state.revision,
        v_state.schema_version,
        v_state.updated_at,
        v_time_zone,
        v_state.state
      );
    exception when others then
      v_error_code := case sqlstate
        when '54000' then 'capacity-reached'
        when '22000' then 'source-integrity-failed'
        when '22023' then 'source-validation-failed'
        else 'backup-capture-failed'
      end;
      perform private.tend_backup_record_failure(v_user_id, v_error_code, v_now);
    end;
  else
    insert into private.tend_backup_status (
      user_id, state, last_attempt_at, last_error_code, updated_at
    )
    values (v_user_id, 'waiting', v_now, 'first-account-save-pending', v_now)
    on conflict (user_id) do update
      set state = 'waiting',
          last_attempt_at = excluded.last_attempt_at,
          last_error_code = excluded.last_error_code,
          updated_at = excluded.updated_at;
  end if;

  select pg_catalog.jsonb_build_object(
    'timeZone', settings.time_zone,
    'timeZoneUpdatedAt', settings.time_zone_updated_at,
    'timeZoneSource', settings.time_zone_source,
    'captureState', status.state,
    'lastErrorCode', status.last_error_code
  )
    into v_result
    from private.tend_backup_settings settings
    left join private.tend_backup_status status on status.user_id = settings.user_id
   where settings.user_id = v_user_id;
  perform private.tend_backup_charge_response(v_result);
  return v_result;
end;
$$;

create or replace function public.tend_set_backup_time_zone(p_time_zone text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_result jsonb;
begin
  if v_user_id is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  if not private.tend_backup_timezone_is_valid(p_time_zone) then
    raise exception 'A valid IANA time zone is required' using errcode = '22023';
  end if;

  update private.tend_backup_settings
     set time_zone = p_time_zone,
         time_zone_updated_at = clock_timestamp(),
         time_zone_source = 'user-selected'
   where user_id = v_user_id;
  if not found then
    raise exception 'Automatic backup settings are not initialized' using errcode = 'P0001';
  end if;

  select pg_catalog.jsonb_build_object(
    'timeZone', settings.time_zone,
    'timeZoneUpdatedAt', settings.time_zone_updated_at,
    'timeZoneSource', settings.time_zone_source,
    'captureState', status.state,
    'lastErrorCode', status.last_error_code
  )
    into v_result
    from private.tend_backup_settings settings
    left join private.tend_backup_status status on status.user_id = settings.user_id
   where settings.user_id = v_user_id;
  perform private.tend_backup_charge_response(v_result);
  return v_result;
end;
$$;

create or replace function public.tend_list_account_backups()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_result jsonb;
begin
  if v_user_id is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  select pg_catalog.jsonb_build_object(
    'settings',
    coalesce((
      select pg_catalog.jsonb_build_object(
        'timeZone', settings.time_zone,
        'timeZoneUpdatedAt', settings.time_zone_updated_at,
        'timeZoneSource', settings.time_zone_source
      )
        from private.tend_backup_settings settings
       where settings.user_id = v_user_id
    ), 'null'::jsonb),
    'labels',
    coalesce((
      select pg_catalog.jsonb_agg(
        pg_catalog.jsonb_build_object(
          'id', label.id,
          'kind', label.kind,
          'localDate', label.local_date,
          'blockId', label.block_id,
          'timeZone', label.time_zone,
          'boundaryAt', label.boundary_at,
          'sourceRevision', label.source_revision,
          'sourceSchemaVersion', payload.source_schema_version,
          'archiveFormatVersion', payload.archive_format_version,
          'status', label.status,
          'unavailableReason', label.unavailable_reason,
          'protected', label.protected
        )
        order by label.boundary_at desc, label.kind
      )
        from private.tend_backup_labels label
        left join private.tend_backup_payloads payload
          on payload.user_id = label.user_id
         and payload.payload_hash = label.payload_hash
       where label.user_id = v_user_id
    ), '[]'::jsonb),
    'status',
    coalesce((
      select pg_catalog.jsonb_build_object(
        'state', status.state,
        'lastAttemptAt', status.last_attempt_at,
        'lastSuccessAt', status.last_success_at,
        'lastBoundaryAt', status.last_boundary_at,
        'lastErrorCode', status.last_error_code
      )
        from private.tend_backup_status status
       where status.user_id = v_user_id
    ), pg_catalog.jsonb_build_object(
      'state', 'waiting',
      'lastAttemptAt', null,
      'lastSuccessAt', null,
      'lastBoundaryAt', null,
      'lastErrorCode', null
    ))
  )
    into v_result;
  perform private.tend_backup_charge_response(v_result);
  return v_result;
end;
$$;

create or replace function public.tend_preview_account_backup(p_label_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_label private.tend_backup_labels%rowtype;
  v_document jsonb;
  v_result jsonb;
begin
  if v_user_id is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  select *
    into v_label
    from private.tend_backup_labels
   where id = p_label_id and user_id = v_user_id;
  if not found then
    raise exception 'Backup label is unavailable' using errcode = 'P0002';
  end if;
  if v_label.status <> 'ready' or v_label.payload_hash is null then
    raise exception 'Backup label is unavailable' using errcode = 'P0002';
  end if;

  select private.tend_backup_expand_json(v_user_id, payload.document)
    into strict v_document
    from private.tend_backup_payloads payload
   where payload.user_id = v_user_id
     and payload.payload_hash = v_label.payload_hash;

  v_result := pg_catalog.jsonb_build_object(
    'id', v_label.id,
    'kind', v_label.kind,
    'localDate', v_label.local_date,
    'blockId', v_label.block_id,
    'timeZone', v_label.time_zone,
    'boundaryAt', v_label.boundary_at,
    'sourceRevision', v_label.source_revision,
    'sourceSchemaVersion', (
      select source.source_schema_version
        from private.tend_backup_source_versions source
       where source.user_id = v_label.user_id
         and source.revision = v_label.source_revision
    ),
    'archiveFormatVersion', (
      select payload.archive_format_version
        from private.tend_backup_payloads payload
       where payload.user_id = v_label.user_id
         and payload.payload_hash = v_label.payload_hash
    ),
    'sourceState', v_document
  );
  perform private.tend_backup_charge_response(v_result);
  return v_result;
end;
$$;

grant create on schema private, public to tend_backup_worker;
grant tend_backup_worker to current_user;

alter function private.tend_backup_sha256(bytea) owner to tend_backup_worker;
alter function private.tend_backup_timezone_is_valid(text) owner to tend_backup_worker;
alter function private.tend_backup_validate_time_blocks(jsonb) owner to tend_backup_worker;
alter function private.tend_backup_externalize_json(uuid, jsonb) owner to tend_backup_worker;
alter function private.tend_backup_asset_references(jsonb) owner to tend_backup_worker;
alter function private.tend_backup_expand_json(uuid, jsonb) owner to tend_backup_worker;
alter function private.tend_backup_relation_bytes() owner to tend_backup_worker;
alter function private.tend_backup_capture_source(uuid, bigint, integer, timestamptz, text, jsonb)
  owner to tend_backup_worker;
alter function private.tend_backup_record_failure(uuid, text, timestamptz)
  owner to tend_backup_worker;
alter function private.tend_backup_after_account_save() owner to tend_backup_worker;
alter function private.tend_backup_local_boundary(date, text, text) owner to tend_backup_worker;
alter function private.tend_backup_capture_boundary(uuid, text, date, text, text, text, timestamptz)
  owner to tend_backup_worker;
alter function private.tend_backup_dispatch(timestamptz) owner to tend_backup_worker;
alter function private.tend_backup_scheduled_run() owner to tend_backup_worker;
alter function private.tend_backup_charge_response(jsonb) owner to tend_backup_worker;
alter function public.tend_set_backup_time_zone(text) owner to tend_backup_worker;
alter function public.tend_list_account_backups() owner to tend_backup_worker;
alter function public.tend_preview_account_backup(uuid) owner to tend_backup_worker;
alter function public.tend_initialize_account_backups(text) owner to tend_backup_worker;
revoke create on schema private, public from tend_backup_worker;
revoke tend_backup_worker from current_user;

revoke all on function private.tend_backup_sha256(bytea) from public, anon, authenticated;
revoke all on function private.tend_backup_timezone_is_valid(text) from public, anon, authenticated;
revoke all on function private.tend_backup_validate_time_blocks(jsonb) from public, anon, authenticated;
revoke all on function private.tend_backup_externalize_json(uuid, jsonb) from public, anon, authenticated;
revoke all on function private.tend_backup_asset_references(jsonb) from public, anon, authenticated;
revoke all on function private.tend_backup_expand_json(uuid, jsonb) from public, anon, authenticated;
revoke all on function private.tend_backup_relation_bytes() from public, anon, authenticated;
revoke all on function private.tend_backup_capture_source(uuid, bigint, integer, timestamptz, text, jsonb)
  from public, anon, authenticated;
revoke all on function private.tend_backup_record_failure(uuid, text, timestamptz)
  from public, anon, authenticated;
revoke all on function private.tend_backup_after_account_save() from public, anon, authenticated;
revoke all on function private.tend_backup_local_boundary(date, text, text)
  from public, anon, authenticated;
revoke all on function private.tend_backup_capture_boundary(uuid, text, date, text, text, text, timestamptz)
  from public, anon, authenticated;
revoke all on function private.tend_backup_dispatch(timestamptz) from public, anon, authenticated;
revoke all on function private.tend_backup_scheduled_run() from public, anon, authenticated;
revoke all on function private.tend_backup_charge_response(jsonb) from public, anon, authenticated;
revoke all on function public.tend_initialize_account_backups(text) from public, anon;
revoke all on function public.tend_set_backup_time_zone(text) from public, anon;
revoke all on function public.tend_list_account_backups() from public, anon;
revoke all on function public.tend_preview_account_backup(uuid) from public, anon;
grant execute on function public.tend_initialize_account_backups(text) to authenticated;
grant execute on function public.tend_set_backup_time_zone(text) to authenticated;
grant execute on function public.tend_list_account_backups() to authenticated;
grant execute on function public.tend_preview_account_backup(uuid) to authenticated;
grant execute on function private.tend_backup_dispatch(timestamptz) to postgres;
grant execute on function private.tend_backup_scheduled_run() to postgres;

notify pgrst, 'reload schema';
commit;
