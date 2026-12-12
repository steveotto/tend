begin;

do $restore_upgrade_executor_membership$
declare
  v_executor oid := current_user::regrole;
  v_worker oid := 'tend_backup_worker'::regrole;
  v_executor_is_superuser boolean;
begin
  select role.rolsuper
    into v_executor_is_superuser
    from pg_catalog.pg_roles role
   where role.oid = v_executor;

  if exists (
    select 1
      from pg_catalog.pg_roles worker
     where worker.oid = v_worker
       and (
         worker.rolcanlogin
         or worker.rolinherit
         or worker.rolsuper
         or worker.rolbypassrls
       )
  ) then
    raise exception 'Backup worker role restrictions do not match the reviewed baseline';
  end if;

  if v_executor_is_superuser then
    return;
  end if;

  if current_setting('server_version_num')::integer < 160000 then
    raise exception 'Backup upgrade restore requires PostgreSQL 16 role membership options';
  end if;

  if (
    select count(*)
      from pg_catalog.pg_auth_members membership
     where membership.member = v_executor
       and membership.roleid = v_worker
  ) <> 1
    or not exists (
      select 1
        from pg_catalog.pg_auth_members membership
        join pg_catalog.pg_roles grantor on grantor.oid = membership.grantor
       where membership.member = v_executor
         and membership.roleid = v_worker
         and grantor.rolname = 'supabase_admin'
         and membership.admin_option
         and not membership.inherit_option
         and not membership.set_option
    ) then
    raise exception 'Backup upgrade restore requires the reviewed supabase_admin worker membership';
  end if;

  if pg_catalog.has_schema_privilege(v_worker, 'private', 'create')
    or pg_catalog.has_schema_privilege(v_worker, 'public', 'create') then
    raise exception 'Backup worker already has schema CREATE privileges';
  end if;

  execute pg_catalog.format(
    'grant %I to %I with admin false, inherit true, set true',
    'tend_backup_worker',
    current_user
  );

  if not pg_catalog.pg_has_role(current_user, 'tend_backup_worker', 'usage')
    or not pg_catalog.pg_has_role(current_user, 'tend_backup_worker', 'set') then
    raise exception 'Temporary backup worker membership was not established';
  end if;
end;
$restore_upgrade_executor_membership$;

do $restore_upgrade_preflight$
declare
  v_capacity private.tend_backup_capacity%rowtype;
begin
  if to_regclass('public.tend_user_state') is null
    or to_regclass('private.tend_backup_labels') is null
    or to_regprocedure('private.tend_validate_user_state_compatibility(jsonb,jsonb)') is null
    or to_regprocedure('public.tend_restore_account_backup(uuid,bigint,bigint,text,uuid)') is null
    or has_function_privilege(
      'tend_backup_worker',
      'private.tend_validate_user_state_compatibility(jsonb,jsonb)',
      'execute'
    ) then
    raise exception 'The account, backup, compatibility guard, and ordinary restore functions must exist';
  end if;

  select *
    into strict v_capacity
    from private.tend_backup_capacity
   where singleton
   for update;
  if v_capacity.maximum_total_bytes <> 134217728
    or v_capacity.maximum_account_bytes <> 33554432
    or v_capacity.maximum_database_bytes <> 405692000
    or v_capacity.maximum_response_bytes_per_month <> 268435456 then
    raise exception 'Upgrade restore requires the reviewed fixed backup capacity limits';
  end if;
end;
$restore_upgrade_preflight$;

grant execute on function private.tend_validate_user_state_compatibility(jsonb, jsonb)
  to tend_backup_worker;

alter table private.tend_backup_labels
  add column restore_upgraded_state_hash text,
  add constraint tend_backup_labels_restore_upgraded_state_hash_check check (
    restore_upgraded_state_hash is null
    or (
      kind = 'pre-restore'
      and restore_request_id is not null
      and restore_upgraded_state_hash ~ '^[0-9a-f]{64}$'
    )
  );

