\set ON_ERROR_STOP on

create function pg_temp.tend_test_restore_account_backup(
  p_label_id uuid,
  p_expected_revision bigint,
  p_request_id uuid,
  p_expected_payload_hash text default null
)
returns jsonb
language sql
set search_path = ''
as $$
  select public.tend_restore_account_backup(
    p_label_id,
    p_expected_revision,
    coalesce((
      select label.source_revision
        from private.tend_backup_labels label
       where label.id = p_label_id
         and label.user_id = private.tend_backup_request_user_id()
    ), 1),
    coalesce(p_expected_payload_hash, (
      select label.payload_hash
        from private.tend_backup_labels label
       where label.id = p_label_id
         and label.user_id = private.tend_backup_request_user_id()
    ), pg_catalog.repeat('0', 64)),
    p_request_id
  );
$$;

do $$
declare
  v_user_id constant uuid := 'a0000000-0000-4000-8000-000000000010';
  v_other_user_id constant uuid := 'a0000000-0000-4000-8000-000000000011';
  v_request_id constant uuid := 'd0000000-0000-4000-8000-000000000004';
  v_other_request_id constant uuid := 'd0000000-0000-4000-8000-000000000005';
  v_second_request_id constant uuid := 'd0000000-0000-4000-8000-000000000006';
  v_third_request_id constant uuid := 'd0000000-0000-4000-8000-000000000007';
  v_rotation_failure_request_id constant uuid := 'd0000000-0000-4000-8000-000000000008';
  v_historical_state jsonb;
  v_current_state jsonb;
  v_current_account_state jsonb;
  v_current_revision bigint;
  v_historical_label_id uuid;
  v_safety_label_id uuid;
  v_second_safety_label_id uuid;
  v_third_safety_label_id uuid;
  v_safety_payload_hash text;
  v_payload_hash text;
  v_current_payload_hash text;
  v_result jsonb;
  v_second_result jsonb;
  v_third_result jsonb;
  v_retry_result jsonb;
  v_error_code text;
  v_error_message text;
  v_gap_count bigint;
