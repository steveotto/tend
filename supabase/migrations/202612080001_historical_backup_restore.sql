begin;

do $restore_executor_membership$
declare
  v_executor oid := current_user::regrole;
  v_worker oid := 'tend_backup_worker'::regrole;
  v_executor_is_superuser boolean;
begin
  if current_setting('server_version_num')::integer < 160000 then
    raise exception 'Restore migrations require PostgreSQL 16 role membership options';
  end if;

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
    raise exception 'Restore migration requires the reviewed supabase_admin worker membership';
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
    raise exception 'Temporary Restore worker membership was not established';
  end if;
end;
$restore_executor_membership$;

alter table private.tend_backup_labels
  add column restore_request_id uuid,
  add column restore_source_label_id uuid,
  add column restore_source_revision bigint,
  add column restore_source_payload_hash text,
  add column restore_expected_revision bigint,
  add column restored_revision bigint,
  add constraint tend_backup_labels_restore_metadata_check check (
    (
      restore_request_id is null
      and restore_source_label_id is null
      and restore_source_revision is null
      and restore_source_payload_hash is null
      and restore_expected_revision is null
      and restored_revision is null
    )
    or (
      kind = 'pre-restore'
      and protected
      and status = 'ready'
      and restore_request_id is not null
      and restore_source_label_id is not null
      and restore_source_revision is not null
      and restore_source_revision > 0
      and restore_source_payload_hash is not null
      and restore_source_payload_hash ~ '^[0-9a-f]{64}$'
      and restore_expected_revision is not null
      and restore_expected_revision > 0
      and restored_revision is not null
      and restored_revision > restore_expected_revision
    )
  ),
  add constraint tend_backup_labels_restore_source_fk
    foreign key (restore_source_label_id)
    references private.tend_backup_labels(id) on delete restrict;

create unique index tend_backup_labels_restore_request_unique
  on private.tend_backup_labels (user_id, restore_request_id)
  where restore_request_id is not null;

create table private.tend_backup_restore_context (
  backend_pid integer not null,
  transaction_id bigint not null,
  user_id uuid not null references auth.users(id) on delete cascade,
  primary key (backend_pid, transaction_id, user_id)
);

revoke all on table private.tend_backup_restore_context
  from public, anon, authenticated;
grant select, insert, delete on table private.tend_backup_restore_context
  to tend_backup_worker;

drop policy if exists "Backup worker restores own state" on public.tend_user_state;
create policy "Backup worker restores own state"
  on public.tend_user_state for update to tend_backup_worker
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));
grant update (state, schema_version, revision, updated_at)
  on public.tend_user_state to tend_backup_worker;

create or replace function private.tend_backup_resolve_capture_gaps()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (
    select 1
      from private.tend_backup_restore_context context
     where context.backend_pid = pg_catalog.pg_backend_pid()
       and context.transaction_id = pg_catalog.txid_current()
       and context.user_id = new.user_id
  ) then
    return new;
  end if;

  update private.tend_backup_capture_gaps
     set resolved_revision = new.revision,
         resolved_at = new.saved_at
   where user_id = new.user_id
     and resolved_at is null
     and revision <= new.revision;
  return new;
end;
$$;
grant create on schema private, public to tend_backup_worker;

revoke all on function private.tend_backup_resolve_capture_gaps()
  from public, anon, authenticated;
alter function private.tend_backup_resolve_capture_gaps()
  owner to tend_backup_worker;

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
  if exists (
    select 1
      from private.tend_backup_restore_context context
     where context.backend_pid = pg_catalog.pg_backend_pid()
       and context.transaction_id = pg_catalog.txid_current()
       and context.user_id = new.user_id
  ) then
    return new;
  end if;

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
revoke all on function private.tend_backup_after_account_save()
  from public, anon, authenticated;
alter function private.tend_backup_after_account_save()
  owner to tend_backup_worker;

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
          'protected', label.protected,
          'restoreRequestId', label.restore_request_id,
          'restoreSourceLabelId', label.restore_source_label_id,
          'restoreSourceRevision', label.restore_source_revision,
          'restoredRevision', label.restored_revision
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

