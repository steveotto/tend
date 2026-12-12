\set ON_ERROR_STOP on

select pg_catalog.set_config(
  'tend.test.backup_preview_envelope',
  :'backup_preview_envelope',
  false
) as configured_backup_envelope \gset

insert into auth.users (id, email)
values
  ('88000000-0000-4000-8000-000000000001', 'compat-save@example.test'),
  ('88000000-0000-4000-8000-000000000002', 'compat-legacy@example.test'),
  ('88000000-0000-4000-8000-000000000003', 'compat-invalid-existing@example.test'),
  ('88000000-0000-4000-8000-000000000004', 'compat-future-existing@example.test'),
  ('88000000-0000-4000-8000-000000000005', 'compat-restore@example.test'),
  ('88000000-0000-4000-8000-000000000006', 'compat-postgrest@example.test'),
  ('88000000-0000-4000-8000-000000000007', 'compat-concurrent@example.test')
on conflict (id) do nothing;

create function pg_temp.tend_test_envelope(p_version integer, p_data jsonb default '{}'::jsonb)
returns jsonb
language sql
immutable
as $$
  select pg_catalog.jsonb_build_object(
    'format', 'tend.synthetic-preview',
    'schemaVersion', p_version,
    'data', p_data
  );
$$;

create function pg_temp.tend_assert_compatibility_rejection(
  p_user_id uuid,
  p_candidate_state jsonb,
  p_expected_revision bigint,
  p_schema_version integer
)
returns void
language plpgsql
as $$
declare
  v_before_state jsonb;
  v_before_revision bigint;
  v_before_updated_at timestamptz;
  v_after_state jsonb;
  v_after_revision bigint;
  v_after_updated_at timestamptz;
  v_rejected boolean := false;
begin
  perform pg_catalog.set_config('request.jwt.claim.sub', p_user_id::text, true);
  select state, revision, updated_at
    into strict v_before_state, v_before_revision, v_before_updated_at
    from public.tend_user_state
   where user_id = p_user_id;

  begin
    perform public.tend_save_user_state(
      p_candidate_state,
      p_expected_revision,
      p_schema_version
    );
  exception when sqlstate 'P0001' then
    if sqlerrm not like 'TEND_COMPATIBILITY:%' then
      raise;
    end if;
    v_rejected := true;
  end;
  if not v_rejected then
    raise exception 'Expected a compatibility rejection';
  end if;

  select state, revision, updated_at
    into strict v_after_state, v_after_revision, v_after_updated_at
    from public.tend_user_state
   where user_id = p_user_id;
  if v_after_state is distinct from v_before_state
    or v_after_revision is distinct from v_before_revision
    or v_after_updated_at is distinct from v_before_updated_at then
    raise exception 'Rejected compatibility write changed canonical state or revision';
  end if;
end;
$$;

create function pg_temp.tend_assert_stale_rejection(
  p_user_id uuid,
  p_candidate_state jsonb,
  p_expected_revision bigint
)
returns void
language plpgsql
as $$
declare
  v_before_state jsonb;
  v_before_revision bigint;
  v_before_updated_at timestamptz;
  v_after_state jsonb;
  v_after_revision bigint;
  v_after_updated_at timestamptz;
  v_rejected boolean := false;
begin
  perform pg_catalog.set_config('request.jwt.claim.sub', p_user_id::text, true);
  select state, revision, updated_at
    into strict v_before_state, v_before_revision, v_before_updated_at
    from public.tend_user_state
   where user_id = p_user_id;

  begin
    perform public.tend_save_user_state(p_candidate_state, p_expected_revision, 1);
  exception when sqlstate 'P0001' then
    if sqlerrm like 'Stale revision; reload or resolve the device draft%' then
      v_rejected := true;
    else
      raise;
    end if;
  end;
  if not v_rejected then
    raise exception 'Expected a stale-revision rejection';
  end if;

  select state, revision, updated_at
    into strict v_after_state, v_after_revision, v_after_updated_at
    from public.tend_user_state
   where user_id = p_user_id;
  if v_after_state is distinct from v_before_state
    or v_after_revision is distinct from v_before_revision
    or v_after_updated_at is distinct from v_before_updated_at then
    raise exception 'Rejected stale write changed canonical state or revision';
  end if;
end;
$$;

select pg_catalog.set_config(
  'request.jwt.claim.sub',
  '88000000-0000-4000-8000-000000000001',
  false
);
select * from public.tend_save_user_state(
  pg_catalog.jsonb_build_object(
    'tend2AuthenticatedEnvelope', pg_temp.tend_test_envelope(65),
    'classicField', pg_catalog.jsonb_build_object('preserve', true)
  ),
  0,
  1
);
select * from public.tend_save_user_state(
  pg_catalog.jsonb_build_object(
    'tend2AuthenticatedEnvelope', pg_temp.tend_test_envelope(66, '{"upgrade":true}'::jsonb),
    'classicField', pg_catalog.jsonb_build_object('preserve', true)
  ),
  1,
  1
);
select * from public.tend_save_user_state(
  pg_catalog.jsonb_build_object(
    'tend2AuthenticatedEnvelope', pg_temp.tend_test_envelope(66, '{"sameVersionUpdate":true}'::jsonb),
    'classicField', pg_catalog.jsonb_build_object('preserve', true),
    'unrelatedField', pg_catalog.jsonb_build_array('not merged or removed')
  ),
  2,
  1
);

