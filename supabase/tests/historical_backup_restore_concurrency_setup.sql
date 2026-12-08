\set ON_ERROR_STOP on

select pg_catalog.set_config(
  'tend.test.backup_preview_envelope',
  :'backup_preview_envelope',
  false
);

do $$
declare
  v_user_id constant uuid := 'a0000000-0000-4000-8000-000000000012';
  v_state jsonb;
  v_payload_hash text;
begin
  insert into auth.users (id, email)
  values (v_user_id, 'restore-concurrency@example.test');
  perform pg_catalog.set_config('request.jwt.claim.sub', v_user_id::text, false);
  update private.tend_backup_capacity set enabled = true where singleton;
  perform public.tend_initialize_account_backups('UTC');

  v_state := jsonb_build_object(
    'tend2AuthenticatedEnvelope',
    current_setting('tend.test.backup_preview_envelope')::jsonb,
    'concurrencyMarker',
    'initial'
  );
  insert into public.tend_user_state (
    user_id, state, schema_version, revision, updated_at
  )
  values (v_user_id, v_state, 1, 1, clock_timestamp());

  select payload_hash
    into strict v_payload_hash
    from private.tend_backup_source_versions
   where user_id = v_user_id and revision = 1;
  insert into private.tend_backup_labels (
    id, user_id, kind, local_date, block_id, time_zone, boundary_at,
    source_revision, payload_hash, status, protected
  )
  values (
    'e0000000-0000-4000-8000-000000000012',
    v_user_id,
    'daily',
    current_date,
    null,
    'UTC',
    clock_timestamp(),
    1,
    v_payload_hash,
    'ready',
    false
  );

  update public.tend_user_state
     set state = jsonb_set(state, '{concurrencyMarker}', '"current"'::jsonb),
         revision = 2,
         updated_at = clock_timestamp()
   where user_id = v_user_id;
end;
$$;
