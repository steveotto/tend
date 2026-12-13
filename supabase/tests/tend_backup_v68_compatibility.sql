\set ON_ERROR_STOP on

select pg_catalog.set_config(
  'tend.test.backup_compatibility_envelopes',
  :'backup_compatibility_envelopes',
  false
) as configured_envelopes \gset

insert into auth.users (id, email)
values ('88000000-0000-4000-8000-000000000008', 'compat-backup-v68@example.test')
on conflict (id) do nothing;

do $backup_v68_roundtrip$
declare
  v_user_id constant uuid := '88000000-0000-4000-8000-000000000008';
  v_envelopes jsonb := current_setting('tend.test.backup_compatibility_envelopes')::jsonb;
  v_envelope jsonb;
  v_state jsonb;
  v_saved_revision bigint;
  v_current_revision bigint := 0;
  v_source_hash text;
  v_label_id uuid;
  v_v65_label_id uuid;
  v_v65_hash text;
  v_v66_label_id uuid;
  v_v66_hash text;
  v_v67_label_id uuid;
  v_v67_hash text;
  v_v68_label_id uuid;
  v_v68_hash text;
  v_v65_source_state jsonb;
  v_v65_envelope jsonb;
  v_v65_data jsonb;
  v_v65_rhythms jsonb;
  v_upgraded_state jsonb;
  v_upgraded_hash text;
  v_upgrade_result jsonb;
  v_upgrade_retry jsonb;
  v_upgrade_request_id constant uuid := 'd8000000-0000-4000-8000-000000000071';
  v_older_backup record;
  v_older_source_state jsonb;
  v_older_envelope jsonb;
  v_older_data jsonb;
  v_older_rhythms jsonb;
  v_older_upgraded_state jsonb;
  v_older_upgrade_result jsonb;
  v_older_revision bigint;
  v_older_request_id uuid;
  v_restore_id uuid;
  v_preview jsonb;
  v_restore_result jsonb;
  v_before_state jsonb;
  v_before_revision bigint;
  v_before_updated_at timestamptz;
  v_after_state jsonb;
  v_after_revision bigint;
  v_after_updated_at timestamptz;
  v_before_label_count bigint;
  v_after_label_count bigint;
  v_before_source_count bigint;
  v_after_source_count bigint;
  v_before_payload_count bigint;
  v_after_payload_count bigint;
  v_expected_rejection boolean;
  v_error text;
  v_direct_capture_error text;
  v_version integer;
