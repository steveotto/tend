begin;
-- Version 202612070002 avoids the v66 compatibility migration in PR #276.

do $$
declare
  v_executor name := current_user;
  v_is_superuser boolean;
  v_worker_admin boolean;
  v_self_grant_exists boolean;
  v_self_inherit_before boolean := false;
  v_self_set_before boolean := false;
  v_membership_changed boolean := false;
begin
  select rolsuper
    into strict v_is_superuser
    from pg_catalog.pg_roles
   where rolname = v_executor;

  if pg_catalog.to_regrole('tend_backup_worker') is null then
    raise exception 'The backup worker role is missing';
  end if;

  select coalesce(bool_or(membership.admin_option), false)
    into v_worker_admin
    from pg_catalog.pg_auth_members membership
   where membership.roleid = 'tend_backup_worker'::regrole
     and membership.member = v_executor::regrole;

  if not v_is_superuser and not v_worker_admin then
    raise exception 'The executor needs existing admin authority for the backup worker role';
  end if;

  if pg_catalog.current_setting('server_version_num')::integer >= 160000 then
    select membership.inherit_option, membership.set_option
      into v_self_inherit_before, v_self_set_before
      from pg_catalog.pg_auth_members membership
     where membership.roleid = 'tend_backup_worker'::regrole
       and membership.member = v_executor::regrole
       and membership.grantor = v_executor::regrole;
    v_self_grant_exists := found;
  else
    v_self_grant_exists := false;
  end if;
  if not v_self_grant_exists then
    v_self_inherit_before := false;
    v_self_set_before := false;
  end if;

  perform pg_catalog.set_config(
    'tend.backup_retention.executor', v_executor::text, true
  );
  perform pg_catalog.set_config(
    'tend.backup_retention.worker_self_grant_exists',
    v_self_grant_exists::text,
    true
  );
  perform pg_catalog.set_config(
    'tend.backup_retention.worker_self_inherit_before',
    v_self_inherit_before::text,
    true
  );
  perform pg_catalog.set_config(
    'tend.backup_retention.worker_self_set_before',
    v_self_set_before::text,
    true
  );
  perform pg_catalog.set_config(
    'tend.backup_retention.worker_membership_before',
    coalesce((
      select pg_catalog.jsonb_agg(
        pg_catalog.to_jsonb(membership) order by membership.grantor
      )
        from pg_catalog.pg_auth_members membership
       where membership.roleid = 'tend_backup_worker'::regrole
         and membership.member = v_executor::regrole
    ), '[]'::jsonb)::text,
    true
  );

  if not v_is_superuser
    and not (
      pg_catalog.pg_has_role(v_executor, 'tend_backup_worker', 'usage')
      and pg_catalog.pg_has_role(v_executor, 'tend_backup_worker', 'set')
    ) then
    if pg_catalog.current_setting('server_version_num')::integer >= 160000 then
      execute pg_catalog.format(
        'grant tend_backup_worker to %I with inherit true granted by %I',
        v_executor,
        v_executor
      );
      execute pg_catalog.format(
        'grant tend_backup_worker to %I with set true granted by %I',
        v_executor,
        v_executor
      );
    else
      execute pg_catalog.format(
        'grant tend_backup_worker to %I granted by %I',
        v_executor,
        v_executor
      );
    end if;
    v_membership_changed := true;
  end if;

  perform pg_catalog.set_config(
    'tend.backup_retention.worker_membership_changed',
    v_membership_changed::text,
    true
  );

  if not v_is_superuser and (
    not (
      pg_catalog.has_schema_privilege(v_executor, 'private', 'usage')
      or pg_catalog.has_schema_privilege('tend_backup_worker', 'private', 'usage')
    )
    or not (
      pg_catalog.has_schema_privilege(v_executor, 'private', 'create')
      or pg_catalog.has_schema_privilege('tend_backup_worker', 'private', 'create')
    )
    or not (
      pg_catalog.has_schema_privilege(v_executor, 'public', 'usage')
      or pg_catalog.has_schema_privilege('tend_backup_worker', 'public', 'usage')
    )
    or not (
      pg_catalog.has_schema_privilege(v_executor, 'public', 'create')
      or pg_catalog.has_schema_privilege('tend_backup_worker', 'public', 'create')
    )
    or not (
      pg_catalog.has_schema_privilege(v_executor, 'auth', 'usage')
      or pg_catalog.has_schema_privilege('tend_backup_worker', 'auth', 'usage')
    )
    or not (
      pg_catalog.has_table_privilege(v_executor, 'auth.users', 'references')
      or pg_catalog.has_table_privilege('tend_backup_worker', 'auth.users', 'references')
    )
    or not (
      pg_catalog.has_table_privilege(
        v_executor, 'private.tend_backup_capacity', 'update'
      )
      or pg_catalog.has_table_privilege(
        'tend_backup_worker', 'private.tend_backup_capacity', 'update'
      )
    )
    or pg_catalog.has_schema_privilege(
      'tend_backup_worker', 'private', 'create'
    )
    or pg_catalog.has_schema_privilege(
      'tend_backup_worker', 'public', 'create'
    )
  ) then
    raise exception 'The executor or backup worker lacks required authority, or worker CREATE is already enabled';
  end if;

  if not v_is_superuser and not exists (
    select 1
      from pg_catalog.pg_class relation
     where relation.oid = 'private.tend_backup_source_versions'::regclass
       and relation.relowner in (v_executor::regrole, 'tend_backup_worker'::regrole)
  ) then
    raise exception 'The executor or backup worker must own the source-version table';
  end if;