select pg_temp.tend_assert_compatibility_rejection(
  '88000000-0000-4000-8000-000000000001',
  pg_catalog.jsonb_build_object('tend2AuthenticatedEnvelope', pg_temp.tend_test_envelope(65)),
  3,
  1
);
select pg_temp.tend_assert_compatibility_rejection(
  '88000000-0000-4000-8000-000000000001',
  '{"classicField":{"preserve":true}}'::jsonb,
  3,
  1
);
select pg_temp.tend_assert_compatibility_rejection(
  '88000000-0000-4000-8000-000000000001',
  pg_catalog.jsonb_build_object(
    'tend2AuthenticatedEnvelope',
    pg_catalog.jsonb_build_object(
      'format', 'unsupported',
      'schemaVersion', 66,
      'data', '{}'::jsonb
    )
  ),
  3,
  1
);
select pg_temp.tend_assert_compatibility_rejection(
  '88000000-0000-4000-8000-000000000001',
  pg_catalog.jsonb_build_object('tend2AuthenticatedEnvelope', pg_temp.tend_test_envelope(64)),
  3,
  1
);
select pg_temp.tend_assert_compatibility_rejection(
  '88000000-0000-4000-8000-000000000001',
  pg_catalog.jsonb_build_object('tend2AuthenticatedEnvelope', pg_temp.tend_test_envelope(67)),
  3,
  1
);
select pg_temp.tend_assert_compatibility_rejection(
  '88000000-0000-4000-8000-000000000001',
  pg_catalog.jsonb_build_object('tend2AuthenticatedEnvelope', pg_temp.tend_test_envelope(68)),
  3,
  1
);
select pg_temp.tend_assert_compatibility_rejection(
  '88000000-0000-4000-8000-000000000001',
  pg_catalog.jsonb_build_object('tend2AuthenticatedEnvelope', pg_temp.tend_test_envelope(69)),
  3,
  1
);
select pg_temp.tend_assert_compatibility_rejection(
  '88000000-0000-4000-8000-000000000001',
  pg_catalog.jsonb_build_object(
    'tend2AuthenticatedEnvelope',
    pg_catalog.jsonb_build_object(
      'format', 'tend.synthetic-preview',
      'schemaVersion', 66.5,
      'data', '{}'::jsonb
    )
  ),
  3,
  1
);
select pg_temp.tend_assert_compatibility_rejection(
  '88000000-0000-4000-8000-000000000001',
  pg_catalog.jsonb_build_object(
    'tend2AuthenticatedEnvelope',
    pg_catalog.jsonb_build_object(
      'format', 'tend.synthetic-preview',
      'schemaVersion', 66,
      'data', '{}'::jsonb,
      'unexpected', true
    )
  ),
  3,
  1
);
select pg_temp.tend_assert_compatibility_rejection(
  '88000000-0000-4000-8000-000000000001',
  pg_catalog.jsonb_build_object(
    'tend2AuthenticatedEnvelope', pg_temp.tend_test_envelope(66)
  ),
  3,
  2
);
select pg_temp.tend_assert_stale_rejection(
  '88000000-0000-4000-8000-000000000001',
  pg_catalog.jsonb_build_object(
    'tend2AuthenticatedEnvelope', pg_temp.tend_test_envelope(66)
  ),
  2
);

select pg_catalog.set_config(
  'request.jwt.claim.sub',
  '88000000-0000-4000-8000-000000000002',
  false
);
select * from public.tend_save_user_state('{"classicField":{"legacy":true}}'::jsonb, 0, 1);
select * from public.tend_save_user_state(
  pg_catalog.jsonb_build_object(
    'classicField', pg_catalog.jsonb_build_object('legacy', true),
    'tend2AuthenticatedEnvelope', pg_temp.tend_test_envelope(65)
  ),
  1,
  1
);
select pg_temp.tend_assert_compatibility_rejection(
  '88000000-0000-4000-8000-000000000002',
  '{"classicField":{"legacy":true}}'::jsonb,
  2,
  1
);

alter table public.tend_user_state disable trigger all;
insert into public.tend_user_state (user_id, state, schema_version, revision, updated_at)
values
  (
    '88000000-0000-4000-8000-000000000003',
    '{"tend2AuthenticatedEnvelope":{"format":"invalid","schemaVersion":65,"data":{}}}'::jsonb,
    1,
    5,
    '2026-01-01T00:00:00Z'
  ),
  (
    '88000000-0000-4000-8000-000000000004',
    pg_catalog.jsonb_build_object(
      'tend2AuthenticatedEnvelope',
      pg_temp.tend_test_envelope(69)
    ),
    1,
    6,
    '2026-01-01T00:00:00Z'
  );