create function public.tend_restore_account_backup_upgrade(
  p_label_id uuid,
  p_expected_revision bigint,
  p_expected_source_revision bigint,
  p_expected_payload_hash text,
  p_request_id uuid,
  p_upgraded_state jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := private.tend_backup_request_user_id();
  v_current public.tend_user_state%rowtype;
  v_label private.tend_backup_labels%rowtype;
  v_source private.tend_backup_source_versions%rowtype;
  v_payload private.tend_backup_payloads%rowtype;
  v_existing private.tend_backup_labels%rowtype;
  v_rotated_label_id uuid;
  v_envelope_schema_version integer;
  v_document_bytes bigint;
  v_asset_hashes text[];
  v_restored_state jsonb;
  v_upgraded_envelope jsonb;
  v_upgraded_hash text;
  v_time_zone text;
  v_safety_payload_hash text;
  v_now timestamptz;
  v_restored_revision bigint;
  v_safety_label_id uuid;
  v_protected_count bigint;
  v_result jsonb;
begin
  if v_user_id is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  if p_label_id is null or p_request_id is null
    or p_expected_revision is null or p_expected_revision < 1
    or p_expected_source_revision is null or p_expected_source_revision < 1
    or p_expected_payload_hash is null
    or p_expected_payload_hash !~ '^[0-9a-f]{64}$'
    or p_upgraded_state is null
    or pg_catalog.jsonb_typeof(p_upgraded_state) is distinct from 'object' then
    raise exception 'Invalid backup upgrade restore request' using errcode = '22023';
  end if;

  v_upgraded_envelope := p_upgraded_state -> 'tend2AuthenticatedEnvelope';
  if pg_catalog.jsonb_typeof(v_upgraded_envelope) is distinct from 'object'
    or v_upgraded_envelope ->> 'format' is distinct from 'tend.synthetic-preview'
    or pg_catalog.jsonb_typeof(v_upgraded_envelope -> 'schemaVersion') is distinct from 'number'
    or v_upgraded_envelope ->> 'schemaVersion' is distinct from '68'
    or pg_catalog.jsonb_typeof(v_upgraded_envelope -> 'data') is distinct from 'object'
    or (
      select pg_catalog.count(*)
        from pg_catalog.jsonb_object_keys(v_upgraded_envelope)
    ) <> 3 then
    raise exception using
      errcode = '22023',
      message = 'TEND_COMPATIBILITY: the upgraded backup envelope is invalid. No account data was changed.';
  end if;
  v_upgraded_hash := private.tend_backup_sha256(
    pg_catalog.convert_to(p_upgraded_state::text, 'UTF8')
  );
  v_asset_hashes := private.tend_backup_asset_references(p_upgraded_state);
  if cardinality(v_asset_hashes) <> 0 then
    raise exception using
      errcode = '22000',
      message = 'TEND_COMPATIBILITY: the upgraded backup is incomplete. No account data was changed.';
  end if;

  select *
    into v_current
    from public.tend_user_state state
   where state.user_id = v_user_id
   for update;
  if not found then
    raise exception 'Current account state is unavailable' using errcode = 'P0002';
  end if;

  select *
    into v_existing
    from private.tend_backup_labels label
   where label.user_id = v_user_id
     and label.restore_request_id = p_request_id
   for share;
  if found then
    if v_existing.restore_source_label_id is distinct from p_label_id
      or v_existing.restore_source_revision is distinct from p_expected_source_revision
      or v_existing.restore_source_payload_hash is distinct from p_expected_payload_hash
      or v_existing.restore_expected_revision is distinct from p_expected_revision
      or v_existing.restore_upgraded_state_hash is distinct from v_upgraded_hash
      or v_existing.restored_revision is null then
      raise exception 'Restore request identifier was already used' using errcode = '22023';
    end if;
    return pg_catalog.jsonb_build_object(
      'requestId', p_request_id,
      'sourceRevision', v_existing.restore_source_revision,
      'sourcePayloadHash', v_existing.restore_source_payload_hash,
      'restoredRevision', v_existing.restored_revision,
      'safetyLabelId', v_existing.id,
      'upgradeApplied', true
    );
  end if;

  select *
    into v_label
    from private.tend_backup_labels label
   where label.id = p_label_id
     and label.user_id = v_user_id
   for share;
  if not found or v_label.status <> 'ready' or v_label.payload_hash is null then
    raise exception 'Backup label is unavailable' using errcode = 'P0002';
  end if;
  if v_label.source_revision is distinct from p_expected_source_revision then
    raise exception 'Selected backup checkpoint changed after review' using errcode = 'P0002';
  end if;
  if v_label.payload_hash is distinct from p_expected_payload_hash then
    raise exception 'Selected backup snapshot changed after review' using errcode = 'P0002';
  end if;

  select *
    into strict v_source
    from private.tend_backup_source_versions source
   where source.user_id = v_user_id
     and source.revision = v_label.source_revision
     and source.payload_hash = v_label.payload_hash
   for share;
  select *
    into strict v_payload
    from private.tend_backup_payloads payload
   where payload.user_id = v_user_id
     and payload.payload_hash = v_label.payload_hash
   for share;

  if v_current.revision <> p_expected_revision then
    raise exception 'Stale account revision' using errcode = '40001';
  end if;
  if v_current.revision >= 9223372036854775807 then
    raise exception 'Account revision limit reached' using errcode = '54000';
  end if;
  if v_current.schema_version <> 1 or v_source.source_schema_version <> 1 then
    raise exception 'Unsupported account document schema' using errcode = '0A000';
  end if;
  if v_payload.archive_format_version <> 1
    or v_payload.source_schema_version not in (65, 66, 67) then
    raise exception using
      errcode = '0A000',
      message = 'TEND_COMPATIBILITY: only supported older account backups can use the explicit upgrade restore. No account data was changed.';
  end if;

  begin
    v_envelope_schema_version := (
      v_payload.document #>> '{tend2AuthenticatedEnvelope,schemaVersion}'
    )::integer;
  exception when invalid_text_representation or numeric_value_out_of_range then
    raise exception 'Backup payload integrity check failed' using errcode = '22000';
  end;

  v_document_bytes := pg_catalog.octet_length(
    pg_catalog.convert_to(v_payload.document::text, 'UTF8')
  );
  if pg_catalog.jsonb_typeof(v_payload.document) is distinct from 'object'
    or v_payload.source_schema_version is distinct from v_envelope_schema_version
    or v_envelope_schema_version not in (65, 66, 67)
    or v_payload.document_bytes is distinct from v_document_bytes
    or private.tend_backup_sha256(
      pg_catalog.convert_to(v_payload.document::text, 'UTF8')
    ) is distinct from v_payload.payload_hash
    or pg_catalog.jsonb_typeof(
      v_payload.document #> '{tend2AuthenticatedEnvelope,data}'
    ) is distinct from 'object'
    or (
      select pg_catalog.count(*)
        from pg_catalog.jsonb_object_keys(
          v_payload.document -> 'tend2AuthenticatedEnvelope'
        )
    ) <> 3 then
    raise exception 'Backup payload integrity check failed' using errcode = '22000';
  end if;

  v_asset_hashes := private.tend_backup_asset_references(v_payload.document);
  if exists (
    select 1
      from pg_catalog.unnest(v_asset_hashes) as referenced(asset_hash)
      left join private.tend_backup_assets asset
        on asset.user_id = v_user_id
       and asset.sha256 = referenced.asset_hash
     where asset.sha256 is null
        or asset.byte_length <> pg_catalog.octet_length(asset.image_bytes)
        or private.tend_backup_sha256(asset.image_bytes) <> asset.sha256
  ) then
    raise exception 'Backup photo integrity check failed' using errcode = '22000';
  end if;

  v_restored_state := private.tend_backup_expand_json(v_user_id, v_payload.document);
  if pg_catalog.jsonb_typeof(v_restored_state) is distinct from 'object'
    or pg_catalog.jsonb_typeof(
      v_restored_state #> '{tend2AuthenticatedEnvelope,data}'
    ) is distinct from 'object'
    or cardinality(private.tend_backup_asset_references(v_restored_state)) <> 0 then
    raise exception 'Backup document reconstruction failed' using errcode = '22000';
  end if;

  if (p_upgraded_state - 'tend2AuthenticatedEnvelope')
      is distinct from (v_restored_state - 'tend2AuthenticatedEnvelope') then
    raise exception using
      errcode = '22023',
      message = 'TEND_COMPATIBILITY: the upgrade changed fields outside the validated Preview envelope. No account data was changed.';
  end if;
  perform private.tend_validate_user_state_compatibility(
    p_upgraded_state,
    v_current.state
  );

  select settings.time_zone
    into v_time_zone
    from private.tend_backup_settings settings
   where settings.user_id = v_user_id;
  if v_time_zone is null then
    v_time_zone := 'UTC';
  end if;
  v_now := clock_timestamp();
  v_restored_revision := v_current.revision + 1;

  insert into private.tend_backup_restore_context (
    backend_pid, transaction_id, user_id
  )
  values (
    pg_catalog.pg_backend_pid(), pg_catalog.txid_current(), v_user_id
  );

  perform private.tend_backup_capture_source(
    v_user_id,
    v_current.revision,
    v_current.schema_version,
    v_current.updated_at,
    v_time_zone,
    v_current.state
  );

  select source.payload_hash
    into strict v_safety_payload_hash
    from private.tend_backup_source_versions source
   where source.user_id = v_user_id
     and source.revision = v_current.revision;

  insert into private.tend_backup_labels (
    user_id,
    kind,
    local_date,
    block_id,
    time_zone,
    boundary_at,
    source_revision,
    payload_hash,
    status,
    protected,
    restore_request_id,
    restore_source_label_id,
    restore_source_revision,
    restore_source_payload_hash,
    restore_expected_revision,
    restored_revision,
    restore_upgraded_state_hash
  )
  values (
    v_user_id,
    'pre-restore',
    (v_now at time zone v_time_zone)::date,
    null,
    v_time_zone,
    v_now,
    v_current.revision,
    v_safety_payload_hash,
    'ready',
    true,
    p_request_id,
    p_label_id,
    v_label.source_revision,
    v_label.payload_hash,
    p_expected_revision,
    v_restored_revision,
    v_upgraded_hash
  )
  returning id into v_safety_label_id;

  update public.tend_user_state
     set state = p_upgraded_state,
         schema_version = v_source.source_schema_version,
         revision = v_restored_revision,
         updated_at = clock_timestamp()
   where user_id = v_user_id
     and revision = p_expected_revision;
  if not found then
    raise exception 'Stale account revision' using errcode = '40001';
  end if;

  select count(*)
    into v_protected_count
    from private.tend_backup_labels label
   where label.user_id = v_user_id
     and label.kind = 'pre-restore'
     and label.protected;

  while v_protected_count > 2 loop
    select label.id
      into v_rotated_label_id
      from private.tend_backup_labels label
     where label.user_id = v_user_id
       and label.kind = 'pre-restore'
       and label.protected
       and label.id <> v_safety_label_id
     order by label.created_at, label.id
     limit 1
     for update;
    if not found then
      raise exception 'No eligible protected safety copy can be rotated' using errcode = '55000';
    end if;

    update private.tend_backup_labels
       set source_revision = null,
           payload_hash = null,
           status = 'unavailable',
           unavailable_reason = 'retention-rotation',
           protected = false
     where id = v_rotated_label_id
       and user_id = v_user_id
       and kind = 'pre-restore'
       and protected;
    if not found then
      raise exception 'Protected safety-copy rotation failed' using errcode = '55000';
    end if;
    v_protected_count := v_protected_count - 1;
  end loop;

  delete from private.tend_backup_restore_context context
   where context.backend_pid = pg_catalog.pg_backend_pid()
     and context.transaction_id = pg_catalog.txid_current()
     and context.user_id = v_user_id;

  v_result := pg_catalog.jsonb_build_object(
    'requestId', p_request_id,
    'sourceRevision', v_label.source_revision,
    'sourcePayloadHash', v_label.payload_hash,
    'restoredRevision', v_restored_revision,
    'safetyLabelId', v_safety_label_id,
    'upgradeApplied', true
  );
  perform private.tend_backup_charge_response(v_result);
  return v_result;
end;
$$;

revoke all on function public.tend_restore_account_backup_upgrade(uuid, bigint, bigint, text, uuid, jsonb)
  from public, anon, authenticated;
grant execute on function public.tend_restore_account_backup_upgrade(uuid, bigint, bigint, text, uuid, jsonb)
  to authenticated;
grant create on schema public to tend_backup_worker;
alter function public.tend_restore_account_backup_upgrade(uuid, bigint, bigint, text, uuid, jsonb)
  owner to tend_backup_worker;
revoke create on schema public from tend_backup_worker;

do $restore_upgrade_postflight$
begin
  if has_function_privilege(
    'anon',
    'public.tend_restore_account_backup_upgrade(uuid,bigint,bigint,text,uuid,jsonb)',
    'execute'
  ) or has_function_privilege(
    'public',
    'public.tend_restore_account_backup_upgrade(uuid,bigint,bigint,text,uuid,jsonb)',
    'execute'
  ) or not has_function_privilege(
    'authenticated',
    'public.tend_restore_account_backup_upgrade(uuid,bigint,bigint,text,uuid,jsonb)',
    'execute'
  ) or not has_function_privilege(
  'tend_backup_worker',
  'private.tend_validate_user_state_compatibility(jsonb,jsonb)',
  'execute'
  ) or pg_catalog.pg_get_userbyid((
    select function.proowner
      from pg_catalog.pg_proc function
     where function.oid =
       'public.tend_restore_account_backup_upgrade(uuid,bigint,bigint,text,uuid,jsonb)'::regprocedure
  )) <> 'tend_backup_worker'
    or exists (
      select 1
        from pg_catalog.pg_proc function
       where function.oid =
         'public.tend_restore_account_backup_upgrade(uuid,bigint,bigint,text,uuid,jsonb)'::regprocedure
         and (
           not function.prosecdef
           or function.proconfig is distinct from array['search_path=""']::text[]
         )
    )
    or pg_catalog.has_schema_privilege('tend_backup_worker', 'public', 'create') then
    raise exception 'Upgrade restore RPC security, ownership, or worker permissions differ from the reviewed contract';
  end if;
end;
$restore_upgrade_postflight$;

do $restore_upgrade_executor_membership_cleanup$
declare
  v_executor oid := current_user::regrole;
  v_worker oid := 'tend_backup_worker'::regrole;
  v_executor_is_superuser boolean;
begin
  select role.rolsuper
    into v_executor_is_superuser
    from pg_catalog.pg_roles role
   where role.oid = v_executor;

  if v_executor_is_superuser then
    if pg_catalog.has_schema_privilege('tend_backup_worker', 'private', 'create')
      or pg_catalog.has_schema_privilege('tend_backup_worker', 'public', 'create')
      or exists (
        select 1
          from pg_catalog.pg_roles worker
         where worker.oid = v_worker
           and (
             worker.rolcanlogin
             or worker.rolinherit
             or worker.rolsuper
             or worker.rolbypassrls
           )
      ) then
      raise exception 'Upgrade restore migration changed worker restrictions or schema CREATE privileges';
    end if;
    return;
  end if;

  execute pg_catalog.format(
    'revoke %I from %I granted by %I',
    'tend_backup_worker',
    current_user,
    current_user
  );

  if (
    select count(*)
      from pg_catalog.pg_auth_members membership
     where membership.member = v_executor
       and membership.roleid = v_worker
  ) <> 1
    or not exists (
      select 1
        from pg_catalog.pg_auth_members membership
        join pg_catalog.pg_roles grantor on grantor.oid = membership.grantor
       where membership.member = v_executor
         and membership.roleid = v_worker
         and grantor.rolname = 'supabase_admin'
         and membership.admin_option
         and not membership.inherit_option
         and not membership.set_option
    )
    or pg_catalog.pg_has_role(current_user, 'tend_backup_worker', 'usage')
    or pg_catalog.pg_has_role(current_user, 'tend_backup_worker', 'set')
    or pg_catalog.has_schema_privilege('tend_backup_worker', 'private', 'create')
    or pg_catalog.has_schema_privilege('tend_backup_worker', 'public', 'create')
    or exists (
      select 1
        from pg_catalog.pg_roles worker
       where worker.oid = v_worker
         and (
           worker.rolcanlogin
           or worker.rolinherit
           or worker.rolsuper
           or worker.rolbypassrls
         )
    ) then
    raise exception 'Upgrade restore migration did not restore the reviewed worker membership and schema permissions';
  end if;
end;
$restore_upgrade_executor_membership_cleanup$;

notify pgrst, 'reload schema';
commit;