end;
$$;

grant create on schema private, public to tend_backup_worker;

do $$
declare
  v_total_bytes bigint;
  v_account_bytes bigint;
begin
  select maximum_total_bytes, maximum_account_bytes
    into strict v_total_bytes, v_account_bytes
    from private.tend_backup_capacity
   where singleton
   for update;

  if v_total_bytes <> 134217728 then
    raise exception 'Expected the existing 128 MiB aggregate backup cap';
  end if;

  if v_account_bytes = 8388608 then
    update private.tend_backup_capacity
       set maximum_account_bytes = 33554432,
           updated_at = clock_timestamp()
     where singleton;
  elsif v_account_bytes <> 33554432 then
    raise exception 'Expected the existing 8 MiB or proposed 32 MiB account cap';
  end if;
end;
$$;

create table private.tend_backup_capture_gaps (
  user_id uuid not null references auth.users(id),
  revision bigint not null check (revision > 0),
  failed_at timestamptz not null,
  error_code text not null,
  resolved_revision bigint,
  resolved_at timestamptz,
  created_at timestamptz not null default clock_timestamp(),
  primary key (user_id, revision),
  check ((resolved_revision is null) = (resolved_at is null))
);

create index tend_backup_capture_gaps_boundary_idx
  on private.tend_backup_capture_gaps (user_id, failed_at, revision);
create unique index tend_backup_capture_gaps_unresolved_unique
  on private.tend_backup_capture_gaps (user_id)
  where resolved_at is null;

insert into private.tend_backup_capture_gaps (
  user_id, revision, failed_at, error_code
)
select state.user_id, state.revision, clock_timestamp(),
       'pre-proposal-source-unverified'
  from public.tend_user_state state
 where not exists (
   select 1
     from private.tend_backup_source_versions source
    where source.user_id = state.user_id
      and source.revision = state.revision
 )
on conflict do nothing;

create table private.tend_backup_compacted_source_versions (
  user_id uuid not null references auth.users(id),
  revision bigint not null check (revision > 0),
  source_schema_version integer not null check (source_schema_version > 0),
  saved_at timestamptz not null,
  time_zone text not null,
  payload_hash text not null,
  compacted_at timestamptz not null,
  primary key (user_id, revision)
);

create index tend_backup_compacted_source_versions_expiry_idx
  on private.tend_backup_compacted_source_versions (compacted_at);

grant select, insert, update, delete
  on private.tend_backup_capture_gaps to tend_backup_worker;
grant select, insert, update, delete
  on private.tend_backup_compacted_source_versions to tend_backup_worker;

