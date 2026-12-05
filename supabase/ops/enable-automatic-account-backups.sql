begin;

do $$
begin
  if not exists (
    select 1 from pg_catalog.pg_extension where extname = 'pg_cron'
  ) then
    raise exception 'pg_cron is not installed; automatic backups remain disabled';
  end if;
  if not exists (
    select 1 from private.tend_backup_capacity where singleton
  ) then
    raise exception 'Automatic backup capacity configuration is missing';
  end if;
end;
$$;

update private.tend_backup_capacity
   set enabled = true,
       updated_at = clock_timestamp()
 where singleton;

select cron.unschedule(jobid)
  from cron.job
 where jobname = 'tend-automatic-account-backups';

select cron.schedule(
  'tend-automatic-account-backups',
  '*/5 * * * *',
  'select private.tend_backup_scheduled_run();'
);

commit;
