create function pg_temp.backup_retention_state(
  p_revision bigint,
  p_payload_seed text,
  p_photo text,
  p_blocks jsonb
)
returns jsonb
language sql
immutable
as $$
  select jsonb_build_object(
    'tend2AuthenticatedEnvelope',
    jsonb_build_object(
      'format', 'tend.synthetic-preview',
      'schemaVersion', 65,
      'data', jsonb_build_object(
        'timeBlocks', p_blocks,
        'personDetails', jsonb_build_array(
          jsonb_build_object(
            'personId', 'retention-photo',
            'photoDataUrl', p_photo
          )
        ),
        'syntheticPayload',
          lpad(p_revision::text, 6, '0') || substr(p_payload_seed, 7)
      )
    )
  );
$$;

create function pg_temp.fail_backup_source_prune()
returns trigger
language plpgsql
as $$
begin
  raise exception 'injected retention rollback probe';
end;
$$;

insert into auth.users (id, email) values
  ('d0000000-0000-4000-8000-000000000004', 'backup-retention@example.test'),
  ('e0000000-0000-4000-8000-000000000005', 'backup-capacity@example.test');

do $$
declare
  v_user_id uuid := 'd0000000-0000-4000-8000-000000000004';
  v_now timestamptz;
  v_today date;
  v_blocks jsonb;
  v_payload_seed text;
  v_photo_bytes bytea;
  v_photo text;
  v_state jsonb;
  v_revision bigint := 0;
  v_saved_at timestamptz;
  v_boundary timestamptz;
  v_protected_hash text;
  v_payload_bytes bigint;
  v_required_label_bytes bigint;
  v_orphaned_bytes bigint;
  v_before_grace bigint;
  v_after_grace bigint;
  v_transition_bytes bigint;
  v_capacity_bytes bigint;
  v_8m_capacity_bytes bigint;
  v_label_count integer;
  v_source_count integer;
  v_restored_count integer;
  v_payload_count integer;
  v_orphan_count integer;
  v_orphaned_hashes text[];
  v_original_total_bytes bigint;
  v_original_database_bytes bigint;
  v_original_response_bytes bigint;
  v_accepted integer := 0;
  v_rejected integer := 0;
  v_status_last_success timestamptz;
  v_gap_label private.tend_backup_labels%rowtype;
  v_rollback_observed boolean := false;
