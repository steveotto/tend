begin;

do $preflight$
begin
  if to_regclass('public.tend_user_state') is null
    or to_regnamespace('private') is null
    or to_regprocedure('public.tend_save_user_state(jsonb,bigint,integer)') is null then
    raise exception 'The canonical Tend account table, private schema, and save RPC must exist';
  end if;

  if not exists (
    select 1
      from pg_catalog.pg_proc function
     where function.oid = 'public.tend_save_user_state(jsonb,bigint,integer)'::regprocedure
       and function.prosecdef
       and function.proconfig is not distinct from array['search_path=""']::text[]
  ) then
    raise exception 'The save RPC security configuration differs from the reviewed baseline';
  end if;
end;
$preflight$;

create or replace function private.tend_validate_user_state_compatibility(
  p_candidate_state jsonb,
  p_existing_state jsonb
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_candidate_envelope jsonb;
  v_existing_envelope jsonb;
  v_candidate_version numeric;
  v_existing_version numeric;
  v_candidate_keys integer;
  v_existing_keys integer;
  v_has_candidate boolean;
  v_has_existing boolean;
begin
  if p_candidate_state is null
    or pg_catalog.jsonb_typeof(p_candidate_state) is distinct from 'object' then
    raise exception using
      errcode = 'P0001',
      message = 'TEND_COMPATIBILITY: the account state is invalid. Reload a compatible Tend version before saving; no data was changed.';
  end if;

  v_has_candidate := p_candidate_state ? 'tend2AuthenticatedEnvelope';
  v_has_existing := p_existing_state is not null
    and p_existing_state ? 'tend2AuthenticatedEnvelope';

  if v_has_existing then
    v_existing_envelope := p_existing_state -> 'tend2AuthenticatedEnvelope';
    if pg_catalog.jsonb_typeof(v_existing_envelope) is distinct from 'object'
      or v_existing_envelope ->> 'format' is distinct from 'tend.synthetic-preview'
      or pg_catalog.jsonb_typeof(v_existing_envelope -> 'schemaVersion') is distinct from 'number'
      or (v_existing_envelope ->> 'schemaVersion') !~ '^(0|[1-9][0-9]*)$'
      or pg_catalog.jsonb_typeof(v_existing_envelope -> 'data') is distinct from 'object' then
      raise exception using
        errcode = 'P0001',
        message = 'TEND_COMPATIBILITY: saved Preview data has an invalid envelope. Reload or recover it with a compatible Tend version; no data was changed.';
    end if;

    select pg_catalog.count(*)
      into v_existing_keys
      from pg_catalog.jsonb_object_keys(v_existing_envelope) as keys(key);
    if v_existing_keys <> 3 then
      raise exception using
        errcode = 'P0001',
        message = 'TEND_COMPATIBILITY: saved Preview data has an invalid envelope. Reload or recover it with a compatible Tend version; no data was changed.';
    end if;

    v_existing_version := (v_existing_envelope ->> 'schemaVersion')::numeric;
    if v_existing_version < 1 or v_existing_version > 68 then
      raise exception using
        errcode = 'P0001',
        message = 'TEND_COMPATIBILITY: saved Preview data uses a schema this server cannot safely replace. Update Tend and reload before saving; no data was changed.';
    end if;
  end if;

  if not v_has_candidate then
    if v_has_existing then
      raise exception using
        errcode = 'P0001',
        message = 'TEND_COMPATIBILITY: this client omitted saved Preview data. Update Tend and reload before saving; no data was changed.';
    end if;
    return;
  end if;

  v_candidate_envelope := p_candidate_state -> 'tend2AuthenticatedEnvelope';
  if pg_catalog.jsonb_typeof(v_candidate_envelope) is distinct from 'object'
    or v_candidate_envelope ->> 'format' is distinct from 'tend.synthetic-preview'
    or pg_catalog.jsonb_typeof(v_candidate_envelope -> 'schemaVersion') is distinct from 'number'
    or (v_candidate_envelope ->> 'schemaVersion') !~ '^(0|[1-9][0-9]*)$'
    or pg_catalog.jsonb_typeof(v_candidate_envelope -> 'data') is distinct from 'object' then
    raise exception using
      errcode = 'P0001',
      message = 'TEND_COMPATIBILITY: the Preview envelope is invalid. Reload a compatible Tend version before saving; no data was changed.';
  end if;

  select pg_catalog.count(*)
    into v_candidate_keys
    from pg_catalog.jsonb_object_keys(v_candidate_envelope) as keys(key);
  if v_candidate_keys <> 3 then
    raise exception using
      errcode = 'P0001',
      message = 'TEND_COMPATIBILITY: the Preview envelope is invalid. Reload a compatible Tend version before saving; no data was changed.';
  end if;

  v_candidate_version := (v_candidate_envelope ->> 'schemaVersion')::numeric;
  if v_candidate_version not in (65, 66) then
    raise exception using
      errcode = 'P0001',
      message = 'TEND_COMPATIBILITY: the Preview schema is not supported by this server. Update Tend and reload before saving; no data was changed.';
  end if;

  if v_has_existing and v_candidate_version < v_existing_version then
    raise exception using
      errcode = 'P0001',
      message = 'TEND_COMPATIBILITY: a newer Preview envelope is already saved. Update Tend and reload before saving; no data was changed.';
  end if;
end;
$$;

create or replace function private.tend_guard_user_state_compatibility()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.schema_version is distinct from 1 then
    raise exception using
      errcode = 'P0001',
      message = 'TEND_COMPATIBILITY: the account schema is not supported by this server. Update Tend and reload before saving; no data was changed.';
  end if;

  perform private.tend_validate_user_state_compatibility(
    new.state,
    case when tg_op = 'UPDATE' then old.state else null end
  );
  return new;
end;
$$;

revoke all on function private.tend_validate_user_state_compatibility(jsonb,jsonb)
  from public, anon, authenticated;
revoke all on function private.tend_guard_user_state_compatibility()
  from public, anon, authenticated;

drop trigger if exists tend_user_state_compatibility_guard on public.tend_user_state;
create trigger tend_user_state_compatibility_guard
  before insert or update on public.tend_user_state
  for each row
  execute function private.tend_guard_user_state_compatibility();

do $postflight$
begin
  if not exists (
    select 1
      from pg_catalog.pg_proc function
     where function.oid = 'public.tend_save_user_state(jsonb,bigint,integer)'::regprocedure
       and function.prosecdef
       and function.proconfig is not distinct from array['search_path=""']::text[]
       and pg_catalog.has_function_privilege(
         'authenticated',
         function.oid,
         'EXECUTE'
       )
       and not pg_catalog.has_function_privilege('anon', function.oid, 'EXECUTE')
       and not exists (
         select 1
           from pg_catalog.aclexplode(
             coalesce(
               function.proacl,
               pg_catalog.acldefault('f', function.proowner)
             )
           ) as acl
          where acl.grantee in (0, 'anon'::regrole)
            and acl.privilege_type = 'EXECUTE'
       )
  ) then
    raise exception 'The save RPC security configuration or grants changed unexpectedly';
  end if;
end;
$postflight$;

notify pgrst, 'reload schema';
commit;