alter table public.tend_user_state enable trigger all;

select pg_temp.tend_assert_compatibility_rejection(
  '88000000-0000-4000-8000-000000000003',
  pg_catalog.jsonb_build_object('tend2AuthenticatedEnvelope', pg_temp.tend_test_envelope(66)),
  5,
  1
);
select pg_temp.tend_assert_compatibility_rejection(
  '88000000-0000-4000-8000-000000000004',
  pg_catalog.jsonb_build_object('tend2AuthenticatedEnvelope', pg_temp.tend_test_envelope(66)),
  6,
  1
);

do $restore_test$
declare
  v_user_id constant uuid := '88000000-0000-4000-8000-000000000005';
  v_source_state jsonb;
  v_updated_state jsonb;
  v_source_hash text;
  v_label_id uuid;
  v_restore_result jsonb;
  v_before_state jsonb;
  v_before_revision bigint;
  v_before_updated_at timestamptz;
  v_after_state jsonb;
  v_after_revision bigint;
  v_after_updated_at timestamptz;
  v_before_safety_count bigint;
  v_after_safety_count bigint;
  v_compatibility_rejected boolean := false;
begin
  update private.tend_backup_capacity set enabled = true where singleton;
  perform pg_catalog.set_config('request.jwt.claim.sub', v_user_id::text, true);
  perform public.tend_initialize_account_backups('UTC');

  v_source_state := pg_catalog.jsonb_build_object(
    'tend2AuthenticatedEnvelope',
      pg_catalog.current_setting('tend.test.backup_preview_envelope')::jsonb,
    'restoreMarker', 'source',
    'unknownField', pg_catalog.jsonb_build_object('preserve', true)
  );
  insert into public.tend_user_state (user_id, state, schema_version, revision, updated_at)
  values (v_user_id, v_source_state, 1, 1, pg_catalog.clock_timestamp());

  select source.payload_hash
    into strict v_source_hash
    from private.tend_backup_source_versions source
   where source.user_id = v_user_id
     and source.revision = 1;
  insert into private.tend_backup_labels (
    user_id, kind, local_date, block_id, time_zone, boundary_at,
    source_revision, payload_hash, status, protected
  )
  values (
    v_user_id, 'daily', current_date, null, 'UTC', pg_catalog.clock_timestamp(),
    1, v_source_hash, 'ready', false
  )
  returning id into v_label_id;

  v_restore_result := public.tend_restore_account_backup(
    v_label_id,
    1,
    1,
    v_source_hash,
    'd8000000-0000-4000-8000-000000000001'
  );
  if v_restore_result ->> 'restoredRevision' <> '2' then
    raise exception 'Supported same-version backup restoration did not complete';
  end if;

  v_updated_state := pg_catalog.jsonb_set(
    v_source_state,
    '{tend2AuthenticatedEnvelope,schemaVersion}',
    '66'::jsonb
  );
  perform public.tend_save_user_state(v_updated_state, 2, 1);

  select state, revision, updated_at
    into strict v_before_state, v_before_revision, v_before_updated_at
    from public.tend_user_state where user_id = v_user_id;
  select pg_catalog.count(*)
    into v_before_safety_count
    from private.tend_backup_labels
   where user_id = v_user_id and kind = 'pre-restore' and protected;

  begin
    perform public.tend_restore_account_backup(
      v_label_id,
      v_before_revision,
      1,
      v_source_hash,
      'd8000000-0000-4000-8000-000000000002'
    );
  exception when sqlstate 'P0001' then
    if sqlerrm like 'TEND_COMPATIBILITY:%' then
      v_compatibility_rejected := true;
    else
      raise;
    end if;
  end;
  if not v_compatibility_rejected then
    raise exception 'Restoring a v65 backup over v66 did not hit the compatibility guard';
  end if;

  select state, revision, updated_at
    into strict v_after_state, v_after_revision, v_after_updated_at
    from public.tend_user_state where user_id = v_user_id;
  select pg_catalog.count(*)
    into v_after_safety_count
    from private.tend_backup_labels
   where user_id = v_user_id and kind = 'pre-restore' and protected;
  if v_after_state is distinct from v_before_state
    or v_after_revision is distinct from v_before_revision
    or v_after_updated_at is distinct from v_before_updated_at
    or v_after_safety_count is distinct from v_before_safety_count then
    raise exception 'Rejected backup restoration changed canonical state, revision, timestamp, or safety copies';
  end if;
end;
$restore_test$;

do $authenticator_role$
begin
  if not exists (
    select 1 from pg_catalog.pg_roles where rolname = 'authenticator'
  ) then
    execute 'create role authenticator login noinherit nosuperuser nocreatedb nocreaterole noreplication';
  end if;
end;
$authenticator_role$;
grant anon, authenticated to authenticator;

select 'compatibility guard SQL and protected restore checks passed' as result;
