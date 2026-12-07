\set ON_ERROR_STOP on

create function pg_temp.retention_capacity_state(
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
            'personId', 'capacity-photo',
            'photoDataUrl', p_photo
          )
        ),
        'syntheticPayload',
          lpad(p_revision::text, 6, '0') || substr(p_payload_seed, 7)
      )
    )
  );
$$;

insert into auth.users (id, email) values
  ('f0000000-0000-4000-8000-000000000021', 'retention-capacity-a@example.test'),
  ('f0000000-0000-4000-8000-000000000022', 'retention-capacity-b@example.test'),
  ('f0000000-0000-4000-8000-000000000023', 'retention-capacity-c@example.test'),
  ('f0000000-0000-4000-8000-000000000024', 'retention-capacity-d@example.test');

do $$
declare
  v_blocks jsonb;
  v_seed text;
  v_photo_bytes bytea;
  v_photo text;
  v_state jsonb;
  v_user_id uuid;
  v_saved_at timestamptz;
  v_account_total bigint;
  v_min_document_bytes bigint;
  v_max_document_bytes bigint;
  v_usage integer;
  v_account_rejections integer := 0;
  v_global_rejections integer := 0;
  v_global_reject_user uuid;
  v_account_bytes bigint[] := array[0, 0, 0, 0];
  v_account_headroom bigint[] := array[0, 0, 0, 0];
  v_rejection text;
  v_start_total bigint;
  v_final_total bigint;
  v_current_database bigint;
  v_attempts_per_account integer[] := array[0, 0, 0, 0];
  v_account_ids uuid[] := array[
    'f0000000-0000-4000-8000-000000000021'::uuid,
    'f0000000-0000-4000-8000-000000000022'::uuid,
    'f0000000-0000-4000-8000-000000000023'::uuid,
    'f0000000-0000-4000-8000-000000000024'::uuid
  ];
  v_global_full boolean := false;
