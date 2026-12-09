\set ON_ERROR_STOP on

create function pg_temp.protected_restore_state(
  p_envelope jsonb,
  p_seed integer,
  p_payload_size integer,
  p_photo text
)
returns jsonb
language sql
immutable
as $$
  select pg_catalog.jsonb_build_object(
    'tend2AuthenticatedEnvelope',
    pg_catalog.jsonb_set(
      p_envelope,
      '{data,syntheticRestorePayload}',
      pg_catalog.to_jsonb(
        pg_catalog.lpad(p_seed::text, 8, '0')
        || pg_catalog.repeat('x', p_payload_size)
      ),
      true
    ),
    'personDetails',
    pg_catalog.jsonb_build_array(
      pg_catalog.jsonb_build_object(
        'personId', 'protected-restore-photo',
        'photoDataUrl', p_photo
      )
    )
  );
$$;

create temporary table protected_restore_stage_measurements (
  protected_count bigint not null,
  document_bytes bigint not null,
  photo_bytes bigint not null,
  backup_relation_bytes bigint not null,
  database_bytes bigint not null
) on commit preserve rows;

create function public.tend_test_measure_restore_stage()
returns trigger
language plpgsql
security definer
set search_path = ''
as $test$
begin
  if new.user_id = 'a0000000-0000-4000-8000-000000000020'
    and new.revision = 6 then
    insert into pg_temp.protected_restore_stage_measurements
    select (
        select count(*)
          from private.tend_backup_labels label
         where label.user_id = new.user_id
           and label.kind = 'pre-restore'
           and label.protected
      ),
      (
        select coalesce(sum(payload.document_bytes), 0)
          from private.tend_backup_payloads payload
         where payload.user_id = new.user_id
      ),
      (
        select coalesce(sum(asset.byte_length), 0)
          from private.tend_backup_assets asset
         where asset.user_id = new.user_id
      ),
      private.tend_backup_relation_bytes(),
      pg_catalog.pg_database_size(pg_catalog.current_database());
  end if;
  return new;
end;
$test$;

do $$
declare
  v_first_user constant uuid := 'a0000000-0000-4000-8000-000000000020';
  v_full_user constant uuid := 'a0000000-0000-4000-8000-000000000021';
  v_first_label uuid;
  v_first_safety uuid;
  v_second_safety uuid;
  v_third_safety uuid;
  v_payload_hash text;
  v_photo_bytes bytea;
  v_photo text;
  v_new_photo_bytes bytea;
  v_new_photo text;
  v_envelope jsonb := current_setting('tend.test.backup_preview_envelope')::jsonb;
  v_state_one jsonb;
  v_state_two jsonb;
  v_stage_state jsonb;
  v_current_state jsonb;
  v_account_bytes_before bigint;
  v_relation_bytes_before bigint;
  v_stage_document_bytes bigint;
  v_stage_photo_bytes bigint;
  v_stage_logical_bytes bigint;
  v_stage_relation_bytes bigint;
  v_stage_database_bytes bigint;
  v_capacity bigint;
  v_usage bigint;
  v_revision bigint;
  v_attempts integer := 0;
  v_error_code text;
  v_error_message text;
  v_existing_copies jsonb;
  v_candidate_photo_hash text;
  v_candidate_document_bytes bigint;
  v_candidate_photo_length bigint;