create or replace function public.tend_preview_account_backup(p_label_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := private.tend_backup_request_user_id();
  v_label private.tend_backup_labels%rowtype;
  v_source private.tend_backup_source_versions%rowtype;
  v_payload private.tend_backup_payloads%rowtype;
  v_envelope_schema_version integer;
  v_document_bytes bigint;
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
  if not found or v_label.status <> 'ready' or v_label.payload_hash is null then
    raise exception 'Backup label is unavailable' using errcode = 'P0002';
  end if;

  select *
    into strict v_source
    from private.tend_backup_source_versions source
   where source.user_id = v_user_id
     and source.revision = v_label.source_revision
     and source.payload_hash = v_label.payload_hash;

  select *
    into strict v_payload
    from private.tend_backup_payloads payload
   where payload.user_id = v_user_id
     and payload.payload_hash = v_label.payload_hash;

  if v_payload.archive_format_version <> 1 then
    raise exception 'Unsupported backup archive format' using errcode = '0A000';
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
  if v_payload.source_schema_version is distinct from v_envelope_schema_version
    or v_payload.document_bytes is distinct from v_document_bytes
    or private.tend_backup_sha256(
      pg_catalog.convert_to(v_payload.document::text, 'UTF8')
    ) is distinct from v_payload.payload_hash then
    raise exception 'Backup payload integrity check failed' using errcode = '22000';
  end if;

  v_document := private.tend_backup_expand_json(v_user_id, v_payload.document);

  v_result := pg_catalog.jsonb_build_object(
    'id', v_label.id,
    'kind', v_label.kind,
    'localDate', v_label.local_date,
    'blockId', v_label.block_id,
    'timeZone', v_label.time_zone,
    'boundaryAt', v_label.boundary_at,
    'sourceRevision', v_label.source_revision,
    'sourcePayloadHash', v_label.payload_hash,
    'sourceSchemaVersion', v_source.source_schema_version,
    'archiveFormatVersion', v_payload.archive_format_version,
    'status', v_label.status,
    'unavailableReason', v_label.unavailable_reason,
    'protected', v_label.protected,
    'sourceState', v_document
  );
  perform private.tend_backup_charge_response(v_result);
  return v_result;
end;
$$;

create or replace function public.tend_restore_account_backup(
  p_label_id uuid,
  p_expected_revision bigint,
  p_expected_source_revision bigint,
  p_expected_payload_hash text,
  p_request_id uuid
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
  v_schema_version integer;
  v_envelope_schema_version integer;
  v_document_bytes bigint;
  v_asset_hashes text[];
  v_restored_state jsonb;
  v_time_zone text;
  v_safety_payload_hash text;
  v_now timestamptz;
  v_restored_revision bigint;
  v_safety_label_id uuid;
  v_result jsonb;
begin
  if v_user_id is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  if p_label_id is null or p_request_id is null
    or p_expected_revision is null or p_expected_revision < 1
    or p_expected_source_revision is null or p_expected_source_revision < 1
    or p_expected_payload_hash is null
    or p_expected_payload_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'Invalid backup restore request' using errcode = '22023';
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

  select *
    into v_existing
    from private.tend_backup_labels label
   where label.user_id = v_user_id
     and label.restore_request_id = p_request_id
   for share;
  if found then
    if v_existing.restore_source_label_id is distinct from p_label_id
      or v_existing.restore_source_revision is distinct from v_label.source_revision
      or v_existing.restore_source_payload_hash is distinct from p_expected_payload_hash
      or v_existing.restore_expected_revision is distinct from p_expected_revision
      or v_existing.restored_revision is null then
      raise exception 'Restore request identifier was already used' using errcode = '22023';
    end if;
    return pg_catalog.jsonb_build_object(
      'requestId', p_request_id,
      'sourceRevision', v_existing.restore_source_revision,
      'sourcePayloadHash', v_existing.restore_source_payload_hash,
      'restoredRevision', v_existing.restored_revision,
      'safetyLabelId', v_existing.id
    );
  end if;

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
    or v_payload.source_schema_version <> 65 then
    raise exception 'Unsupported backup archive format or document schema' using errcode = '0A000';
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
  if pg_catalog.jsonb_typeof(v_payload.document) <> 'object'
    or v_payload.source_schema_version is distinct from v_envelope_schema_version
    or v_envelope_schema_version <> 65
    or v_payload.document_bytes is distinct from v_document_bytes
    or private.tend_backup_sha256(
      pg_catalog.convert_to(v_payload.document::text, 'UTF8')
    ) is distinct from v_payload.payload_hash then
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
  if pg_catalog.jsonb_typeof(v_restored_state) <> 'object'
    or pg_catalog.jsonb_typeof(
      v_restored_state #> '{tend2AuthenticatedEnvelope,data}'
    ) <> 'object'
    or cardinality(private.tend_backup_asset_references(v_restored_state)) <> 0 then
    raise exception 'Backup document reconstruction failed' using errcode = '22000';
  end if;

  if exists (
    select 1
      from private.tend_backup_labels label
     where label.user_id = v_user_id
       and label.kind = 'pre-restore'
       and label.protected
  ) then
    raise exception 'Protected pre-restore copy already exists' using errcode = 'P0001';
  end if;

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
    restored_revision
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
    v_restored_revision
  )
  returning id into v_safety_label_id;

  update public.tend_user_state
     set state = v_restored_state,
         schema_version = v_source.source_schema_version,
         revision = v_restored_revision,
         updated_at = clock_timestamp()
   where user_id = v_user_id
     and revision = p_expected_revision;
  if not found then
    raise exception 'Stale account revision' using errcode = '40001';
  end if;

  delete from private.tend_backup_restore_context context
   where context.backend_pid = pg_catalog.pg_backend_pid()
     and context.transaction_id = pg_catalog.txid_current()
     and context.user_id = v_user_id;

  v_result := pg_catalog.jsonb_build_object(
    'requestId', p_request_id,
    'sourceRevision', v_label.source_revision,
    'sourcePayloadHash', v_label.payload_hash,
    'restoredRevision', v_restored_revision,
    'safetyLabelId', v_safety_label_id
  );
  perform private.tend_backup_charge_response(v_result);
  return v_result;
end;
$$;

revoke all on function public.tend_list_account_backups()
  from public, anon;
revoke all on function public.tend_preview_account_backup(uuid)
  from public, anon, authenticated;
revoke all on function public.tend_restore_account_backup(uuid, bigint, bigint, text, uuid)
  from public, anon, authenticated;
grant execute on function public.tend_list_account_backups()
  to authenticated;
grant execute on function public.tend_preview_account_backup(uuid)
  to authenticated;
grant execute on function public.tend_restore_account_backup(uuid, bigint, bigint, text, uuid)
  to authenticated;
alter function public.tend_list_account_backups()
  owner to tend_backup_worker;
alter function public.tend_preview_account_backup(uuid)
  owner to tend_backup_worker;
alter function public.tend_restore_account_backup(uuid, bigint, bigint, text, uuid)
  owner to tend_backup_worker;
revoke create on schema private, public from tend_backup_worker;

do $$
begin
  if not exists (
    select 1
      from pg_catalog.pg_proc function
      join pg_catalog.pg_roles owner_role on owner_role.oid = function.proowner
     where function.oid = 'public.tend_restore_account_backup(uuid,bigint,bigint,text,uuid)'::regprocedure
       and owner_role.rolname = 'tend_backup_worker'
       and function.prosecdef
       and function.proconfig @> array['search_path=""']
       and position('private.tend_backup_request_user_id()' in function.prosrc) > 0
       and position('auth.uid()' in function.prosrc) = 0
  ) then
    raise exception 'The historical restore RPC lost its restricted owner or request-identity contract'
      using errcode = '42501';
  end if;
  if not exists (
    select 1
      from pg_catalog.pg_proc function
      join pg_catalog.pg_roles owner_role on owner_role.oid = function.proowner
     where function.oid = 'public.tend_preview_account_backup(uuid)'::regprocedure
       and owner_role.rolname = 'tend_backup_worker'
       and function.prosecdef
       and function.proconfig @> array['search_path=""']
       and position('private.tend_backup_request_user_id()' in function.prosrc) > 0
       and position('auth.uid()' in function.prosrc) = 0
       and position('sourcePayloadHash' in function.prosrc) > 0
  ) then
    raise exception 'The backup preview RPC lost its restricted owner or snapshot pin contract'
      using errcode = '42501';
  end if;
  if has_function_privilege(
    'anon',
    'public.tend_preview_account_backup(uuid)',
    'execute'
  ) or has_function_privilege(
    'public',
    'public.tend_preview_account_backup(uuid)',
    'execute'
  ) or not has_function_privilege(
    'authenticated',
    'public.tend_preview_account_backup(uuid)',
    'execute'
  ) then
    raise exception 'The backup preview RPC grants are not authenticated-only'
      using errcode = '42501';
  end if;
  if has_function_privilege(
    'anon',
    'public.tend_restore_account_backup(uuid,bigint,bigint,text,uuid)',
    'execute'
  ) or has_function_privilege(
    'public',
    'public.tend_restore_account_backup(uuid,bigint,bigint,text,uuid)',
    'execute'
  ) or not has_function_privilege(
    'authenticated',
    'public.tend_restore_account_backup(uuid,bigint,bigint,text,uuid)',
    'execute'
  ) then
    raise exception 'The historical restore RPC grants are not authenticated-only'
      using errcode = '42501';
  end if;
end;
$$;

do $restore_executor_membership_cleanup$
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
      raise exception 'Restore migration changed worker restrictions or schema CREATE privileges';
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
    raise exception 'Restore migration did not restore the reviewed worker membership and schema permissions';
  end if;
end;
$restore_executor_membership_cleanup$;

notify pgrst, 'reload schema';
commit;