begin
  if (select maximum_total_bytes from private.tend_backup_capacity where singleton)
       <> 134217728
    or (select maximum_account_bytes from private.tend_backup_capacity where singleton)
       <> 33554432
    or (select maximum_database_bytes from private.tend_backup_capacity where singleton)
       <> 405692000
    or (select maximum_response_bytes_per_month from private.tend_backup_capacity where singleton)
       <> 268435456 then
    raise exception 'The isolated capacity database has unexpected fixed budgets';
  end if;
  update private.tend_backup_capacity
     set enabled = true
   where singleton;

  select jsonb_build_object(
    'blocks', jsonb_agg(
      jsonb_build_object(
        'id', 'capacity-block-' || i,
        'name', 'Capacity block ' || i,
        'start', to_char(time '00:30' + (i - 1) * interval '30 minutes', 'HH24:MI')
      )
      order by i
    ),
    'sleepStart', '22:00'
  )
    into v_blocks
    from generate_series(1, 32) as block_number(i);
  select string_agg(md5(i::text), '' order by i)
    into v_seed
    from generate_series(1, 12000) as seed_number(i);
  v_photo_bytes := decode(substr(v_seed, 1, 230090), 'hex');
  v_photo := 'data:image/jpeg;base64,'
    || replace(encode(v_photo_bytes, 'base64'), E'\n', '');

  select coalesce(sum(document_bytes), 0) + coalesce((
    select sum(byte_length) from private.tend_backup_assets
  ), 0)
    into v_start_total
    from private.tend_backup_payloads;

  <<account_loop>>
  for account_number in 1..4 loop
    v_user_id := v_account_ids[account_number];
    perform set_config('request.jwt.claim.sub', v_user_id::text, true);

    <<save_loop>>
    for revision_number in 1..100 loop
      v_state := pg_temp.retention_capacity_state(
        revision_number, v_seed, v_photo, v_blocks
      );
      v_saved_at := clock_timestamp() - interval '1 day'
        + revision_number * interval '1 minute';
      v_attempts_per_account[account_number] :=
        v_attempts_per_account[account_number] + 1;
      begin
        perform private.tend_backup_capture_source(
          v_user_id, revision_number, 1, v_saved_at, 'UTC', v_state
        );
      exception when sqlstate '54000' then
        get stacked diagnostics v_rejection = message_text;
        if v_rejection = 'Backup account capacity reached' then
          v_account_rejections := v_account_rejections + 1;
          exit save_loop;
        elsif v_rejection in (
          'Backup project capacity reached',
          'Backup database capacity reached'
        ) then
          v_global_rejections := v_global_rejections + 1;
          v_global_reject_user := v_user_id;
          v_global_full := true;
          exit save_loop;
        else
          raise;
        end if;
      end;
    end loop save_loop;

    if v_global_full then
      exit account_loop;
    end if;
  end loop account_loop;

  select min(document_bytes), max(document_bytes)
    into v_min_document_bytes, v_max_document_bytes
    from private.tend_backup_payloads;
  select coalesce(sum(document_bytes), 0) + coalesce((
    select sum(byte_length) from private.tend_backup_assets
  ), 0)
    into v_final_total
    from private.tend_backup_payloads;
  v_current_database := pg_catalog.pg_database_size(pg_catalog.current_database());
  if v_global_rejections = 0
    or v_account_rejections = 0
    or v_min_document_bytes < 380000
    or v_max_document_bytes > 390000
    or v_final_total > 134217728
    or private.tend_backup_relation_bytes() > 134217728
    or v_current_database > 405692000 then
    raise exception
      'Capacity bounds failed: account rejects %, global rejects %, logical total %, backup relations %, database %',
      v_account_rejections, v_global_rejections, v_final_total,
      private.tend_backup_relation_bytes(), v_current_database;
  end if;

  for account_number in 1..4 loop
    v_user_id := v_account_ids[account_number];
    select coalesce(sum(document_bytes), 0) + coalesce((
      select sum(byte_length)
        from private.tend_backup_assets
       where user_id = v_user_id
    ), 0)
      into v_account_total
      from private.tend_backup_payloads
     where user_id = v_user_id;
    v_account_bytes[account_number] := v_account_total;
    v_account_headroom[account_number] := 33554432 - v_account_total;
    if v_account_total > 33554432 then
      raise exception 'Account % exceeded the 32 MiB budget: % bytes',
        v_user_id, v_account_total;
    elsif v_account_total = 0 then
      raise exception 'Account % did not retain any accepted snapshots', v_user_id;
    end if;
  end loop;

  if exists (
    select 1
      from private.tend_backup_payload_assets reference
      left join private.tend_backup_payloads payload
        on payload.user_id = reference.user_id
       and payload.payload_hash = reference.payload_hash
      left join private.tend_backup_assets asset
        on asset.user_id = reference.user_id
       and asset.sha256 = reference.asset_hash
     where payload.payload_hash is null or asset.sha256 is null
  )
    or exists (
      select 1
        from private.tend_backup_source_versions source
        left join private.tend_backup_payloads payload
          on payload.user_id = source.user_id
         and payload.payload_hash = source.payload_hash
       where payload.payload_hash is null
    )
    or exists (
      select 1
        from private.tend_backup_payload_assets reference
        join private.tend_backup_payloads payload
          on payload.user_id = reference.user_id
         and payload.payload_hash = reference.payload_hash
       where reference.user_id <> payload.user_id
    ) then
    raise exception 'Payload, asset, or account-reference integrity failed';
  end if;

  foreach v_user_id in array v_account_ids loop
    select count(*) into v_usage
      from private.tend_backup_assets
     where user_id = v_user_id;
    if v_usage > 1 then
      raise exception 'A shared synthetic photo was duplicated within account %', v_user_id;
    end if;
  end loop;

  if v_global_reject_user is not null
    and exists (
      select 1 from private.tend_backup_assets where user_id = v_global_reject_user
    )
    and not exists (
      select 1
        from private.tend_backup_source_versions
       where user_id = v_global_reject_user
    ) then
    raise exception 'A rejected account retained its uncommitted photo asset';
  end if;

  if (select maximum_total_bytes from private.tend_backup_capacity where singleton)
       <> 134217728
    or (select maximum_account_bytes from private.tend_backup_capacity where singleton)
       <> 33554432
    or (select maximum_database_bytes from private.tend_backup_capacity where singleton)
       <> 405692000
    or (select maximum_response_bytes_per_month from private.tend_backup_capacity where singleton)
       <> 268435456 then
    raise exception 'The capacity workload changed a fixed budget';
  end if;

  raise notice
    'PostgreSQL capacity: accepted logical bytes %, start logical bytes %, accounts tried %, per-account rejects %, aggregate rejects %, rejected account %, backup relation bytes %, database bytes %, account bytes %, 32MiB account headroom %, 385KB changed saves/account %',
    v_final_total, v_start_total, v_attempts_per_account,
    v_account_rejections, v_global_rejections, v_global_reject_user,
    private.tend_backup_relation_bytes(), v_current_database,
    v_account_bytes, v_account_headroom,
    array[
      (select count(*) from private.tend_backup_source_versions where user_id = v_account_ids[1]),
      (select count(*) from private.tend_backup_source_versions where user_id = v_account_ids[2]),
      (select count(*) from private.tend_backup_source_versions where user_id = v_account_ids[3]),
      (select count(*) from private.tend_backup_source_versions where user_id = v_account_ids[4])
    ];
end;
$$;