begin
  update private.tend_backup_capacity set enabled = true where singleton;
  perform pg_catalog.set_config('request.jwt.claim.sub', v_user_id::text, true);
  perform public.tend_initialize_account_backups('UTC');

  foreach v_version in array array[65, 66, 67, 68] loop
    v_envelope := v_envelopes -> v_version::text;
    if v_envelope is null
      or (v_envelope ->> 'schemaVersion')::integer <> v_version then
      raise exception 'Missing or mismatched synthetic v% fixture', v_version;
    end if;
    v_state := pg_catalog.jsonb_build_object(
      'tend2AuthenticatedEnvelope', v_envelope,
      'classicField', pg_catalog.jsonb_build_object('preserve', true),
      'unrelatedRecords', pg_catalog.jsonb_build_array('synthetic', v_version)
    );

    select revision
      into strict v_saved_revision
      from public.tend_save_user_state(v_state, v_current_revision, 1);
    if v_saved_revision <> v_current_revision + 1 then
      raise exception 'v% canonical save did not increment revision exactly once', v_version;
    end if;
    v_current_revision := v_saved_revision;

    select source.payload_hash
      into v_source_hash
      from private.tend_backup_source_versions source
     where source.user_id = v_user_id
       and source.revision = v_saved_revision;
    if not found then
      begin
        perform private.tend_backup_capture_source(
          v_user_id,
          v_saved_revision,
          1,
          pg_catalog.clock_timestamp(),
          'UTC',
          v_state
        );
      exception when others then
        v_direct_capture_error := sqlstate || ': ' || sqlerrm;
      end;
      raise exception 'v% backup source was not captured (status %, auth uid %, settings %)',
        v_version,
        (select status.last_error_code from private.tend_backup_status status where status.user_id = v_user_id),
        auth.uid(),
        (select settings.time_zone from private.tend_backup_settings settings where settings.user_id = v_user_id)
        || '; direct capture: ' || coalesce(v_direct_capture_error, 'succeeded');
    end if;
    if (
      select payload.source_schema_version
        from private.tend_backup_payloads payload
       where payload.user_id = v_user_id
         and payload.payload_hash = v_source_hash
    ) <> v_version then
      raise exception 'v% backup capture stored the wrong embedded schema version', v_version;
    end if;
    if (
      select source.time_zone
        from private.tend_backup_source_versions source
       where source.user_id = v_user_id
         and source.revision = v_saved_revision
    ) <> 'UTC' then
      raise exception 'v% backup capture lost its time-zone setting', v_version;
    end if;

    insert into private.tend_backup_labels (
      user_id, kind, local_date, time_zone, boundary_at, source_revision,
      payload_hash, status, protected
    )
    values (
      v_user_id, 'daily', current_date + (v_version - 65), 'UTC', pg_catalog.clock_timestamp(),
      v_saved_revision, v_source_hash, 'ready', false
    )
    returning id into v_label_id;

    v_preview := public.tend_preview_account_backup(v_label_id);
    if v_preview ->> 'sourceSchemaVersion' <> v_version::text
      or v_preview ->> 'sourcePayloadHash' <> v_source_hash
      or v_preview -> 'sourceState' is distinct from v_state then
      raise exception 'v% preview did not preserve the exact source document and metadata', v_version;
    end if;

    v_restore_id := case v_version
      when 65 then 'd8000000-0000-4000-8000-000000000065'::uuid
      when 66 then 'd8000000-0000-4000-8000-000000000066'::uuid
      when 67 then 'd8000000-0000-4000-8000-000000000067'::uuid
      else 'd8000000-0000-4000-8000-000000000068'::uuid
    end;
    v_restore_result := public.tend_restore_account_backup(
      v_label_id,
      v_saved_revision,
      v_saved_revision,
      v_source_hash,
      v_restore_id
    );
    v_current_revision := v_saved_revision + 1;
    select state, revision
      into strict v_after_state, v_after_revision
      from public.tend_user_state
     where user_id = v_user_id;
    if v_after_revision <> v_current_revision
      or v_after_state is distinct from v_state
      or v_restore_result ->> 'restoredRevision' <> v_current_revision::text then
      raise exception 'v% restore/reload changed the source document or revision unexpectedly', v_version;
    end if;

    if v_version = 65 then
      v_v65_label_id := v_label_id;
      v_v65_hash := v_source_hash;
    elsif v_version = 66 then
      v_v66_label_id := v_label_id;
      v_v66_hash := v_source_hash;
    elsif v_version = 67 then
      v_v67_label_id := v_label_id;
      v_v67_hash := v_source_hash;
    elsif v_version = 68 then
      v_v68_label_id := v_label_id;
      v_v68_hash := v_source_hash;
      if v_preview #>> '{sourceState,tend2AuthenticatedEnvelope,data,savedRhythms,0,snoozePeriods,0,scoreSnapshot,score,healthScore}'
          <> '77.5'
        or v_preview #>> '{sourceState,tend2AuthenticatedEnvelope,data,savedRhythms,0,snoozePeriods,0,timeZone}'
          <> 'UTC'
        or v_preview #>> '{sourceState,tend2AuthenticatedEnvelope,data,planningPlans,0,linkedSparkId}'
          <> 'spark-backup-compatibility'
        or pg_catalog.jsonb_array_length(
          v_preview #> '{sourceState,tend2AuthenticatedEnvelope,data,planningPlans}'
        ) <> 2 then
        raise exception 'v68 backup preview lost Snooze, planning, occurrence, or Spark-link data';
      end if;
    end if;
  end loop;

  select state, revision, updated_at
    into strict v_before_state, v_before_revision, v_before_updated_at
    from public.tend_user_state
   where user_id = v_user_id;
  select count(*) into v_before_label_count
    from private.tend_backup_labels where user_id = v_user_id;
  select count(*) into v_before_source_count
    from private.tend_backup_source_versions where user_id = v_user_id;
  select count(*) into v_before_payload_count
    from private.tend_backup_payloads where user_id = v_user_id;

  v_expected_rejection := false;
  begin
    perform public.tend_restore_account_backup(
      v_v65_label_id,
      v_before_revision,
      1,
      v_v65_hash,
      'd8000000-0000-4000-8000-000000000069'
    );
  exception when sqlstate 'P0001' then
    if sqlerrm like 'TEND_COMPATIBILITY:%' then
      v_expected_rejection := true;
    else
      raise;
    end if;
  end;
  if not v_expected_rejection then
    raise exception 'Restoring the older v65 backup over v68 was not rejected';
  end if;

  select state, revision, updated_at
    into strict v_after_state, v_after_revision, v_after_updated_at
    from public.tend_user_state
   where user_id = v_user_id;
  select count(*) into v_after_label_count
    from private.tend_backup_labels where user_id = v_user_id;
  select count(*) into v_after_source_count
    from private.tend_backup_source_versions where user_id = v_user_id;
  select count(*) into v_after_payload_count
    from private.tend_backup_payloads where user_id = v_user_id;
  if v_after_state is distinct from v_before_state
    or v_after_revision is distinct from v_before_revision
    or v_after_updated_at is distinct from v_before_updated_at
    or v_after_label_count is distinct from v_before_label_count
    or v_after_source_count is distinct from v_before_source_count
    or v_after_payload_count is distinct from v_before_payload_count then
    raise exception 'Rejected older restore changed canonical state, revision, timestamps, or backups';
  end if;

  select public.tend_preview_account_backup(v_v65_label_id) -> 'sourceState'
    into strict v_v65_source_state;
  v_v65_envelope := v_v65_source_state -> 'tend2AuthenticatedEnvelope';
  v_v65_data := v_v65_envelope -> 'data';
  select coalesce(
      pg_catalog.jsonb_agg(
        rhythm.value || pg_catalog.jsonb_build_object(
          'snoozePeriods',
          coalesce(rhythm.value -> 'snoozePeriods', '[]'::jsonb)
        )
        order by rhythm.ordinality
      ),
      '[]'::jsonb
    )
    into v_v65_rhythms
    from pg_catalog.jsonb_array_elements(v_v65_data -> 'savedRhythms')
      with ordinality as rhythm(value, ordinality);
  v_v65_data := v_v65_data || pg_catalog.jsonb_build_object(
    'savedRhythms', v_v65_rhythms,
    'planningSettings', '[]'::jsonb,
    'planningPlans', '[]'::jsonb
  );
  v_upgraded_state := (v_v65_source_state - 'tend2AuthenticatedEnvelope')
    || pg_catalog.jsonb_build_object(
      'tend2AuthenticatedEnvelope',
      pg_catalog.jsonb_build_object(
        'format', 'tend.synthetic-preview',
        'schemaVersion', 68,
        'data', v_v65_data
      )
    );
  v_upgraded_hash := private.tend_backup_sha256(
    pg_catalog.convert_to(v_upgraded_state::text, 'UTF8')
  );
  v_upgrade_result := public.tend_restore_account_backup_upgrade(
    v_v65_label_id,
    v_before_revision,
    1,
    v_v65_hash,
    v_upgrade_request_id,
    v_upgraded_state
  );

  select state, revision
    into strict v_after_state, v_after_revision
    from public.tend_user_state
   where user_id = v_user_id;
  if v_after_revision <> v_before_revision + 1
    or v_after_state is distinct from v_upgraded_state
    or v_upgrade_result ->> 'upgradeApplied' <> 'true'
    or v_upgrade_result ->> 'restoredRevision' <> v_after_revision::text
    or v_after_state #>> '{tend2AuthenticatedEnvelope,schemaVersion}' <> '68'
    or pg_catalog.jsonb_array_length(
      v_after_state #> '{tend2AuthenticatedEnvelope,data,savedRhythms,0,snoozePeriods}'
    ) <> 0
    or pg_catalog.jsonb_array_length(
      v_after_state #> '{tend2AuthenticatedEnvelope,data,planningSettings}'
    ) <> 0
    or pg_catalog.jsonb_array_length(
      v_after_state #> '{tend2AuthenticatedEnvelope,data,planningPlans}'
    ) <> 0
    or v_after_state -> 'classicField' is distinct from
      v_v65_source_state -> 'classicField'
    or v_after_state -> 'unrelatedRecords' is distinct from
      v_v65_source_state -> 'unrelatedRecords' then
    raise exception 'Explicit v65 upgrade restore did not preserve source fields and initialize newer fields safely';
  end if;

  if (
    select payload.payload_hash
      from private.tend_backup_labels label
      join private.tend_backup_payloads payload
        on payload.user_id = label.user_id
       and payload.payload_hash = label.payload_hash
     where label.id = v_v65_label_id
  ) is distinct from v_v65_hash
    or public.tend_preview_account_backup(v_v65_label_id) -> 'sourceState'
       is distinct from v_v65_source_state then
    raise exception 'Explicit upgrade restore modified the original v65 backup';
  end if;

  v_upgrade_retry := public.tend_restore_account_backup_upgrade(
    v_v65_label_id,
    v_before_revision,
    1,
    v_v65_hash,
    v_upgrade_request_id,
    v_upgraded_state
  );
  if v_upgrade_retry is distinct from v_upgrade_result then
    raise exception 'Idempotent upgrade restore returned a different result';
  end if;
  v_expected_rejection := false;
  begin
    perform public.tend_restore_account_backup_upgrade(
      v_v65_label_id,
      v_before_revision,
      1,
      v_v65_hash,
      v_upgrade_request_id,
      v_upgraded_state || pg_catalog.jsonb_build_object('different', true)
    );
  exception when sqlstate '22023' then
    v_expected_rejection := sqlerrm = 'Restore request identifier was already used';
  end;
  if not v_expected_rejection then
    raise exception 'Upgrade restore request reuse with different state was not rejected';
  end if;

  v_current_revision := v_before_revision + 1;
  for v_older_backup in
    select * from (values
      (66, v_v66_label_id, v_v66_hash, 3::bigint,
       'd8000000-0000-4000-8000-000000000075'::uuid),
      (67, v_v67_label_id, v_v67_hash, 5::bigint,
       'd8000000-0000-4000-8000-000000000076'::uuid)
    ) as backups(schema_version, label_id, payload_hash, source_revision, request_id)
  loop
    select public.tend_preview_account_backup(v_older_backup.label_id) -> 'sourceState'
      into strict v_older_source_state;
    v_older_envelope := v_older_source_state -> 'tend2AuthenticatedEnvelope';
    v_older_data := v_older_envelope -> 'data';
    select coalesce(
        pg_catalog.jsonb_agg(
          rhythm.value || pg_catalog.jsonb_build_object(
            'snoozePeriods',
            coalesce(rhythm.value -> 'snoozePeriods', '[]'::jsonb)
          )
          order by rhythm.ordinality
        ),
        '[]'::jsonb
      )
      into v_older_rhythms
      from pg_catalog.jsonb_array_elements(v_older_data -> 'savedRhythms')
        with ordinality as rhythm(value, ordinality);
    v_older_data := v_older_data || pg_catalog.jsonb_build_object(
      'savedRhythms', v_older_rhythms,
      'planningSettings', '[]'::jsonb,
      'planningPlans', '[]'::jsonb
    );
    v_older_upgraded_state := (v_older_source_state - 'tend2AuthenticatedEnvelope')
      || pg_catalog.jsonb_build_object(
        'tend2AuthenticatedEnvelope',
        pg_catalog.jsonb_build_object(
          'format', 'tend.synthetic-preview',
          'schemaVersion', 68,
          'data', v_older_data
        )
      );
    v_older_upgrade_result := public.tend_restore_account_backup_upgrade(
      v_older_backup.label_id,
      v_current_revision,
      v_older_backup.source_revision,
      v_older_backup.payload_hash,
      v_older_backup.request_id,
      v_older_upgraded_state
    );
    v_older_revision := v_current_revision + 1;
    select state, revision
      into strict v_after_state, v_after_revision
      from public.tend_user_state
     where user_id = v_user_id;
    if v_after_revision <> v_older_revision
      or v_after_state is distinct from v_older_upgraded_state
      or v_older_upgrade_result ->> 'upgradeApplied' <> 'true'
      or v_after_state #>> '{tend2AuthenticatedEnvelope,schemaVersion}' <> '68'
      or v_after_state -> 'classicField' is distinct from
        v_older_source_state -> 'classicField'
      or v_after_state -> 'unrelatedRecords' is distinct from
        v_older_source_state -> 'unrelatedRecords'
      or (v_older_backup.schema_version = 67
        and v_after_state #> '{tend2AuthenticatedEnvelope,data,savedRhythms,0,snoozePeriods}'
          is distinct from
            v_older_source_state #> '{tend2AuthenticatedEnvelope,data,savedRhythms,0,snoozePeriods}') then
      raise exception 'Explicit v% upgrade restore lost source data or revision state',
        v_older_backup.schema_version;
    end if;
    v_current_revision := v_older_revision;
  end loop;

  select state, revision, updated_at
    into strict v_before_state, v_before_revision, v_before_updated_at
    from public.tend_user_state
   where user_id = v_user_id;
  select count(*) into v_before_label_count
    from private.tend_backup_labels where user_id = v_user_id;
  select count(*) into v_before_source_count
    from private.tend_backup_source_versions where user_id = v_user_id;
  select count(*) into v_before_payload_count
    from private.tend_backup_payloads where user_id = v_user_id;

  v_expected_rejection := false;
  begin
    perform public.tend_restore_account_backup(
      v_v68_label_id,
      v_before_revision - 1,
      7,
      v_v68_hash,
      'd8000000-0000-4000-8000-000000000070'
    );
  exception when sqlstate '40001' then
    v_expected_rejection := sqlerrm = 'Stale account revision';
  end;
  if not v_expected_rejection then
    raise exception 'Stale restore revision was not rejected atomically';
  end if;

  v_expected_rejection := false;
  begin
    perform public.tend_save_user_state(
      pg_catalog.jsonb_build_object(
        'tend2AuthenticatedEnvelope',
        pg_catalog.jsonb_build_object(
          'format', 'tend.synthetic-preview',
          'schemaVersion', 69,
          'data', '{}'::jsonb
        )
      ),
      v_before_revision,
      1
    );
  exception when sqlstate 'P0001' then
    v_expected_rejection := sqlerrm like 'TEND_COMPATIBILITY:%';
  end;
  if not v_expected_rejection then
    raise exception 'A future schema save was not rejected with a compatibility error';
  end if;

  v_expected_rejection := false;
  begin
    perform public.tend_save_user_state(
      pg_catalog.jsonb_build_object(
        'tend2AuthenticatedEnvelope',
        (v_envelopes -> '68') || pg_catalog.jsonb_build_object('unexpected', true)
      ),
      v_before_revision,
      1
    );
  exception when sqlstate 'P0001' then
    v_expected_rejection := sqlerrm like 'TEND_COMPATIBILITY:%';
  end;
  if not v_expected_rejection then
    raise exception 'A malformed envelope save was not rejected';
  end if;

  begin
    perform private.tend_backup_capture_source(
      v_user_id,
      100,
      1,
      pg_catalog.clock_timestamp(),
      'UTC',
      pg_catalog.jsonb_build_object(
        'tend2AuthenticatedEnvelope',
        pg_catalog.jsonb_build_object(
          'format', 'tend.synthetic-preview',
          'schemaVersion', 69,
          'data', '{}'::jsonb
        )
      )
    );
    raise exception 'Future envelope was accepted by backup capture';
  exception when sqlstate '22023' then
    get stacked diagnostics v_error = message_text;
    if v_error <> 'Unsupported or incomplete backup source envelope' then
      raise;
    end if;
  end;
end;
$backup_v68_roundtrip$;

do $backup_v68_invalid_preview$
declare
  v_user_id constant uuid := '88000000-0000-4000-8000-000000000008';
  v_document jsonb;
  v_hash text;
  v_label_id uuid;
  v_error text;
  v_rejected boolean := false;
begin
  perform pg_catalog.set_config('request.jwt.claim.sub', v_user_id::text, true);
  v_document := pg_catalog.jsonb_build_object(
    'tend2AuthenticatedEnvelope',
    pg_catalog.jsonb_build_object(
      'format', 'tend.synthetic-preview',
      'schemaVersion', 69,
      'data', '{}'::jsonb
    )
  );
  v_hash := private.tend_backup_sha256(
    pg_catalog.convert_to(v_document::text, 'UTF8')
  );

  begin
    insert into private.tend_backup_payloads (
      user_id, payload_hash, archive_format_version, source_schema_version,
      document, document_bytes
    )
    values (
      v_user_id, v_hash, 1, 69, v_document,
      pg_catalog.octet_length(pg_catalog.convert_to(v_document::text, 'UTF8'))
    );
    insert into private.tend_backup_source_versions (
      user_id, revision, source_schema_version, saved_at, time_zone, payload_hash
    )
    values (
      v_user_id, 99, 1, pg_catalog.clock_timestamp(), 'UTC', v_hash
    );
    insert into private.tend_backup_labels (
      user_id, kind, local_date, time_zone, boundary_at, source_revision,
      payload_hash, status, protected
    )
    values (
      v_user_id, 'daily', current_date + 99, 'UTC', pg_catalog.clock_timestamp(),
      99, v_hash, 'ready', false
    )
    returning id into v_label_id;

    perform public.tend_preview_account_backup(v_label_id);
  exception when sqlstate '0A000' then
    get stacked diagnostics v_error = message_text;
    v_rejected := v_error like 'TEND_COMPATIBILITY:%';
  end;
  if not v_rejected then
    raise exception 'Backup preview accepted a future envelope or returned no compatibility error';
  end if;
  if exists (
    select 1
      from private.tend_backup_payloads
     where user_id = v_user_id and payload_hash = v_hash
  ) then
    raise exception 'Rejected preview fixture was not rolled back with its validation failure';
  end if;
end;
$backup_v68_invalid_preview$;

create function private.tend_test_fail_backup_restore()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.user_id = '88000000-0000-4000-8000-000000000008'::uuid
    and new.revision = 12 then
    raise exception using
      errcode = 'P0001',
      message = 'injected-backup-restore-interruption';
  end if;
  return new;
end;
$$;
create trigger tend_test_fail_backup_restore
before update on public.tend_user_state
for each row execute function private.tend_test_fail_backup_restore();

do $backup_v68_interrupted_restore$
declare
  v_user_id constant uuid := '88000000-0000-4000-8000-000000000008';
  v_label_id uuid;
  v_hash text;
  v_source_state jsonb;
  v_source_envelope jsonb;
  v_source_data jsonb;
  v_source_rhythms jsonb;
  v_upgraded_state jsonb;
  v_before_state jsonb;
  v_before_revision bigint;
  v_before_updated_at timestamptz;
  v_before_safety_count bigint;
  v_after_state jsonb;
  v_after_revision bigint;
  v_after_updated_at timestamptz;
  v_after_safety_count bigint;
  v_interrupted boolean := false;
begin
  perform pg_catalog.set_config('request.jwt.claim.sub', v_user_id::text, true);
  select label.id, label.payload_hash
    into strict v_label_id, v_hash
    from private.tend_backup_labels label
   where label.user_id = v_user_id
     and label.kind = 'daily'
     and label.source_revision = 1;
  select public.tend_preview_account_backup(v_label_id) -> 'sourceState'
    into strict v_source_state;
  v_source_envelope := v_source_state -> 'tend2AuthenticatedEnvelope';
  v_source_data := v_source_envelope -> 'data';
  select coalesce(
      pg_catalog.jsonb_agg(
        rhythm.value || pg_catalog.jsonb_build_object(
          'snoozePeriods',
          coalesce(rhythm.value -> 'snoozePeriods', '[]'::jsonb)
        )
        order by rhythm.ordinality
      ),
      '[]'::jsonb
    )
    into v_source_rhythms
    from pg_catalog.jsonb_array_elements(v_source_data -> 'savedRhythms')
      with ordinality as rhythm(value, ordinality);
  v_source_data := v_source_data || pg_catalog.jsonb_build_object(
    'savedRhythms', v_source_rhythms,
    'planningSettings', '[]'::jsonb,
    'planningPlans', '[]'::jsonb
  );
  v_upgraded_state := (v_source_state - 'tend2AuthenticatedEnvelope')
    || pg_catalog.jsonb_build_object(
      'tend2AuthenticatedEnvelope',
      pg_catalog.jsonb_build_object(
        'format', 'tend.synthetic-preview',
        'schemaVersion', 68,
        'data', v_source_data
      )
    );
  select state, revision, updated_at
    into strict v_before_state, v_before_revision, v_before_updated_at
    from public.tend_user_state
   where user_id = v_user_id;
  select count(*) into v_before_safety_count
    from private.tend_backup_labels
   where user_id = v_user_id and kind = 'pre-restore' and protected;

  begin
    perform public.tend_restore_account_backup_upgrade(
      v_label_id,
      v_before_revision,
      1,
      v_hash,
      'd8000000-0000-4000-8000-000000000074',
      v_upgraded_state
    );
  exception when sqlstate 'P0001' then
    v_interrupted := sqlerrm = 'injected-backup-restore-interruption';
  end;
  if not v_interrupted then
    raise exception 'Injected restore interruption was not reached';
  end if;

  select state, revision, updated_at
    into strict v_after_state, v_after_revision, v_after_updated_at
    from public.tend_user_state
   where user_id = v_user_id;
  select count(*) into v_after_safety_count
    from private.tend_backup_labels
   where user_id = v_user_id and kind = 'pre-restore' and protected;
  if v_after_state is distinct from v_before_state
    or v_after_revision is distinct from v_before_revision
    or v_after_updated_at is distinct from v_before_updated_at
    or v_after_safety_count is distinct from v_before_safety_count then
    raise exception 'Interrupted restore changed canonical state or protected recovery copies';
  end if;
end;
$backup_v68_interrupted_restore$;

drop trigger tend_test_fail_backup_restore on public.tend_user_state;
drop function private.tend_test_fail_backup_restore();

select 'v65-v68 capture, validation, restore, older-client protection, and interrupted-restore checks passed' as result;
