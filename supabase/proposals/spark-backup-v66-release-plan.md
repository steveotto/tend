# Exact production approval proposal: Spark backup compatibility M3

Status: exact package approved by the owner on December 9, 2026. Production
application and metadata verification are pending. The unchanged approved SQL
is now tracked under `supabase/migrations/`.

## Why this is required

The Spark connection choice uses saved document version 66. Existing backup
capture and historical Restore accept only version 65. Deploying the frontend
first would leave new documents outside the backup capture contract.

## Exact scope

Execute `202612090001_spark_backup_v66_compatibility.sql` once as the existing
`postgres` executor. SHA-256:
`a6d37b383ae02bdf8cd431f6991f2efc8ef4c8c87c0cff0aaf1b81fbd138b618`.

The single transaction changes three version predicates in two existing
functions: private capture and authenticated historical Restore. Both 65 and
66 become supported. Exact old/new function bodies are pinned; unexpected
installed code aborts. Owners, grants, SECURITY DEFINER, empty search paths,
worker restrictions, and every capacity value are verified unchanged. The
previously reviewed temporary executor membership is revoked before commit.

No account Restore is executed. No account, recovery copy, backup label,
payload, photo, table, index, policy, billing setting or capacity limit is
changed or deleted. The outer canonical document version remains 1. Existing
protected-copy retention and rotation behavior is unchanged.

## Execution and verification order

1. Run `spark-backup-v66-readonly-checks.sql` as postgres. It reads catalog,
   migration-history and backup configuration metadata only, not account data.
   Both definitions must be `baseline-v65-only`, with worker ownership, fixed
   empty search paths and no PUBLIC/anon execution. Capture is not executable
   by authenticated; Restore is. Retention/M1/M2 counts must each be 1; M3 0.
   Worker restrictions and original ADMIN-only supabase_admin membership must
   match the prior production postchecks. Capacity limits must be the existing
   128 MiB total / 32 MiB per account / 405692000 database bytes / 256 MiB monthly
   response bytes. Backups must remain enabled.
2. Apply only the exact hashed compatibility SQL, without an outer transaction.
3. Repeat the same read-only check. Both definitions must now report
   `exact-v65-v66-package`; all other metadata/configuration must match the
   precheck, with no effective worker SET/USAGE or temporary self grant left.
4. Only after those checks pass, execute
   `spark-backup-v66-history-after-postchecks.sql`. It verifies the exact new
   function bodies and predecessor, records only version 202612090001, and is
   safe to retry. Repeat read-only checks: each of the four history counts is 1.
5. Merge/deploy the application only after required CI and these production
   metadata checks pass; verify the served build revision and assets. Do not
   use a live account Restore as a deployment test.

## Synthetic verification

The integration runner exercises version 65 and 66 fixtures, including mixed
versions across historical restore and protected recovery checkpoints. Existing
photo/hash integrity, quota refusal, stale revision, idempotency, concurrency,
retention and two-copy safety checks remain in force. PostgreSQL 17 restricted
executor tests inject failure during the second function replacement, assert
both definitions roll back, then verify successful application and safe reapply
refusal, unchanged backup counts/configuration/ACLs, membership cleanup, and
idempotent history recording. Missing, string and unsupported version values
were separately verified to fail closed in a disposable database.

No live records were used in these tests. Production account-specific backup
contents have not been independently inspected.

## Rollback

An error inside the migration transaction rolls back both replacements and
all temporary permissions. Stop on any pre/postcheck mismatch; do not deploy.
The additive 65/66 support can remain installed if the frontend release is
held. Before any v66 writes, restoring the old pinned definitions/frontend is
possible only as a separately reviewed rollback. After v66 writes, retain
compatibility and use a forward fix; never discard data, downgrade guards
blindly, or restore accounts to roll back a presentation release.
