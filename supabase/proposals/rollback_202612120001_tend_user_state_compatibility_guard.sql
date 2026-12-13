begin;

drop trigger if exists tend_user_state_compatibility_guard on public.tend_user_state;
drop function if exists private.tend_guard_user_state_compatibility();
drop function if exists private.tend_validate_user_state_compatibility(jsonb, jsonb);

notify pgrst, 'reload schema';
commit;

-- This rollback changes no canonical state, backups, RPC signature, owner,
-- grants, or security settings. Removing the guard restores the older-client
-- overwrite risk.
