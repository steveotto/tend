\set ON_ERROR_STOP on

do $$
begin
  if not exists (select 1 from pg_catalog.pg_roles where rolname = 'anon') then
    create role anon nologin;
  end if;
  if not exists (select 1 from pg_catalog.pg_roles where rolname = 'authenticated') then
    create role authenticated nologin;
  end if;
end;
$$;

create schema auth;
create table auth.users (
  id uuid primary key,
  email text,
  raw_user_meta_data jsonb not null default '{}'::jsonb
);
create function auth.uid()
returns uuid
language sql
stable
as $$
  select coalesce(
    nullif(current_setting('request.jwt.claim.sub', true), ''),
    (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')
  )::uuid;
$$;
grant usage on schema auth to anon, authenticated;
grant execute on function auth.uid() to anon, authenticated;

\ir ../migrations/202610160001_private_tend_accounts.sql
\ir ../migrations/202612050001_automatic_account_backups.sql
\ir ../migrations/202612050002_backup_worker_auth_schema_usage.sql
\ir ../migrations/202612050003_backup_rpc_authenticated_only.sql
\ir ../migrations/202612060001_backup_preview_contract.sql
\ir ../migrations/202612070002_backup_boundary_retention_proposal.sql
