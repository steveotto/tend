begin;

-- Keep restore_upgraded_state_hash as audit metadata; this rollback only
-- removes the explicit upgrade RPC and does not alter account or backup data.
drop function if exists public.tend_restore_account_backup_upgrade(
  uuid,
  bigint,
  bigint,
  text,
  uuid,
  jsonb
);
revoke execute on function private.tend_validate_user_state_compatibility(jsonb, jsonb)
  from tend_backup_worker;

notify pgrst, 'reload schema';
commit;