create or replace function private.tend_backup_resolve_capture_gaps()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update private.tend_backup_capture_gaps
     set resolved_revision = new.revision,
         resolved_at = new.saved_at
   where user_id = new.user_id
     and resolved_at is null
     and revision <= new.revision;
  return new;
end;
$$;

alter function private.tend_backup_resolve_capture_gaps()
  owner to tend_backup_worker;
revoke all on function private.tend_backup_resolve_capture_gaps()
  from public, anon, authenticated;

create trigger tend_backup_resolve_capture_gaps_after_source_insert
  after insert on private.tend_backup_source_versions
  for each row execute function private.tend_backup_resolve_capture_gaps();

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
      ('tend_backup_response_usage'),
      ('tend_backup_capture_gaps'),
      ('tend_backup_compacted_source_versions')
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
  v_write_safety_margin constant bigint := 1048576;
begin
  if p_user_id is null or p_revision is null or p_revision < 1
    or p_source_schema_version is distinct from 1
    or p_state is null or pg_catalog.jsonb_typeof(p_state) <> 'object'
    or p_saved_at is null
    or private.tend_backup_request_user_id() is null
    or private.tend_backup_request_user_id() is distinct from p_user_id then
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

  v_current_database_bytes := pg_catalog.pg_database_size(pg_catalog.current_database());
  if v_current_database_bytes > v_max_database_bytes
    or private.tend_backup_relation_bytes()
     + pg_catalog.octet_length(p_state::text)
     + v_write_safety_margin > v_max_total_bytes then
    raise exception 'Backup database capacity reached' using errcode = '54000';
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

