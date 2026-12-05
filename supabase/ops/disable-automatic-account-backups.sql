begin;

update private.tend_backup_capacity
   set enabled = false,
       updated_at = clock_timestamp()
 where singleton;

do $$
begin
  if exists (
    select 1 from pg_catalog.pg_extension where extname = 'pg_cron'
  ) then
    perform cron.unschedule(jobid)
      from cron.job
     where jobname = 'tend-automatic-account-backups';
  end if;
end;
$$;

commit;
