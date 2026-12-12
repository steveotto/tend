begin;

-- REVIEW PACKAGE ONLY: apply only after explicit production approval.
-- This restores the reviewed v65/v66 backup-function behavior without
-- changing canonical account rows, backup payloads, recovery copies, quotas,
-- or retention. Newer stored data is not downgraded or deleted.
do $backup_v68_rollback_executor_membership$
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
    raise exception 'Backup compatibility rollback requires PostgreSQL 16 role membership options';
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
    raise exception 'Backup compatibility rollback requires the reviewed supabase_admin worker membership';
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
$backup_v68_rollback_executor_membership$;

do $backup_v68_rollback$
declare
  v_target record;
  v_body text;
  v_updated text;
  v_definition text;
  v_before pg_catalog.pg_proc%rowtype;
  v_after pg_catalog.pg_proc%rowtype;
  v_capacity jsonb;
  v_worker oid := 'tend_backup_worker'::regrole;
begin
  if to_regprocedure('private.tend_backup_capture_source(uuid,bigint,integer,timestamptz,text,jsonb)') is null
    or to_regprocedure('public.tend_preview_account_backup(uuid)') is null
    or to_regprocedure('public.tend_restore_account_backup(uuid,bigint,bigint,text,uuid)') is null
    or to_regprocedure('private.tend_validate_user_state_compatibility(jsonb,jsonb)') is null then
    raise exception 'The reviewed capture, preview, restore, and save-guard functions must exist';
  end if;

  select to_jsonb(capacity)
    into strict v_capacity
    from private.tend_backup_capacity capacity
   where singleton
   for update;
  if (v_capacity ->> 'maximum_total_bytes')::bigint <> 134217728
    or (v_capacity ->> 'maximum_account_bytes')::bigint <> 33554432
    or (v_capacity ->> 'maximum_database_bytes')::bigint <> 405692000
    or (v_capacity ->> 'maximum_response_bytes_per_month')::bigint <> 268435456 then
    raise exception 'Backup compatibility rollback requires the reviewed capacity limits';
  end if;

  for v_target in
    select * from (values
      (
        'private.tend_backup_capture_source(uuid,bigint,integer,timestamptz,text,jsonb)'::regprocedure,
        'ca197a84b4fde24f62a302c94d0220d4',
        $new$if pg_catalog.jsonb_typeof(v_envelope) is distinct from 'object'
    or v_envelope ->> 'format' is distinct from 'tend.synthetic-preview'
    or pg_catalog.jsonb_typeof(v_envelope -> 'schemaVersion') is distinct from 'number'
    or coalesce(v_envelope ->> 'schemaVersion', '') !~ '^(65|66|67|68)$'
    or pg_catalog.jsonb_typeof(v_envelope -> 'data') is distinct from 'object'
    or (select pg_catalog.count(*) from pg_catalog.jsonb_object_keys(v_envelope)) <> 3 then
    raise exception 'Unsupported or incomplete backup source envelope' using errcode = '22023';
  end if;$new$,
        $old$if pg_catalog.jsonb_typeof(v_envelope) <> 'object'
    or v_envelope ->> 'format' <> 'tend.synthetic-preview'
    or (v_envelope -> 'schemaVersion' is distinct from '65'::jsonb
         and v_envelope -> 'schemaVersion' is distinct from '66'::jsonb)
    or pg_catalog.jsonb_typeof(v_envelope -> 'data') <> 'object' then
    raise exception 'Unsupported or incomplete backup source envelope' using errcode = '22023';
  end if;$old$,
        null::text,
        null::text,
        true
      ),
      (
        'public.tend_preview_account_backup(uuid)'::regprocedure,
        '367ca2ae131495155e39887091fc6bf1',
        $new$if v_payload.archive_format_version <> 1 then
    raise exception 'Unsupported backup archive format' using errcode = '0A000';
  end if;

  if pg_catalog.jsonb_typeof(v_payload.document) is distinct from 'object'
    or pg_catalog.jsonb_typeof(
      v_payload.document -> 'tend2AuthenticatedEnvelope'
    ) is distinct from 'object'
    or v_payload.document #>> '{tend2AuthenticatedEnvelope,format}'
       is distinct from 'tend.synthetic-preview'
    or pg_catalog.jsonb_typeof(
      v_payload.document #> '{tend2AuthenticatedEnvelope,schemaVersion}'
    ) is distinct from 'number'
    or coalesce(
      v_payload.document #>> '{tend2AuthenticatedEnvelope,schemaVersion}',
      ''
    ) !~ '^(65|66|67|68)$'
    or pg_catalog.jsonb_typeof(
      v_payload.document #> '{tend2AuthenticatedEnvelope,data}'
    ) is distinct from 'object'
    or (
      select pg_catalog.count(*)
        from pg_catalog.jsonb_object_keys(
          v_payload.document -> 'tend2AuthenticatedEnvelope'
        )
    ) <> 3 then
    raise exception using
      errcode = '0A000',
      message = 'TEND_COMPATIBILITY: this backup format is invalid or unsupported. Update Tend before restoring; no data was changed.';
  end if;$new$,
        $old$if v_payload.archive_format_version <> 1 then
    raise exception 'Unsupported backup archive format' using errcode = '0A000';
  end if;$old$,
        $new$'sourceSchemaVersion', v_payload.source_schema_version,
    'sourcePayloadHash', v_payload.payload_hash,
    'archiveFormatVersion', v_payload.archive_format_version,$new$,
        $old$'sourceSchemaVersion', v_source.source_schema_version,
    'archiveFormatVersion', v_payload.archive_format_version,$old$,
        true
      ),
      (
        'public.tend_restore_account_backup(uuid,bigint,bigint,text,uuid)'::regprocedure,
        '30a267cc5f0441aa63ecee1d13bb433a',
        $new$if v_payload.archive_format_version <> 1 then
    raise exception 'Unsupported backup archive format' using errcode = '0A000';
  end if;
  if v_payload.source_schema_version not in (65, 66, 67, 68)
    or pg_catalog.jsonb_typeof(v_payload.document) is distinct from 'object'
    or pg_catalog.jsonb_typeof(
      v_payload.document -> 'tend2AuthenticatedEnvelope'
    ) is distinct from 'object'
    or v_payload.document #>> '{tend2AuthenticatedEnvelope,format}'
       is distinct from 'tend.synthetic-preview'
    or pg_catalog.jsonb_typeof(
      v_payload.document #> '{tend2AuthenticatedEnvelope,schemaVersion}'
    ) is distinct from 'number'
    or coalesce(
      v_payload.document #>> '{tend2AuthenticatedEnvelope,schemaVersion}',
      ''
    ) !~ '^(65|66|67|68)$'
    or pg_catalog.jsonb_typeof(
      v_payload.document #> '{tend2AuthenticatedEnvelope,data}'
    ) is distinct from 'object'
    or (
      select pg_catalog.count(*)
        from pg_catalog.jsonb_object_keys(
          v_payload.document -> 'tend2AuthenticatedEnvelope'
        )
    ) <> 3 then
    raise exception using
      errcode = '0A000',
      message = 'TEND_COMPATIBILITY: this backup schema is invalid or unsupported. Update Tend before restoring; no data was changed.';
  end if;$new$,
        $old$if v_payload.archive_format_version <> 1
    or v_payload.source_schema_version not in (65, 66) then
    raise exception 'Unsupported backup archive format or document schema' using errcode = '0A000';
  end if;$old$,
        $new$or v_envelope_schema_version not in (65, 66, 67, 68)$new$,
        $old$or v_envelope_schema_version not in (65, 66)$old$,
        true
      ),
      (
        'private.tend_validate_user_state_compatibility(jsonb,jsonb)'::regprocedure,
        '966316223ffc4ff98e8f9451f268edd2',
        $new$v_candidate_version not in (65, 66, 67, 68)$new$,
        $old$v_candidate_version not in (65, 66)$old$,
        null::text,
        null::text,
        false
      )
    ) as targets(
      function_oid,
      baseline_hash,
      new_text,
      old_text,
      second_new_text,
      second_old_text,
      worker_owned
    )
  loop
    select * into strict v_before
      from pg_catalog.pg_proc function
     where function.oid = v_target.function_oid;

    if v_before.prosecdef is distinct from true
      or v_before.proconfig is distinct from array['search_path=""']::text[]
      or (v_target.worker_owned and v_before.proowner is distinct from v_worker) then
      raise exception 'Installed function owner or security configuration differs from the reviewed baseline: %',
        v_target.function_oid;
    end if;
    if pg_catalog.length(v_before.prosrc)
       - pg_catalog.length(pg_catalog.replace(v_before.prosrc, v_target.new_text, ''))
       <> pg_catalog.length(v_target.new_text) then
      raise exception 'Expected v68 compatibility change did not occur exactly once: %',
        v_target.function_oid;
    end if;

    v_body := v_before.prosrc;
    v_updated := pg_catalog.replace(v_body, v_target.new_text, v_target.old_text);
    if v_target.second_new_text is not null then
      if pg_catalog.length(v_updated)
         - pg_catalog.length(pg_catalog.replace(v_updated, v_target.second_new_text, ''))
         <> pg_catalog.length(v_target.second_new_text) then
        raise exception 'Second v68 compatibility change did not occur exactly once: %',
          v_target.function_oid;
      end if;
      v_updated := pg_catalog.replace(
        v_updated,
        v_target.second_new_text,
        v_target.second_old_text
      );
    end if;
    if pg_catalog.md5(v_updated) <> v_target.baseline_hash then
      raise exception 'Rollback would not restore the reviewed v65/v66 function body: %',
        v_target.function_oid;
    end if;
    v_definition := pg_catalog.pg_get_functiondef(v_target.function_oid);
    if pg_catalog.length(v_definition)
       - pg_catalog.length(pg_catalog.replace(v_definition, v_body, ''))
       <> pg_catalog.length(v_body) then
      raise exception 'Pinned function body did not occur exactly once: %',
        v_target.function_oid;
    end if;
    execute pg_catalog.replace(v_definition, v_body, v_updated);

    select * into strict v_after
      from pg_catalog.pg_proc function
     where function.oid = v_target.function_oid;
    if v_after.proowner is distinct from v_before.proowner
      or v_after.proacl is distinct from v_before.proacl
      or v_after.proconfig is distinct from v_before.proconfig
      or v_after.prosecdef is distinct from v_before.prosecdef
      or v_after.prosrc is distinct from v_updated then
      raise exception 'Compatibility rollback changed more than its pinned function body: %',
        v_target.function_oid;
    end if;
  end loop;

  if v_capacity is distinct from (
    select to_jsonb(capacity)
      from private.tend_backup_capacity capacity
     where singleton
  ) then
    raise exception 'Backup compatibility rollback changed capacity configuration';
  end if;
