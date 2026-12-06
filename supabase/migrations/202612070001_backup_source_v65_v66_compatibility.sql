begin;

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
    or (v_envelope -> 'schemaVersion' is distinct from '65'::jsonb
      and v_envelope -> 'schemaVersion' is distinct from '66'::jsonb)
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

alter function private.tend_backup_capture_source(uuid, bigint, integer, timestamptz, text, jsonb)
  owner to tend_backup_worker;
revoke all on function private.tend_backup_capture_source(uuid, bigint, integer, timestamptz, text, jsonb)
  from public, anon, authenticated;

notify pgrst, 'reload schema';
commit;