begin
  select maximum_total_bytes, maximum_database_bytes,
         maximum_response_bytes_per_month
    into strict v_original_total_bytes,
                v_original_database_bytes,
                v_original_response_bytes
    from private.tend_backup_capacity
   where singleton;
  if v_original_total_bytes <> 134217728 then
    raise exception 'The disposable package did not start with the 128 MiB aggregate cap';
  end if;
  update private.tend_backup_capacity
     set maximum_account_bytes = 33554432,
         enabled = true
   where singleton;

  v_today := (clock_timestamp() at time zone 'UTC')::date + 6;
  v_now := private.tend_backup_local_boundary(v_today, '18:00', 'UTC');
  select jsonb_build_object(
    'blocks', jsonb_agg(
      jsonb_build_object(
        'id', 'retention-block-' || i,
        'name', 'Retention block ' || i,
        'start', to_char(time '00:30' + (i - 1) * interval '30 minutes', 'HH24:MI')
      )
      order by i
    ),
    'sleepStart', '22:00'
  )
    into v_blocks
    from generate_series(1, 32) as block_number(i);

  select string_agg(md5(i::text), '' order by i)
    into v_payload_seed
    from generate_series(1, 12000) as seed_number(i);
  v_photo_bytes := decode(substr(v_payload_seed, 1, 230090), 'hex');
  v_photo := 'data:image/jpeg;base64,'
    || replace(encode(v_photo_bytes, 'base64'), E'\n', '');

  insert into private.tend_backup_settings (
    user_id, time_zone, time_zone_updated_at, time_zone_source,
    time_block_settings, time_blocks_updated_at
  )
  values (
    v_user_id, 'UTC', v_now - interval '8 days', 'user-selected',
    v_blocks, v_now - interval '8 days'
  );
  perform set_config('request.jwt.claim.sub', v_user_id::text, true);

  for i in 1..20 loop
    v_revision := v_revision + 1;
    v_saved_at := v_now - interval '7 days' + i * interval '1 minute';
    v_state := pg_temp.backup_retention_state(
      v_revision, v_payload_seed, v_photo, v_blocks
    );
    perform private.tend_backup_capture_source(
      v_user_id, v_revision, 1, v_saved_at, 'UTC', v_state
    );
  end loop;

  for i in 0..4 loop
    v_revision := v_revision + 1;
    v_boundary := private.tend_backup_local_boundary(
      v_today - 5 + i + 1, '00:00', 'UTC'
    );
    v_saved_at := v_boundary - interval '1 minute';
    v_state := pg_temp.backup_retention_state(
      v_revision, v_payload_seed, v_photo, v_blocks
    );
    perform private.tend_backup_capture_source(
      v_user_id, v_revision, 1, v_saved_at, 'UTC', v_state
    );
  end loop;

  for i in 1..32 loop
    v_revision := v_revision + 1;
    v_boundary := private.tend_backup_local_boundary(
      v_today,
      to_char(time '00:30' + (i - 1) * interval '30 minutes', 'HH24:MI'),
      'UTC'
    );
    v_saved_at := v_boundary - interval '1 second';
    v_state := pg_temp.backup_retention_state(
      v_revision, v_payload_seed, v_photo, v_blocks
    );
    perform private.tend_backup_capture_source(
      v_user_id, v_revision, 1, v_saved_at, 'UTC', v_state
    );
  end loop;

  for i in 1..10 loop
    v_revision := v_revision + 1;
    v_saved_at := private.tend_backup_local_boundary(v_today, '16:00', 'UTC')
      + i * interval '1 minute';
    v_state := pg_temp.backup_retention_state(
      v_revision, v_payload_seed, v_photo, v_blocks
    );
    perform private.tend_backup_capture_source(
      v_user_id, v_revision, 1, v_saved_at, 'UTC', v_state
    );
  end loop;

  v_revision := v_revision + 1;
  v_saved_at := v_now - interval '30 minutes';
  v_state := pg_temp.backup_retention_state(
    v_revision, v_payload_seed, v_photo, v_blocks
  );
  perform private.tend_backup_capture_source(
    v_user_id, v_revision, 1, v_saved_at, 'UTC', v_state
  );
  select payload_hash
    into strict v_protected_hash
    from private.tend_backup_source_versions
   where user_id = v_user_id and revision = v_revision;

  execute 'create trigger backup_retention_rollback_probe
    before delete on private.tend_backup_source_versions
    for each row execute function pg_temp.fail_backup_source_prune()';

  begin
    perform private.tend_backup_dispatch(v_now);
  exception when others then
    if sqlerrm = 'injected retention rollback probe' then
      v_rollback_observed := true;
    else
      raise;
    end if;
  end;
  execute 'drop trigger backup_retention_rollback_probe
    on private.tend_backup_source_versions';
  if not v_rollback_observed
    or (select count(*) from private.tend_backup_labels where user_id = v_user_id) <> 0
    or (select count(*) from private.tend_backup_source_versions where user_id = v_user_id) <> 68
    or exists (
      select 1 from private.tend_backup_payloads
       where user_id = v_user_id and orphaned_at is not null
    )
    or exists (
      select 1 from private.tend_backup_compacted_source_versions
       where user_id = v_user_id
    ) then
    raise exception 'A failed scheduler transaction partially applied retention changes';
  end if;
  perform private.tend_backup_dispatch(v_now);
  v_restored_count := private.tend_backup_restore_compacted_source_versions(
    v_now + interval '1 minute'
  );
  if v_restored_count <> 30
    or (select count(*) from private.tend_backup_source_versions
         where user_id = v_user_id) <> 68
    or exists (
      select 1 from private.tend_backup_compacted_source_versions
       where user_id = v_user_id
    ) then
    raise exception 'The 24-hour source-metadata rollback did not restore all 30 revisions';
  end if;
  perform private.tend_backup_dispatch(v_now);
  if (select count(*) from private.tend_backup_labels
       where user_id = v_user_id and kind = 'daily') <> 5
    or (select count(*) from private.tend_backup_labels
         where user_id = v_user_id and kind = 'block') <> 32 then
    raise exception
      'Delayed processing materialized daily labels % and block labels %',
      (select count(*) from private.tend_backup_labels
        where user_id = v_user_id and kind = 'daily'),
      (select count(*) from private.tend_backup_labels
        where user_id = v_user_id and kind = 'block');
  end if;

  insert into private.tend_backup_labels (
    user_id, kind, local_date, time_zone, boundary_at, source_revision,
    payload_hash, status, protected
  )
  values (
    v_user_id, 'pre-restore', v_today, 'UTC', v_saved_at, v_revision,
    v_protected_hash, 'ready', true
  );
  perform private.tend_backup_dispatch(v_now);

  select count(*) into v_label_count
    from private.tend_backup_labels
   where user_id = v_user_id;
  select count(*) into v_source_count
    from private.tend_backup_source_versions
   where user_id = v_user_id;
  select count(*) into v_payload_count
    from private.tend_backup_payloads
   where user_id = v_user_id;
  select count(*) into v_orphan_count
    from private.tend_backup_payloads
   where user_id = v_user_id and orphaned_at is not null;
  select array_agg(payload_hash order by payload_hash)
    into v_orphaned_hashes
    from private.tend_backup_payloads
   where user_id = v_user_id and orphaned_at = v_now;
  select coalesce(sum(payload.document_bytes), 0)
    into v_required_label_bytes
    from private.tend_backup_payloads payload
   where payload.user_id = v_user_id
     and exists (
       select 1
         from private.tend_backup_labels label
        where label.user_id = payload.user_id
          and label.payload_hash = payload.payload_hash
     );
  select v_required_label_bytes + coalesce(sum(byte_length), 0)
    into v_required_label_bytes
    from private.tend_backup_assets
   where user_id = v_user_id;
  select coalesce(sum(document_bytes), 0) + (
    select coalesce(sum(byte_length), 0)
      from private.tend_backup_assets
     where user_id = v_user_id
  )
    into v_payload_bytes
    from private.tend_backup_payloads
   where user_id = v_user_id;
  select coalesce(sum(document_bytes), 0)
    into v_orphaned_bytes
    from private.tend_backup_payloads
   where user_id = v_user_id and orphaned_at is not null;

  if v_label_count <> 38
    or v_source_count <> 38
    or v_payload_count <> 68
    or v_orphan_count <> 30
    or (select count(*) from private.tend_backup_assets where user_id = v_user_id) <> 1
    or (select count(*) from private.tend_backup_payload_assets where user_id = v_user_id) <> 68
    or not exists (
      select 1 from private.tend_backup_labels
       where user_id = v_user_id and kind = 'pre-restore' and protected
    )
    or v_required_label_bytes <= 8388608
    or v_payload_bytes <= v_required_label_bytes then
    raise exception
      'Unexpected compaction result: labels %, sources %, payloads %, orphans %, labelled bytes %, total bytes %',
      v_label_count, v_source_count, v_payload_count, v_orphan_count,
      v_required_label_bytes, v_payload_bytes;
  end if;
  v_transition_bytes := v_payload_bytes;

  insert into public.tend_user_state (
    user_id, state, schema_version, revision, updated_at
  )
  values (v_user_id, v_state, 1, v_revision, v_saved_at);
  v_state := pg_temp.backup_retention_state(
    v_revision + 1, v_payload_seed, v_photo, v_blocks
  );
  update private.tend_backup_capacity
     set maximum_account_bytes = v_transition_bytes
   where singleton;
  update public.tend_user_state
     set state = v_state,
         revision = v_revision + 1,
         updated_at = v_now - interval '20 minutes'
   where user_id = v_user_id;
  if not exists (
    select 1 from private.tend_backup_capture_gaps
     where user_id = v_user_id and revision = v_revision + 1
  ) then
    raise exception 'A failed canonical source capture was not recorded as a boundary gap';
  end if;
  perform private.tend_backup_capture_boundary(
    v_user_id, 'daily', v_today + 1, null, '00:00', 'UTC',
    private.tend_backup_local_boundary(v_today + 2, '00:00', 'UTC')
  );
  select * into strict v_gap_label
    from private.tend_backup_labels
   where user_id = v_user_id and local_date = v_today + 1 and kind = 'daily';
  if v_gap_label.status <> 'unavailable'
    or v_gap_label.unavailable_reason <> 'source-capture-gap' then
    raise exception 'A failed source capture was mislabeled as a ready boundary';
  end if;
  select last_success_at
    into strict v_status_last_success
    from private.tend_backup_status
   where user_id = v_user_id;
  if private.tend_backup_dispatch(v_now) <> 0 then
    raise exception 'A no-op scheduler run reported new backup captures';
  end if;
  if (select state from private.tend_backup_status where user_id = v_user_id) <> 'unavailable'
    or (select last_error_code from private.tend_backup_status where user_id = v_user_id)
      <> 'capacity-reached'
    or (select last_success_at from private.tend_backup_status where user_id = v_user_id)
      is distinct from v_status_last_success then
    raise exception 'A no-op scheduler run falsely cleared a capture failure';
  end if;

  select coalesce(sum(document_bytes), 0) + (
    select coalesce(sum(byte_length), 0)
      from private.tend_backup_assets
     where user_id = v_user_id
  )
    into v_before_grace
    from private.tend_backup_payloads
   where user_id = v_user_id;
  perform private.tend_backup_dispatch(v_now + interval '23 hours');
  select coalesce(sum(document_bytes), 0) + (
    select coalesce(sum(byte_length), 0)
      from private.tend_backup_assets
     where user_id = v_user_id
  )
    into v_after_grace
    from private.tend_backup_payloads
   where user_id = v_user_id;
  if v_after_grace <> v_before_grace
    or (select count(*) from private.tend_backup_payloads
         where user_id = v_user_id
           and payload_hash = any(v_orphaned_hashes)) <> 30 then
    raise exception 'Orphaned payloads were reclaimed before the 24-hour grace period';
  end if;
  if (select count(*) from private.tend_backup_compacted_source_versions
       where user_id = v_user_id
         and compacted_at = v_now) <> 30 then
    raise exception 'Compacted source metadata was not retained during the rollback window';
  end if;
  perform private.tend_backup_dispatch(v_now + interval '25 hours');
  if exists (
    select 1 from private.tend_backup_payloads
     where user_id = v_user_id
       and payload_hash = any(v_orphaned_hashes)
  ) then
    raise exception 'Expired unreferenced payloads were not reclaimed after 24 hours';
  end if;
  if exists (
    select 1 from private.tend_backup_compacted_source_versions
     where user_id = v_user_id
       and compacted_at = v_now
  ) then
    raise exception 'Expired compacted source metadata remained past the rollback window';
  end if;
  if exists (
    select 1 from private.tend_backup_compacted_source_versions
     where user_id = v_user_id
       and payload_hash = any(v_orphaned_hashes)
  ) then
    raise exception 'Expired source metadata remained available for rollback';
  end if;
  if not exists (
    select 1 from private.tend_backup_assets
     where user_id = v_user_id
  ) then
    raise exception 'A photo shared with retained labels was reclaimed';
  end if;

  perform private.tend_backup_dispatch(v_now + interval '6 days');
  if not exists (
    select 1 from private.tend_backup_capture_gaps
     where user_id = v_user_id
       and revision = v_revision + 1
       and resolved_at is null
  )
    or exists (
      select 1 from private.tend_backup_labels
       where user_id = v_user_id
         and boundary_at > v_now
         and status = 'ready'
    ) then
    raise exception 'A capture gap expired before a later successful source capture';
  end if;

  v_state := pg_temp.backup_retention_state(
    v_revision + 2, v_payload_seed, v_photo, v_blocks
  );
  update private.tend_backup_capacity
     set maximum_account_bytes = 33554432
   where singleton;
  v_saved_at := v_now + interval '6 days - 10 minutes';
  update public.tend_user_state
     set state = v_state,
         revision = v_revision + 2,
         updated_at = v_saved_at
   where user_id = v_user_id;
  if (select state from private.tend_backup_status where user_id = v_user_id) <> 'ready'
    or (select last_error_code from private.tend_backup_status where user_id = v_user_id)
      is not null then
    raise exception 'A successful source capture did not recover backup status';
  end if;
  if not exists (
    select 1 from private.tend_backup_capture_gaps
     where user_id = v_user_id
       and revision = v_revision + 1
       and resolved_revision = v_revision + 2
       and resolved_at = v_saved_at
  ) then
    raise exception 'A successful source capture did not close the recorded gap interval';
  end if;

  perform private.tend_backup_capture_boundary(
    v_user_id, 'daily', v_today + 8, null, '00:00', 'UTC',
    private.tend_backup_local_boundary(v_today + 9, '00:00', 'UTC')
  );
  select * into strict v_gap_label
    from private.tend_backup_labels
   where user_id = v_user_id and local_date = v_today + 8 and kind = 'daily';
  if v_gap_label.status <> 'ready'
    or v_gap_label.source_revision <> v_revision + 2 then
    raise exception 'A post-gap successful snapshot did not restore exact boundary coverage';
  end if;

  update private.tend_backup_capacity
     set maximum_account_bytes = 8388608
   where singleton;
  v_user_id := 'e0000000-0000-4000-8000-000000000005';
  perform set_config('request.jwt.claim.sub', v_user_id::text, true);
  insert into private.tend_backup_settings (
    user_id, time_zone, time_zone_updated_at, time_zone_source,
    time_block_settings, time_blocks_updated_at
  )
  values (
    v_user_id, 'UTC', v_now - interval '8 days', 'user-selected',
    v_blocks, v_now - interval '8 days'
  );
  for i in 1..38 loop
    v_state := pg_temp.backup_retention_state(
      i, v_payload_seed, v_photo, v_blocks
    );
    begin
      perform private.tend_backup_capture_source(
        v_user_id, i, 1, v_now - interval '1 day' + i * interval '1 minute',
        'UTC', v_state
      );
      v_accepted := v_accepted + 1;
    exception when sqlstate '54000' then
      v_rejected := v_rejected + 1;
    end;
  end loop;
  select coalesce(sum(document_bytes), 0) + (
    select coalesce(sum(byte_length), 0)
      from private.tend_backup_assets
     where user_id = v_user_id
  )
    into v_capacity_bytes
    from private.tend_backup_payloads
   where user_id = v_user_id;
  if v_accepted >= 38
    or v_rejected = 0
    or v_capacity_bytes > 8388608
    or v_required_label_bytes <= 8388608 then
    raise exception 'The 8 MiB cap did not reject the oversized retained-backup workload';
  end if;
  v_8m_capacity_bytes := v_capacity_bytes;
  update private.tend_backup_capacity
     set maximum_total_bytes = v_original_total_bytes,
         maximum_account_bytes = 33554432,
         enabled = false
   where singleton;
  if (select maximum_database_bytes
        from private.tend_backup_capacity where singleton)
       <> v_original_database_bytes
    or (select maximum_response_bytes_per_month
          from private.tend_backup_capacity where singleton)
       <> v_original_response_bytes then
    raise exception 'The test changed database or response budget configuration';
  end if;

  raise notice
    'retention proposal: 38 label bytes %, 68 snapshot bytes %, 30 grace payload bytes %, shared photo %, 8MiB accepted/rejected %/%, final account bytes %',
    v_required_label_bytes, v_transition_bytes, v_orphaned_bytes,
    octet_length(v_photo_bytes), v_accepted, v_rejected, v_8m_capacity_bytes;
  raise notice '8MiB test account retained % logical bytes', v_8m_capacity_bytes;
end;
$$;
