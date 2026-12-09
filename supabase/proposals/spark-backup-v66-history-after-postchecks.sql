-- Run only after the exact compatibility package and every read-only postcheck pass.
begin;
do $$
begin
  if (select md5(prosrc) from pg_catalog.pg_proc where oid='private.tend_backup_capture_source(uuid,bigint,integer,timestamptz,text,jsonb)'::regprocedure) <> 'ca197a84b4fde24f62a302c94d0220d4'
    or (select md5(prosrc) from pg_catalog.pg_proc where oid='public.tend_restore_account_backup(uuid,bigint,bigint,text,uuid)'::regprocedure) <> '30a267cc5f0441aa63ecee1d13bb433a'
    or (select count(*) from supabase_migrations.schema_migrations where version='202612080002') <> 1 then
    raise exception 'Exact M3 function definitions and predecessor history are required before tracking';
  end if;
end;
$$;
insert into supabase_migrations.schema_migrations(version) values('202612090001') on conflict(version) do nothing;
select count(*) as m3_history_count from supabase_migrations.schema_migrations where version='202612090001';
commit;