create or replace function private.tend_backup_compact_source_versions(
  p_user_id uuid,
  p_compacted_at timestamptz default clock_timestamp()
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_deleted integer;
begin
  insert into private.tend_backup_compacted_source_versions (
    user_id, revision, source_schema_version, saved_at, time_zone,
    payload_hash, compacted_at
  )
  select source.user_id, source.revision, source.source_schema_version,
         source.saved_at, source.time_zone, source.payload_hash, p_compacted_at
    from private.tend_backup_source_versions source
   where source.user_id = p_user_id
     and source.revision <> coalesce((
       select latest.revision
         from private.tend_backup_source_versions latest
        where latest.user_id = p_user_id
        order by latest.saved_at desc, latest.revision desc
        limit 1
     ), 0)
     and not exists (
       select 1
         from private.tend_backup_labels label
        where label.user_id = source.user_id
          and label.source_revision = source.revision
     )
  on conflict (user_id, revision) do update
    set source_schema_version = excluded.source_schema_version,
        saved_at = excluded.saved_at,
        time_zone = excluded.time_zone,
        payload_hash = excluded.payload_hash,
        compacted_at = excluded.compacted_at;

  delete from private.tend_backup_source_versions source
   where source.user_id = p_user_id
     and source.revision <> coalesce((
       select latest.revision
         from private.tend_backup_source_versions latest
        where latest.user_id = p_user_id
        order by latest.saved_at desc, latest.revision desc
        limit 1
     ), 0)
     and not exists (
       select 1
         from private.tend_backup_labels label
        where label.user_id = source.user_id
          and label.source_revision = source.revision
     );

  get diagnostics v_deleted = row_count;
  return v_deleted;
end;
$$;

create or replace function private.tend_backup_restore_compacted_source_versions(
  p_now timestamptz default clock_timestamp()
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_restored integer;
begin
  if exists (
    select 1
      from private.tend_backup_compacted_source_versions compacted
      left join private.tend_backup_payloads payload
        on payload.user_id = compacted.user_id
       and payload.payload_hash = compacted.payload_hash
     where compacted.compacted_at < p_now - interval '24 hours'
        or payload.payload_hash is null
  ) then
    raise exception 'Compacted source metadata is outside the 24-hour rollback window'
      using errcode = '55000';
  end if;

  insert into private.tend_backup_source_versions (
    user_id, revision, source_schema_version, saved_at, time_zone, payload_hash
  )
  select user_id, revision, source_schema_version, saved_at, time_zone, payload_hash
    from private.tend_backup_compacted_source_versions
  on conflict (user_id, revision) do nothing;
  get diagnostics v_restored = row_count;

  update private.tend_backup_payloads payload
     set orphaned_at = null
   where exists (
     select 1
       from private.tend_backup_compacted_source_versions compacted
      where compacted.user_id = payload.user_id
        and compacted.payload_hash = payload.payload_hash
   );
  update private.tend_backup_assets asset
     set orphaned_at = null
    from private.tend_backup_payload_assets reference
    join private.tend_backup_compacted_source_versions compacted
      on compacted.user_id = reference.user_id
     and compacted.payload_hash = reference.payload_hash
   where asset.user_id = reference.user_id
     and asset.sha256 = reference.asset_hash;

  delete from private.tend_backup_compacted_source_versions;
  return v_restored;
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
declare
  v_revision bigint;
begin
  perform 1
    from private.tend_backup_capacity
   where singleton
   for update;

  if private.tend_backup_request_user_id() is not null
    and private.tend_backup_request_user_id() = p_user_id then
    select revision
      into v_revision
      from public.tend_user_state
     where user_id = p_user_id;

    if v_revision is not null and not exists (
      select 1
        from private.tend_backup_source_versions
       where user_id = p_user_id
         and revision = v_revision
    ) then
      insert into private.tend_backup_capture_gaps (
        user_id, revision, failed_at, error_code
      )
      values (
        p_user_id,
        v_revision,
        p_attempted_at,
        coalesce(nullif(p_code, ''), 'backup-capture-failed')
      )
      on conflict (user_id) where resolved_at is null do nothing;
    end if;
  end if;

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
  exception when others then
    null;
  end;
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
  v_enabled boolean;
begin
  begin
    select enabled
      into v_enabled
      from private.tend_backup_capacity
     where singleton
     for update;
    if not coalesce(v_enabled, false) then
      return new;
    end if;

    if private.tend_backup_request_user_id() is null
      or private.tend_backup_request_user_id() is distinct from new.user_id then
      insert into private.tend_backup_capture_gaps (
        user_id, revision, failed_at, error_code
      )
      values (
        new.user_id, new.revision, new.updated_at, 'source-identity-unverified'
      )
      on conflict do nothing;
      perform private.tend_backup_record_failure(
        new.user_id, 'source-identity-unverified', new.updated_at
      );
      return new;
    end if;

    select time_zone
      into v_time_zone
      from private.tend_backup_settings
     where user_id = new.user_id;
    if v_time_zone is null then
      perform private.tend_backup_record_failure(
        new.user_id, 'time-zone-not-initialized', new.updated_at
      );
      return new;
    end if;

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
      when '42501' then 'backup-permission-failed'
      when '22000' then 'source-integrity-failed'
      when '22023' then 'source-validation-failed'
      else 'backup-capture-failed'
    end;
    begin
      perform private.tend_backup_record_failure(
        new.user_id, v_error_code, new.updated_at
      );
    exception when others then
      null;
    end;
  end;
  return new;
end;
$$;

create or replace function public.tend_list_account_backups()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := private.tend_backup_request_user_id();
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
        'lastErrorCode', status.last_error_code,
        'latestAccountRevision', (
          select account_state.revision
            from public.tend_user_state account_state
           where account_state.user_id = v_user_id
        ),
        'latestSourceRevision', (
          select max(source.revision)
            from private.tend_backup_source_versions source
           where source.user_id = v_user_id
        ),
        'latestCaptureGapErrorCode', (
          select gap.error_code
            from private.tend_backup_capture_gaps gap
           where gap.user_id = v_user_id
             and gap.resolved_at is null
           order by gap.failed_at desc, gap.revision desc
           limit 1
        ),
        'hasUnresolvedCaptureGap', exists (
          select 1
            from private.tend_backup_capture_gaps gap
           where gap.user_id = v_user_id
             and gap.resolved_at is null
        )
      )
        from private.tend_backup_status status
       where status.user_id = v_user_id
    ), pg_catalog.jsonb_build_object(
      'state', 'waiting',
      'lastAttemptAt', null,
      'lastSuccessAt', null,
      'lastBoundaryAt', null,
      'lastErrorCode', null,
      'latestAccountRevision', (
        select account_state.revision
          from public.tend_user_state account_state
         where account_state.user_id = v_user_id
      ),
      'latestSourceRevision', (
        select max(source.revision)
          from private.tend_backup_source_versions source
         where source.user_id = v_user_id
      ),
      'latestCaptureGapErrorCode', (
        select gap.error_code
          from private.tend_backup_capture_gaps gap
         where gap.user_id = v_user_id
           and gap.resolved_at is null
         order by gap.failed_at desc, gap.revision desc
         limit 1
      ),
      'hasUnresolvedCaptureGap', exists (
        select 1
          from private.tend_backup_capture_gaps gap
         where gap.user_id = v_user_id
           and gap.resolved_at is null
      )
    ))
  )
    into v_result;
  perform private.tend_backup_charge_response(v_result);
  return v_result;