begin
  if (select maximum_total_bytes from private.tend_backup_capacity where singleton) <> 134217728
    or (select maximum_account_bytes from private.tend_backup_capacity where singleton) <> 33554432
    or (select maximum_database_bytes from private.tend_backup_capacity where singleton) <> 405692000
    or (select maximum_response_bytes_per_month from private.tend_backup_capacity where singleton) <> 268435456 then
    raise exception 'Protected restore tests require unchanged account, aggregate, database, and response caps';
  end if;
  update private.tend_backup_capacity set enabled = true where singleton;

  insert into auth.users (id, email)
  values
    (v_first_user, 'protected-restore-stage@example.test'),
    (v_full_user, 'protected-restore-capacity@example.test');

  v_photo_bytes := pg_catalog.decode(pg_catalog.repeat('6a', 230000), 'hex');
  v_photo := 'data:image/jpeg;base64,'
    || pg_catalog.replace(pg_catalog.encode(v_photo_bytes, 'base64'), E'\n', '');
  v_new_photo_bytes := pg_catalog.decode(pg_catalog.repeat('7b', 230000), 'hex');
  v_new_photo := 'data:image/jpeg;base64,'
    || pg_catalog.replace(pg_catalog.encode(v_new_photo_bytes, 'base64'), E'\n', '');

  perform set_config('request.jwt.claim.sub', v_first_user::text, true);
  perform public.tend_initialize_account_backups('UTC');
  v_state_one := pg_temp.protected_restore_state(v_envelope, 1, 350000, v_photo);
  insert into public.tend_user_state (
    user_id, state, schema_version, revision, updated_at
  )
  values (v_first_user, v_state_one, 1, 1, clock_timestamp());
  select payload_hash
    into strict v_payload_hash
    from private.tend_backup_source_versions
   where user_id = v_first_user and revision = 1;
  insert into private.tend_backup_labels (
    user_id, kind, local_date, block_id, time_zone, boundary_at,
    source_revision, payload_hash, status, protected
  )
  values (
    v_first_user, 'daily', current_date, null, 'UTC', clock_timestamp(),
    1, v_payload_hash, 'ready', false
  )
  returning id into v_first_label;

  v_state_two := pg_temp.protected_restore_state(v_envelope, 2, 360000, v_photo);
  update public.tend_user_state
     set state = v_state_two, revision = 2, updated_at = clock_timestamp()
   where user_id = v_first_user;
  perform pg_temp.tend_test_restore_account_backup(
    v_first_label, 2, 'd0000000-0000-4000-8000-000000000020'
  );
  select id
    into strict v_first_safety
    from private.tend_backup_labels
   where user_id = v_first_user
     and kind = 'pre-restore'
     and protected
     and restore_request_id = 'd0000000-0000-4000-8000-000000000020';

  perform pg_temp.tend_test_restore_account_backup(
    v_first_safety, 3, 'd0000000-0000-4000-8000-000000000021'
  );
  select id
    into strict v_second_safety
    from private.tend_backup_labels
   where user_id = v_first_user
     and kind = 'pre-restore'
     and protected
     and restore_request_id = 'd0000000-0000-4000-8000-000000000021';
  if (select count(*) from private.tend_backup_labels
       where user_id = v_first_user and kind = 'pre-restore' and protected) <> 2 then
    raise exception 'The staging fixture did not establish two protected recovery copies';
  end if;

  update private.tend_backup_capacity set enabled = false where singleton;
  v_stage_state := pg_temp.protected_restore_state(v_envelope, 3, 380000, v_new_photo);
  update public.tend_user_state
     set state = v_stage_state, revision = 5, updated_at = clock_timestamp()
   where user_id = v_first_user;
  update private.tend_backup_capacity set enabled = true where singleton;

  select coalesce(sum(payload.document_bytes), 0) + coalesce((
    select sum(asset.byte_length)
      from private.tend_backup_assets asset
     where asset.user_id = v_first_user
  ), 0)
    into v_account_bytes_before
    from private.tend_backup_payloads payload
   where payload.user_id = v_first_user;
  v_relation_bytes_before := private.tend_backup_relation_bytes();

  create trigger tend_test_measure_restore_stage
    before update of state, revision on public.tend_user_state
    for each row execute function public.tend_test_measure_restore_stage();
  perform pg_temp.tend_test_restore_account_backup(
    v_first_safety, 5, 'd0000000-0000-4000-8000-000000000022'
  );
  drop trigger tend_test_measure_restore_stage on public.tend_user_state;
  drop function public.tend_test_measure_restore_stage();

  select protected_count, document_bytes, photo_bytes, backup_relation_bytes, database_bytes
    into strict v_usage, v_stage_document_bytes, v_stage_photo_bytes,
      v_stage_relation_bytes, v_stage_database_bytes
    from pg_temp.protected_restore_stage_measurements;
  v_stage_logical_bytes := v_stage_document_bytes + v_stage_photo_bytes;
  select payload.document_bytes
    into strict v_candidate_document_bytes
    from private.tend_backup_labels label
    join private.tend_backup_payloads payload
      on payload.user_id = label.user_id
     and payload.payload_hash = label.payload_hash
   where label.user_id = v_first_user
     and label.restore_request_id = 'd0000000-0000-4000-8000-000000000022';
  select sum(asset.byte_length)
    into strict v_candidate_photo_length
    from private.tend_backup_labels label
    join private.tend_backup_payload_assets reference
      on reference.user_id = label.user_id
     and reference.payload_hash = label.payload_hash
    join private.tend_backup_assets asset
      on asset.user_id = reference.user_id
     and asset.sha256 = reference.asset_hash
   where label.user_id = v_first_user
     and label.restore_request_id = 'd0000000-0000-4000-8000-000000000022';

  select id
    into strict v_third_safety
    from private.tend_backup_labels
   where user_id = v_first_user
     and kind = 'pre-restore'
     and protected
     and restore_request_id = 'd0000000-0000-4000-8000-000000000022';
  if v_usage <> 3
    or v_stage_logical_bytes - v_account_bytes_before
       <> v_candidate_document_bytes + v_candidate_photo_length
    or v_candidate_photo_length <> pg_catalog.octet_length(v_new_photo_bytes)
    or v_stage_relation_bytes < v_relation_bytes_before
    or v_stage_relation_bytes > 134217728
    or v_stage_database_bytes > 405692000
    or (select count(*) from private.tend_backup_labels
         where user_id = v_first_user and kind = 'pre-restore' and protected) <> 2
    or (select protected from private.tend_backup_labels where id = v_first_safety)
    or (select unavailable_reason from private.tend_backup_labels where id = v_first_safety)
       <> 'retention-rotation'
    or (select restore_source_label_id from private.tend_backup_labels
         where id = v_third_safety) <> v_first_safety
    or (select protected from private.tend_backup_labels where id = v_second_safety) is not true then
    raise exception
      'Measured staging failed: staged copies %, logical before %, staged docs %, staged photos %, candidate docs %, candidate photos %, relations before %, relations at peak %, database at peak %',
      v_usage, v_account_bytes_before, v_stage_document_bytes, v_stage_photo_bytes,
      v_candidate_document_bytes, v_candidate_photo_length, v_relation_bytes_before,
      v_stage_relation_bytes, v_stage_database_bytes;
  end if;

  raise notice
    'Protected restore staging bytes: prior logical account %, staging logical account %, staged document bytes %, staged unique photo bytes %, new candidate document bytes %, new candidate photo bytes %, actual backup relations before %, actual backup relations with third candidate %, database bytes at peak %, retained protected copies after rotation 2',
    v_account_bytes_before, v_stage_logical_bytes, v_stage_document_bytes,
    v_stage_photo_bytes, v_candidate_document_bytes, v_candidate_photo_length,
    v_relation_bytes_before, v_stage_relation_bytes, v_stage_database_bytes;

  perform set_config('request.jwt.claim.sub', v_full_user::text, true);
  perform public.tend_initialize_account_backups('UTC');
  v_photo := 'data:image/jpeg;base64,/9j/2Q==';
  v_state_one := pg_temp.protected_restore_state(v_envelope, 1, 16, v_photo);
  insert into public.tend_user_state (
    user_id, state, schema_version, revision, updated_at
  )
  values (v_full_user, v_state_one, 1, 1, clock_timestamp());
  select payload_hash
    into strict v_payload_hash
    from private.tend_backup_source_versions
   where user_id = v_full_user and revision = 1;
  insert into private.tend_backup_labels (
    user_id, kind, local_date, block_id, time_zone, boundary_at,
    source_revision, payload_hash, status, protected
  )
  values (
    v_full_user, 'daily', current_date, null, 'UTC', clock_timestamp(),
    1, v_payload_hash, 'ready', false
  )
  returning id into v_first_label;

  select maximum_account_bytes
    into strict v_capacity
    from private.tend_backup_capacity
   where singleton;
  v_revision := 2;
  loop
    select coalesce(sum(payload.document_bytes), 0) + coalesce((
      select sum(asset.byte_length)
        from private.tend_backup_assets asset
       where asset.user_id = v_full_user
    ), 0)
      into v_usage
      from private.tend_backup_payloads payload
     where payload.user_id = v_full_user;
    exit when v_usage > v_capacity - 900000;
    v_attempts := v_attempts + 1;
    if v_attempts > 150 then
      raise exception 'The real archive-size fixture did not approach the existing account capacity';
    end if;
    v_current_state := pg_temp.protected_restore_state(
      v_envelope, v_revision::integer, 340000, v_photo
    );
    perform private.tend_backup_capture_source(
      v_full_user,
      v_revision,
      1,
      clock_timestamp() + v_revision * interval '1 second',
      'UTC',
      v_current_state
    );
    v_revision := v_revision + 1;
  end loop;

  v_new_photo_bytes := pg_catalog.decode(pg_catalog.repeat('4c', 300000), 'hex');
  v_new_photo := 'data:image/jpeg;base64,'
    || pg_catalog.replace(pg_catalog.encode(v_new_photo_bytes, 'base64'), E'\n', '');
  v_current_state := pg_temp.protected_restore_state(
    v_envelope, v_revision::integer, 800000, v_new_photo
  );
  update private.tend_backup_capacity set enabled = false where singleton;
  update public.tend_user_state
     set state = v_current_state, revision = v_revision, updated_at = clock_timestamp()
   where user_id = v_full_user;
  update private.tend_backup_capacity set enabled = true where singleton;

  select coalesce(sum(payload.document_bytes), 0) + coalesce((
    select sum(asset.byte_length)
      from private.tend_backup_assets asset
     where asset.user_id = v_full_user
  ), 0)
    into v_usage
    from private.tend_backup_payloads payload
   where payload.user_id = v_full_user;
  if v_usage <= v_capacity - 900000 or v_usage >= v_capacity then
    raise exception
      'The capacity test did not reach its intended measured account headroom: usage %, cap %',
      v_usage, v_capacity;
  end if;

  insert into private.tend_backup_labels (
    id, user_id, kind, local_date, block_id, time_zone, boundary_at,
    source_revision, payload_hash, status, protected, restore_request_id,
    restore_source_label_id, restore_source_revision, restore_source_payload_hash,
    restore_expected_revision, restored_revision, created_at
  )
  values
    (
      'e0000000-0000-4000-8000-000000000020', v_full_user, 'pre-restore',
      current_date, null, 'UTC', clock_timestamp() - interval '2 hours',
      1, v_payload_hash, 'ready', true,
      'd0000000-0000-4000-8000-000000000023',
      v_first_label, 1, v_payload_hash, 1, 2, clock_timestamp() - interval '2 hours'
    ),
    (
      'e0000000-0000-4000-8000-000000000021', v_full_user, 'pre-restore',
      current_date, null, 'UTC', clock_timestamp() - interval '1 hour',
      1, v_payload_hash, 'ready', true,
      'd0000000-0000-4000-8000-000000000024',
      v_first_label, 1, v_payload_hash, 1, 2, clock_timestamp() - interval '1 hour'
    );
  select pg_catalog.jsonb_agg(
      pg_catalog.to_jsonb(label) order by label.created_at, label.id
    )
    into v_existing_copies
    from private.tend_backup_labels label
   where label.user_id = v_full_user and label.kind = 'pre-restore';

  v_candidate_photo_hash := private.tend_backup_sha256(v_new_photo_bytes);
  v_error_code := null;
  begin
    perform pg_temp.tend_test_restore_account_backup(
      v_first_label, v_revision, 'd0000000-0000-4000-8000-000000000025'
    );
    v_error_code := 'unexpected-success';
  exception when sqlstate '54000' then
    get stacked diagnostics v_error_message = message_text;
    v_error_code := '54000';
  end;
  if v_error_code <> '54000'
    or v_error_message <> 'Backup account capacity reached'
    or (select state from public.tend_user_state where user_id = v_full_user)
       is distinct from v_current_state
    or (select revision from public.tend_user_state where user_id = v_full_user) <> v_revision
    or (select pg_catalog.jsonb_agg(
          pg_catalog.to_jsonb(label) order by label.created_at, label.id
        )
          from private.tend_backup_labels label
         where label.user_id = v_full_user and label.kind = 'pre-restore')
       is distinct from v_existing_copies
    or exists (
      select 1 from private.tend_backup_assets asset
       where asset.user_id = v_full_user and asset.sha256 = v_candidate_photo_hash
    )
    or exists (
      select 1 from private.tend_backup_source_versions
       where user_id = v_full_user and revision = v_revision
    ) then
    raise exception
      'An actual account-byte capacity refusal changed canonical data, retained copies, or staged archive assets: error %, message %, usage %, cap %',
      v_error_code, v_error_message, v_usage, v_capacity;
  end if;

  raise notice
    'Insufficient-space restore refused without changes: measured account bytes %, fixed account cap %, candidate state has 800000 synthetic payload characters plus a distinct 300000-byte photo, existing protected copies 2',
    v_usage, v_capacity;
end;
$$;

select 'protected restore retention capacity and staging assertions passed' as result;