begin
  if has_function_privilege(
    'anon',
    'public.tend_restore_account_backup(uuid,bigint,bigint,text,uuid)',
    'execute'
  ) or not has_function_privilege(
    'authenticated',
    'public.tend_restore_account_backup(uuid,bigint,bigint,text,uuid)',
    'execute'
  ) then
    raise exception 'Restore RPC must be granted only to authenticated users';
  end if;

  insert into auth.users (id, email)
  values
    (v_user_id, 'restore-a@example.test'),
    (v_other_user_id, 'restore-b@example.test');

  update private.tend_backup_capacity set enabled = true where singleton;
  perform set_config('request.jwt.claim.sub', v_user_id::text, true);
  perform public.tend_initialize_account_backups('UTC');

  v_historical_state := jsonb_build_object(
    'tend2AuthenticatedEnvelope',
    current_setting('tend.test.backup_preview_envelope')::jsonb,
    'restoreMarker',
    'historical',
    'unknownField',
    jsonb_build_object('preserve', true),
    'syntheticPhoto',
    jsonb_build_object('photoDataUrl', 'data:image/jpeg;base64,/9j/2Q==')
  );
  insert into public.tend_user_state (
    user_id, state, schema_version, revision, updated_at
  )
  values (v_user_id, v_historical_state, 1, 1, clock_timestamp());

  select payload_hash
    into strict v_payload_hash
    from private.tend_backup_source_versions
   where user_id = v_user_id and revision = 1;
  insert into private.tend_backup_labels (
    user_id, kind, local_date, block_id, time_zone, boundary_at,
    source_revision, payload_hash, status, protected
  )
  values (
    v_user_id, 'daily', current_date, null, 'UTC', clock_timestamp(),
    1, v_payload_hash, 'ready', false
  )
  returning id into v_historical_label_id;

  v_current_state := jsonb_set(v_historical_state, '{restoreMarker}', '"current"'::jsonb);
  -- Exercise protected checkpoint recovery across both supported document versions.
  v_current_state := jsonb_set(v_current_state, '{tend2AuthenticatedEnvelope,schemaVersion}',
    to_jsonb(case (v_historical_state #>> '{tend2AuthenticatedEnvelope,schemaVersion}')::integer
      when 65 then 66 else 65 end));
  update public.tend_user_state
     set state = v_current_state,
         revision = 2,
         updated_at = clock_timestamp()
   where user_id = v_user_id;

  insert into public.tend_user_state (
    user_id, state, schema_version, revision, updated_at
  )
  values (
    v_other_user_id,
    jsonb_build_object(
      'tend2AuthenticatedEnvelope',
      current_setting('tend.test.backup_preview_envelope')::jsonb
    ),
    1,
    1,
    clock_timestamp()
  );
  perform set_config('request.jwt.claim.sub', v_other_user_id::text, true);
  perform public.tend_initialize_account_backups('UTC');

  perform set_config('request.jwt.claim.sub', v_user_id::text, true);
  v_result := public.tend_preview_account_backup(v_historical_label_id);
  if v_result ->> 'sourceRevision' <> '1'
    or v_result ->> 'sourcePayloadHash' <> v_payload_hash
    or (select revision from public.tend_user_state where user_id = v_user_id) <> 2
    or exists (
      select 1 from private.tend_backup_labels
       where user_id = v_user_id and kind = 'pre-restore'
    ) then
    raise exception 'Read-only checkpoint preview changed account state or created a safety copy';
  end if;

  v_error_code := null;
  begin
    update private.tend_backup_labels
       set source_revision = 2,
           payload_hash = (
             select source.payload_hash
               from private.tend_backup_source_versions source
              where source.user_id = v_user_id and source.revision = 2
           )
     where id = v_historical_label_id;
    perform public.tend_restore_account_backup(
      v_historical_label_id, 2, 1, v_payload_hash, v_other_request_id
    );
    v_error_code := 'unexpected-success';
  exception when sqlstate 'P0002' then
    v_error_code := 'P0002';
  end;
  if v_error_code <> 'P0002'
    or (select revision from public.tend_user_state where user_id = v_user_id) <> 2
    or (select source_revision from private.tend_backup_labels
         where id = v_historical_label_id) <> 1 then
    raise exception 'A checkpoint changed after review was not rejected with full rollback';
  end if;

  select payload_hash
    into strict v_current_payload_hash
    from private.tend_backup_source_versions
   where user_id = v_user_id and revision = 2;
  v_error_code := null;
  begin
    update private.tend_backup_labels
       set payload_hash = v_current_payload_hash
     where id = v_historical_label_id;
    perform public.tend_restore_account_backup(
      v_historical_label_id, 2, 1, v_payload_hash, v_other_request_id
    );
    v_error_code := 'unexpected-success';
  exception when sqlstate 'P0002' then
    v_error_code := 'P0002';
  end;
  if v_error_code <> 'P0002'
    or (select revision from public.tend_user_state where user_id = v_user_id) <> 2
    or (select payload_hash from private.tend_backup_labels
         where id = v_historical_label_id) <> v_payload_hash then
    raise exception 'A checkpoint payload changed without a revision change and was not rejected';
  end if;

  v_error_code := null;
  begin
    perform pg_temp.tend_test_restore_account_backup(
      'e0000000-0000-4000-8000-000000000006', 2, v_other_request_id
    );
    v_error_code := 'unexpected-success';
  exception when sqlstate 'P0002' then
    v_error_code := 'P0002';
  end;
  if v_error_code <> 'P0002'
    or (select revision from public.tend_user_state where user_id = v_user_id) <> 2 then
    raise exception 'A missing checkpoint was not rejected without changing account state';
  end if;

  perform set_config('request.jwt.claim.sub', v_other_user_id::text, true);
  v_error_code := null;
  begin
    perform pg_temp.tend_test_restore_account_backup(
      v_historical_label_id, 1, v_other_request_id
    );
    v_error_code := 'unexpected-success';
  exception when sqlstate 'P0002' then
    v_error_code := 'P0002';
  end;
  if v_error_code <> 'P0002'
    or (select revision from public.tend_user_state where user_id = v_other_user_id) <> 1 then
    raise exception 'Cross-account checkpoint access was not rejected';
  end if;
  perform set_config('request.jwt.claim.sub', v_user_id::text, true);

  v_error_code := null;
  begin
    perform pg_temp.tend_test_restore_account_backup(
      'e0000000-0000-4000-8000-000000000006', 2, v_other_request_id
    );
    v_error_code := 'unexpected-success';
  exception when sqlstate 'P0002' then
    v_error_code := 'P0002';
  end;
  if v_error_code <> 'P0002' then
    raise exception 'A missing checkpoint identifier was not rejected';
  end if;

  v_error_code := null;
  begin
    update private.tend_backup_labels
       set source_revision = null,
           payload_hash = null,
           status = 'unavailable',
           unavailable_reason = 'synthetic-unavailable'
     where id = v_historical_label_id;
    perform pg_temp.tend_test_restore_account_backup(
      v_historical_label_id, 2, v_other_request_id
    );
    v_error_code := 'unexpected-success';
  exception when sqlstate 'P0002' then
    v_error_code := 'P0002';
  end;
  if v_error_code <> 'P0002'
    or (select status from private.tend_backup_labels where id = v_historical_label_id) <> 'ready' then
    raise exception 'An unavailable checkpoint was not rejected or its label was not restored by rollback';
  end if;

  v_error_code := null;
  begin
    perform pg_temp.tend_test_restore_account_backup(
      v_historical_label_id, 1, v_other_request_id
    );
    v_error_code := 'unexpected-success';
  exception when sqlstate '40001' then
    v_error_code := '40001';
  end;
  if v_error_code <> '40001'
    or (select revision from public.tend_user_state where user_id = v_user_id) <> 2 then
    raise exception 'A stale current-account revision was not rejected';
  end if;

  select document
    into strict v_current_account_state
    from private.tend_backup_payloads
   where user_id = v_user_id and payload_hash = v_payload_hash;
  v_error_code := null;
  begin
    update private.tend_backup_payloads
       set document = jsonb_set(document, '{tampered}', 'true'::jsonb)
     where user_id = v_user_id and payload_hash = v_payload_hash;
    perform pg_temp.tend_test_restore_account_backup(
      v_historical_label_id, 2, v_other_request_id
    );
    v_error_code := 'unexpected-success';
  exception when sqlstate '22000' then
    v_error_code := '22000';
  end;
  if v_error_code <> '22000'
    or (select revision from public.tend_user_state where user_id = v_user_id) <> 2
    or exists (
      select 1 from private.tend_backup_labels
       where user_id = v_user_id and kind = 'pre-restore'
    ) then
    raise exception 'A corrupted archive was not rejected with full rollback';
  end if;

  select payload_hash
    into strict v_current_payload_hash
    from private.tend_backup_source_versions
   where user_id = v_user_id and revision = 2;
  delete from private.tend_backup_source_versions
   where user_id = v_user_id and revision = 2;
  delete from private.tend_backup_payloads
   where user_id = v_user_id and payload_hash = v_current_payload_hash;
  insert into private.tend_backup_capture_gaps (
    user_id, revision, failed_at, error_code
  )
  values (v_user_id, 2, clock_timestamp(), 'restore-test-historical-gap');
  select count(*) into v_gap_count
    from private.tend_backup_capture_gaps
   where user_id = v_user_id and resolved_at is null;

  update private.tend_backup_capacity
     set maximum_account_bytes = 1
   where singleton;
  v_error_code := null;
  begin
    perform pg_temp.tend_test_restore_account_backup(
      v_historical_label_id, 2, v_request_id
    );
    v_error_code := 'unexpected-success';
  exception when sqlstate '54000' then
    v_error_code := '54000';
  end;
  update private.tend_backup_capacity
     set maximum_account_bytes = 33554432
   where singleton;
  if v_error_code <> '54000'
    or (select revision from public.tend_user_state where user_id = v_user_id) <> 2
    or exists (
      select 1 from private.tend_backup_labels
       where user_id = v_user_id and kind = 'pre-restore'
    ) then
    raise exception 'A safety-copy capacity failure did not leave the account unchanged';
  end if;

  create function public.tend_test_reject_restore_update()
  returns trigger
  language plpgsql
  set search_path = ''
  as $test$
  begin
    if new.user_id = 'a0000000-0000-4000-8000-000000000010'
      and new.revision = 3 then
      raise exception 'synthetic restore replacement failure' using errcode = 'P0002';
    end if;
    return new;
  end;
  $test$;
  create trigger tend_test_reject_restore_update
    before update of state, schema_version, revision, updated_at
    on public.tend_user_state
    for each row execute function public.tend_test_reject_restore_update();

  v_error_code := null;
  begin
    perform pg_temp.tend_test_restore_account_backup(
      v_historical_label_id, 2, v_request_id
    );
    v_error_code := 'unexpected-success';
  exception when sqlstate 'P0002' then
    get stacked diagnostics v_error_message = message_text;
    if v_error_message = 'synthetic restore replacement failure' then
      v_error_code := 'injected-failure';
    else
      v_error_code := 'unexpected-p0002';
    end if;
  end;
  drop trigger tend_test_reject_restore_update on public.tend_user_state;
  drop function public.tend_test_reject_restore_update();
  if v_error_code <> 'injected-failure'
    or (select revision from public.tend_user_state where user_id = v_user_id) <> 2
    or exists (
      select 1 from private.tend_backup_labels
       where user_id = v_user_id and kind = 'pre-restore'
    )
    or exists (
      select 1 from private.tend_backup_source_versions
       where user_id = v_user_id and revision = 2
    ) then
    raise exception 'A failure after safety-copy creation did not roll back all writes';
  end if;

  v_result := pg_temp.tend_test_restore_account_backup(
    v_historical_label_id, 2, v_request_id
  );
  if v_result ->> 'requestId' <> v_request_id::text
    or (v_result ->> 'sourceRevision')::bigint <> 1
    or (v_result ->> 'restoredRevision')::bigint <> 3 then
    raise exception 'Restore did not advance revision monotonically from the selected historical revision';
  end if;

  select state, revision
    into strict v_current_account_state, v_current_revision
    from public.tend_user_state
   where user_id = v_user_id;
  if v_current_revision <> 3
    or v_current_account_state <> v_historical_state
    or v_current_account_state ->> 'restoreMarker' <> 'historical'
    or v_current_account_state -> 'unknownField' <> jsonb_build_object('preserve', true)
    or v_current_account_state #>> '{syntheticPhoto,photoDataUrl}'
      <> 'data:image/jpeg;base64,/9j/2Q==' then
    raise exception 'Restore did not preserve the full document, unknown fields, and photo';
  end if;

  select id
    into strict v_safety_label_id
    from private.tend_backup_labels
   where user_id = v_user_id
     and kind = 'pre-restore'
     and protected
     and restore_request_id = v_request_id
     and restore_source_label_id = v_historical_label_id
     and restore_source_revision = 1
     and restore_expected_revision = 2
     and restored_revision = 3;
  if (select count(*) from private.tend_backup_labels
       where user_id = v_user_id and kind = 'pre-restore' and protected) <> 1
    or (select document from private.tend_backup_payloads payload
         join private.tend_backup_labels label
           on label.user_id = payload.user_id
          and label.payload_hash = payload.payload_hash
        where label.id = v_safety_label_id)
       is distinct from (
         select private.tend_backup_externalize_json(v_user_id, v_current_state)
       ) then
    raise exception 'The protected safety copy does not match the pre-restore account document';
  end if;

  v_retry_result := pg_temp.tend_test_restore_account_backup(
    v_historical_label_id, 2, v_request_id
  );
  if v_retry_result is distinct from v_result
    or (select revision from public.tend_user_state where user_id = v_user_id) <> 3
    or (select count(*) from private.tend_backup_labels
         where user_id = v_user_id and kind = 'pre-restore' and protected) <> 1 then
    raise exception 'An idempotent retry created another restore or safety copy';
  end if;

  select payload_hash
    into strict v_safety_payload_hash
    from private.tend_backup_labels
   where id = v_safety_label_id and user_id = v_user_id;
  v_second_result := pg_temp.tend_test_restore_account_backup(
    v_safety_label_id, 3, v_second_request_id
  );
  if v_second_result ->> 'sourceRevision' <> '2'
    or v_second_result ->> 'restoredRevision' <> '4'
    or (select count(*) from private.tend_backup_labels
         where user_id = v_user_id and kind = 'pre-restore' and protected) <> 2 then
    raise exception 'Restore from a protected safety copy did not create a second retained copy';
  end if;

  select id
    into strict v_second_safety_label_id
    from private.tend_backup_labels
   where user_id = v_user_id
     and kind = 'pre-restore'
     and protected
     and restore_request_id = v_second_request_id;

  v_third_result := pg_temp.tend_test_restore_account_backup(
    v_safety_label_id, 4, v_third_request_id
  );
  if v_third_result ->> 'sourceRevision' <> '2'
    or v_third_result ->> 'restoredRevision' <> '5'
    or (select count(*) from private.tend_backup_labels
         where user_id = v_user_id and kind = 'pre-restore' and protected) <> 2
    or (select status from private.tend_backup_labels where id = v_safety_label_id) <> 'unavailable'
    or (select protected from private.tend_backup_labels where id = v_safety_label_id)
    or (select unavailable_reason from private.tend_backup_labels where id = v_safety_label_id)
       <> 'retention-rotation' then
    raise exception 'The oldest selected safety copy was not rotated after successful replacement';
  end if;

  select id
    into strict v_third_safety_label_id
    from private.tend_backup_labels
   where user_id = v_user_id
     and kind = 'pre-restore'
     and protected
     and restore_request_id = v_third_request_id;
  if (select restore_source_label_id
        from private.tend_backup_labels where id = v_third_safety_label_id)
       <> v_safety_label_id
    or (select restore_source_revision
          from private.tend_backup_labels where id = v_third_safety_label_id) <> 2
    or (select protected from private.tend_backup_labels
         where id = v_second_safety_label_id) is not true then
    raise exception 'Safety-copy rotation lost source lineage or rotated a newer eligible copy';
  end if;

  v_retry_result := pg_temp.tend_test_restore_account_backup(
    v_historical_label_id, 2, v_request_id
  );
  if v_retry_result is distinct from v_result
    or (select revision from public.tend_user_state where user_id = v_user_id) <> 5 then
    raise exception 'A repeated restore retry changed state after its safety label was rotated';
  end if;

  create function public.tend_test_reject_safety_rotation()
  returns trigger
  language plpgsql
  set search_path = ''
  as $test$
  begin
    if old.user_id = 'a0000000-0000-4000-8000-000000000010'
      and old.protected
      and new.unavailable_reason = 'retention-rotation' then
      raise exception 'synthetic safety-copy rotation failure' using errcode = 'P0002';
    end if;
    return new;
  end;
  $test$;
  create trigger tend_test_reject_safety_rotation
    before update of source_revision, payload_hash, status, unavailable_reason, protected
    on private.tend_backup_labels
    for each row execute function public.tend_test_reject_safety_rotation();

  v_error_code := null;
  begin
    perform pg_temp.tend_test_restore_account_backup(
      v_second_safety_label_id, 5, v_rotation_failure_request_id
    );
    v_error_code := 'unexpected-success';
  exception when sqlstate 'P0002' then
    get stacked diagnostics v_error_message = message_text;
    if v_error_message = 'synthetic safety-copy rotation failure' then
      v_error_code := 'injected-rotation-failure';
    else
      v_error_code := 'unexpected-p0002';
    end if;
  end;
  drop trigger tend_test_reject_safety_rotation on private.tend_backup_labels;
  drop function public.tend_test_reject_safety_rotation();
  if v_error_code <> 'injected-rotation-failure'
    or (select revision from public.tend_user_state where user_id = v_user_id) <> 5
    or (select count(*) from private.tend_backup_labels
         where user_id = v_user_id and kind = 'pre-restore' and protected) <> 2
    or (select status from private.tend_backup_labels where id = v_second_safety_label_id) <> 'ready'
    or (select status from private.tend_backup_labels where id = v_third_safety_label_id) <> 'ready'
    or exists (
      select 1 from private.tend_backup_labels
       where user_id = v_user_id
         and restore_request_id = v_rotation_failure_request_id
    ) then
    raise exception 'A failure during rotation did not roll back canonical state and protected copies';
  end if;

  v_error_code := null;
  begin
    perform public.tend_save_user_state(v_current_state, 4, 1);
    v_error_code := 'unexpected-success';
  exception when sqlstate '40001' then
    v_error_code := 'stale-device-write';
  end;
  if v_error_code <> 'stale-device-write'
    or (select revision from public.tend_user_state where user_id = v_user_id) <> 5
    or (select state from public.tend_user_state where user_id = v_user_id) <> v_current_state then
    raise exception 'A stale device write overwrote restored account state';
  end if;

  if (select count(*) from private.tend_backup_capture_gaps
       where user_id = v_user_id and resolved_at is null) <> v_gap_count
    or not exists (
      select 1 from private.tend_backup_capture_gaps
       where user_id = v_user_id
         and revision = 2
         and error_code = 'restore-test-historical-gap'
         and resolved_at is null
    ) then
    raise exception 'Restore resolved or removed the documented historical capture gap';
  end if;

  v_result := public.tend_list_account_backups();
  if not exists (
    select 1
      from pg_catalog.jsonb_array_elements(v_result -> 'labels') label
     where label ->> 'id' = v_third_safety_label_id::text
       and label ->> 'kind' = 'pre-restore'
       and label ->> 'protected' = 'true'
       and label ->> 'restoreRequestId' = v_third_request_id::text
       and label ->> 'restoreSourceLabelId' = v_safety_label_id::text
  ) or not exists (
    select 1
      from pg_catalog.jsonb_array_elements(v_result -> 'labels') label
     where label ->> 'id' = v_safety_label_id::text
       and label ->> 'kind' = 'pre-restore'
       and label ->> 'protected' = 'false'
       and label ->> 'status' = 'unavailable'
       and label ->> 'unavailableReason' = 'retention-rotation'
  ) then
    raise exception 'Backup history omitted the rotated safety-copy lineage';
  end if;
end;
$$;
