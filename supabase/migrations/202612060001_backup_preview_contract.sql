begin;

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
  if not found then
    raise exception 'Backup label is unavailable' using errcode = 'P0002';
  end if;
  if v_label.status <> 'ready' or v_label.payload_hash is null then
    raise exception 'Backup label is unavailable' using errcode = 'P0002';
  end if;

  select *
    into strict v_source
    from private.tend_backup_source_versions source
   where source.user_id = v_label.user_id
     and source.revision = v_label.source_revision
     and source.payload_hash = v_label.payload_hash;

  select *
    into strict v_payload
    from private.tend_backup_payloads payload
   where payload.user_id = v_label.user_id
     and payload.payload_hash = v_label.payload_hash;

  if v_payload.archive_format_version <> 1 then
    raise exception 'Unsupported backup archive format' using errcode = '0A000';
  end if;

  begin
    v_envelope_schema_version := (
      v_payload.document #>> '{tend2AuthenticatedEnvelope,schemaVersion}'
    )::integer;
  exception when invalid_text_representation then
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

do $$
begin
  if not exists (
    select 1
      from pg_catalog.pg_proc function
      join pg_catalog.pg_roles owner_role on owner_role.oid = function.proowner
     where function.oid = 'public.tend_preview_account_backup(uuid)'::regprocedure
       and owner_role.rolname = 'tend_backup_worker'
       and function.prosecdef
       and position('private.tend_backup_request_user_id()' in function.prosrc) > 0
       and position('auth.uid()' in function.prosrc) = 0
  ) then
    raise exception 'The backup preview RPC lost its restricted owner or request-identity contract'
      using errcode = '42501';
  end if;
end;
$$;

notify pgrst, 'reload schema';
commit;