end;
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

  if exists (
    select 1
      from private.tend_backup_capture_gaps gap
     where gap.user_id = p_user_id
       and gap.revision > v_source.revision
       and gap.failed_at <= p_boundary_at
       and (gap.resolved_at is null or gap.resolved_at > p_boundary_at)
  ) then
    insert into private.tend_backup_labels (
      user_id, kind, local_date, block_id, time_zone, boundary_at,
      status, unavailable_reason
    )
    values (
      p_user_id, p_kind, p_local_date, p_block_id, p_time_zone, p_boundary_at,
      'unavailable', 'source-capture-gap'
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

  if not found then
    return false;
  end if;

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
  v_enabled boolean;
  v_existing_error text;
begin
  select enabled
    into v_enabled
    from private.tend_backup_capacity
   where singleton
   for update;
  if not coalesce(v_enabled, false) then
    return 0;
  end if;

  for v_setting in
    select *
      from private.tend_backup_settings
     where time_block_settings is not null
     order by user_id
     for update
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

    if v_last_error is null then
      perform private.tend_backup_compact_source_versions(v_setting.user_id, p_now);
      delete from private.tend_backup_capture_gaps
       where user_id = v_setting.user_id
         and resolved_at is not null
         and resolved_at <= p_now;
    end if;

    select last_error_code
      into v_existing_error
      from private.tend_backup_status
     where user_id = v_setting.user_id;

    v_backup_state := case when exists (
      select 1
        from private.tend_backup_labels
       where user_id = v_setting.user_id and status = 'unavailable'
         and boundary_at >= p_now - interval '1 day'
    ) or v_last_error is not null or v_existing_error is not null
      then 'unavailable' else 'ready' end;

    insert into private.tend_backup_status (
      user_id, state, last_attempt_at, last_boundary_at,
      last_error_code, updated_at
    )
    values (
      v_setting.user_id,
      v_backup_state,
      p_now,
      p_now,
      v_last_error,
      p_now
    )
    on conflict (user_id) do update
      set state = excluded.state,
          last_attempt_at = excluded.last_attempt_at,
          last_boundary_at = excluded.last_boundary_at,
          last_error_code = case
            when v_last_error is not null then v_last_error
            else private.tend_backup_status.last_error_code
          end,
          updated_at = excluded.updated_at;
  end loop;

  delete from private.tend_backup_compacted_source_versions
   where compacted_at < p_now - interval '24 hours';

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

create or replace function public.tend_initialize_account_backups(
  p_initial_time_zone text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := private.tend_backup_request_user_id();
  v_time_zone text;
  v_now timestamptz := clock_timestamp();
  v_state public.tend_user_state%rowtype;
  v_has_state boolean;
  v_error_code text;
  v_result jsonb;
  v_enabled boolean;
begin
  if v_user_id is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  if not private.tend_backup_timezone_is_valid(p_initial_time_zone) then
    raise exception 'A valid IANA time zone is required' using errcode = '22023';
  end if;

  select enabled
    into v_enabled
    from private.tend_backup_capacity
   where singleton
   for update;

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
  if not coalesce(v_enabled, false) then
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

comment on column private.tend_backup_status.last_success_at is
  'Time of the latest successful source snapshot capture; scheduler no-ops do not advance it.';

revoke all on function private.tend_backup_compact_source_versions(uuid, timestamptz)
  from public, anon, authenticated;
revoke all on function private.tend_backup_restore_compacted_source_versions(timestamptz)
  from public, anon, authenticated;
revoke all on function private.tend_backup_relation_bytes()
  from public, anon, authenticated;
revoke all on function private.tend_backup_capture_source(uuid, bigint, integer, timestamptz, text, jsonb)
  from public, anon, authenticated;
revoke all on function private.tend_backup_record_failure(uuid, text, timestamptz)
  from public, anon, authenticated;
revoke all on function private.tend_backup_after_account_save()
  from public, anon, authenticated;
revoke all on function private.tend_backup_capture_boundary(uuid, text, date, text, text, text, timestamptz)
  from public, anon, authenticated;
revoke all on function private.tend_backup_dispatch(timestamptz)
  from public, anon, authenticated;
grant execute on function private.tend_backup_dispatch(timestamptz) to postgres;
revoke all on function public.tend_initialize_account_backups(text)
  from public, anon;
grant execute on function public.tend_initialize_account_backups(text)
  to authenticated;

alter function private.tend_backup_compact_source_versions(uuid, timestamptz)
  owner to tend_backup_worker;
alter function private.tend_backup_restore_compacted_source_versions(timestamptz)
  owner to tend_backup_worker;
alter function private.tend_backup_relation_bytes()
  owner to tend_backup_worker;
alter function private.tend_backup_capture_source(uuid, bigint, integer, timestamptz, text, jsonb)
  owner to tend_backup_worker;
alter function private.tend_backup_record_failure(uuid, text, timestamptz)
  owner to tend_backup_worker;
alter function private.tend_backup_after_account_save()
  owner to tend_backup_worker;
alter function private.tend_backup_capture_boundary(uuid, text, date, text, text, text, timestamptz)
  owner to tend_backup_worker;
alter function private.tend_backup_dispatch(timestamptz)
  owner to tend_backup_worker;
alter function public.tend_initialize_account_backups(text)
  owner to tend_backup_worker;

revoke create on schema private, public from tend_backup_worker;

do $$
declare
  v_executor name := current_setting('tend.backup_retention.executor')::name;
  v_membership_changed boolean :=
    current_setting('tend.backup_retention.worker_membership_changed')::boolean;
  v_self_grant_exists boolean :=
    current_setting('tend.backup_retention.worker_self_grant_exists')::boolean;
  v_self_inherit_before boolean :=
    current_setting('tend.backup_retention.worker_self_inherit_before')::boolean;
  v_self_set_before boolean :=
    current_setting('tend.backup_retention.worker_self_set_before')::boolean;
  v_membership_before jsonb :=
    current_setting('tend.backup_retention.worker_membership_before')::jsonb;
  v_membership_after jsonb;
begin
  if v_membership_changed then
    if v_self_grant_exists then
      if pg_catalog.current_setting('server_version_num')::integer >= 160000 then
        execute pg_catalog.format(
          'grant tend_backup_worker to %I with inherit %s granted by %I',
          v_executor,
          case when v_self_inherit_before then 'true' else 'false' end,
          v_executor
        );
        execute pg_catalog.format(
          'grant tend_backup_worker to %I with set %s granted by %I',
          v_executor,
          case when v_self_set_before then 'true' else 'false' end,
          v_executor
        );
      end if;
    else
      execute pg_catalog.format(
        'revoke tend_backup_worker from %I granted by %I',
        v_executor,
        v_executor
      );
    end if;
  end if;

  select coalesce(pg_catalog.jsonb_agg(
    pg_catalog.to_jsonb(membership) order by membership.grantor
  ), '[]'::jsonb)
    into v_membership_after
    from pg_catalog.pg_auth_members membership
   where membership.roleid = 'tend_backup_worker'::regrole
     and membership.member = v_executor::regrole;

  if pg_catalog.current_setting('server_version_num')::integer >= 160000
    and v_membership_after is distinct from v_membership_before then
    raise exception 'Temporary backup-worker membership options were not restored';
  end if;
end;
$$;

commit;
