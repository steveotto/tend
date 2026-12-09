# Restore migration executor wrapper review

Base: PR #282 head `bcd4db93c028c62ae7f5e2e819e2583fb7505cfc`

Revised package:

- M1: `supabase/migrations/202612080001_historical_backup_restore.sql`
- M1 SHA-256: `95dc3959edf414e25f56edc013c547fd40385870bfb8341e1543ec43368d7917`
- M2: `supabase/migrations/202612080002_protected_restore_rotation.sql`
- M2 SHA-256: `a253778c8517c632c35b40b9872c6a658afe3af3e4329cf4cb9acf7b7428cd2a`
- Test: `supabase/tests/run-restore-migration-wrapper-review.sh`

Execution order:

1. Apply M1 `202612080001_historical_backup_restore.sql`.
2. Run M1 postchecks and exact membership/schema verification.
3. Apply M2 `202612080002_protected_restore_rotation.sql`.
4. Run M2 postchecks and exact membership/schema verification.

The wrapper only changes executor role handling:

- Requires PostgreSQL 16+.
- For a non-superuser, requires exactly the reviewed direct `tend_backup_worker`
  membership granted by `supabase_admin`, with `ADMIN=true`, `INHERIT=false`,
  and `SET=false`.
- Requires the worker to remain non-login, `NOINHERIT`, non-superuser,
  `NOBYPASSRLS`, and without public/private schema `CREATE`.
- Adds a transaction-scoped worker membership with `ADMIN=false`,
  `INHERIT=true`, `SET=true`.
- Revokes only that temporary membership before commit.
- Verifies the original membership, schema privileges, worker restrictions,
  function/table ownership, and authenticated-only RPC grants remain intact.
- A superuser-only compatibility path is retained for disposable/setup
  compatibility; the approved non-superuser executor path is fail-closed.

Restore logic outside the wrapper blocks is unchanged. The migration package
must remain unapproved for production until hash review and explicit approval.

Disposable test runner:

```bash
bash supabase/tests/run-restore-migration-wrapper-review.sh
```

The runner uses PostgreSQL `17.11` in a disposable Docker container and verifies:

- M1 success and membership/schema cleanup.
- M1 injected failure and transaction rollback.
- M2 success and membership/schema cleanup.
- M2 injected failure and transaction rollback.
- Worker-owned Restore functions and canonical table ownership.