end;
$backup_v68_rollback$;

do $backup_v68_rollback_executor_membership_cleanup$
declare
  v_executor oid := current_user::regrole;
  v_executor_is_superuser boolean;
begin
  select role.rolsuper
    into v_executor_is_superuser
    from pg_catalog.pg_roles role
   where role.oid = v_executor;

  if v_executor_is_superuser then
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
       and membership.roleid = 'tend_backup_worker'::regrole
  ) <> 1
    or not exists (
      select 1
        from pg_catalog.pg_auth_members membership
        join pg_catalog.pg_roles grantor on grantor.oid = membership.grantor
       where membership.member = v_executor
         and membership.roleid = 'tend_backup_worker'::regrole
         and grantor.rolname = 'supabase_admin'
         and membership.admin_option
         and not membership.inherit_option
         and not membership.set_option
    )
    or pg_catalog.pg_has_role(current_user, 'tend_backup_worker', 'usage')
    or pg_catalog.pg_has_role(current_user, 'tend_backup_worker', 'set')
    or pg_catalog.has_schema_privilege('tend_backup_worker', 'private', 'create')
    or pg_catalog.has_schema_privilege('tend_backup_worker', 'public', 'create') then
    raise exception 'Backup compatibility rollback did not restore the reviewed worker membership and schema permissions';
  end if;
end;
$backup_v68_rollback_executor_membership_cleanup$;

notify pgrst, 'reload schema';
commit;
