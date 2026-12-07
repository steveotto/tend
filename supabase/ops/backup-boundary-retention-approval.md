# Backup boundary-retention proposal

**Status:** isolated review package only. No production connection, migration, configuration change, migration-history write, or deployment was performed. No authorized Supabase deployment session was identified.

## Approval scope

Approve only the forward-only migration `202612070002_backup_boundary_retention_proposal.sql`, including the per-account limit change from **8,388,608 bytes to exactly 33,554,432 bytes (32 MiB)**. The existing aggregate cap remains **134,217,728 bytes (128 MiB)**. The database-size limit (405,692,000 bytes), monthly response budget (268,435,456 bytes), five-day retention, photo deduplication, and cleanup grace period are unchanged. No document-format migration, incremental backup, Snooze, service deployment, billing, plan, compute, spend-cap, or infrastructure change is included.

The migration has a single transaction. It creates capture-gap and compacted-source metadata, preserves known gaps, compacts only eligible intermediate source history after due boundaries are processed, and keeps labeled/protected revisions and the newest source. This remains full-snapshot backup storage: it does not introduce immutable section sharing, record-level sharing, or incremental change logs. Compacted metadata can be restored for 24 hours only while its payloads remain available. A scheduler no-op does not clear a prior capture failure or advance the last successful capture time.

The migration also replaces `tend_backup_capture_source` with a pre-write capacity guard: it checks current database and backup-relation usage plus the incoming JSON size and a 1 MiB write-safety margin before externalizing photos or inserting a payload. This was added after PostgreSQL 17 testing showed that a rejected post-insert transaction could leave physical relation allocation above the configured relation limit. The final post-write check remains. The margin is conservative, can reject captures before logical payload usage reaches 128 MiB, and is not a universal capacity guarantee.

The package temporarily enables the exact executor's membership options for `tend_backup_worker` only when needed, temporarily grants the worker `CREATE` on `private` and `public` to transfer function ownership, restores the executor's original membership rows/options, and revokes the temporary schema grants before commit. Any failure—including an injected DDL error—rolls the whole migration transaction back. The migration refuses to proceed if the worker already has schema `CREATE`, if the executor lacks the necessary access, or if the expected source-table ownership is absent.

## Exact package and provenance

The complete executable SQL is in `supabase/migrations/202612070002_backup_boundary_retention_proposal.sql`; it contains no placeholders. The version is `202612070002` because PR #276 uses the conflicting `202612070001` version for v66 backup compatibility. It depends on the existing backup migrations through `202612060001_backup_preview_contract.sql`, which must already be applied. This package does not apply or record those prerequisite migrations.

The isolated review branch `backup-boundary-retention-pr` was created directly from current `origin/main`, commit `c0658eee1d645e7d6245acf6b78bfc8532aeff15`. The existing backup source migrations have no diff from that base. The migration and app-resilience changes are the changes in this review package. The implementation source commit is `3f79e9a8c8d44fe6c536bacddbad030474b390b7`.

The previously reported migration SHA-256 `b7d06a654fd0a561fe52b59a421c4705f56039d00924248b5dd3a0709d430d71` is superseded: the migration was extended with the tested temporary-authority wrapper, worker schema-`CREATE` grant/revoke, and exact membership restoration. The exact final package tested on PostgreSQL 17.11 and the separately prepared, unexecuted read-only preflight query have these SHA-256 values:

| File | SHA-256 |
|---|---|
| `supabase/migrations/202612070002_backup_boundary_retention_proposal.sql` | `27572a0e3cf3e1a38839d6363073400d0cd976bf3bf03cf18ac45a06d9c92944` |
| `supabase/ops/backup-boundary-retention-preflight.sql` (read-only; not run) | `bc6b0b401edec236ccca738c329b00ba3c210bd90e27aef806dcf5acb9bcde5f` |
| `supabase/tests/automatic_account_backups.sql` | `fb1b6546875318def9d36d64282e6d1dcb9612776568a1dca98f4b569945989d` |
| `supabase/tests/automatic_account_backup_retention_proposal.sql` | `8ced7b787393ea919f13fa2bf9833a4b3011c4d4f8737a723747bf746f2ddfbc` |
| `supabase/tests/automatic_account_backup_retention_capacity_setup.sql` | `ca7d00cb8b9070a2bff9560fda17d4d20fc68fbf9550234aa4465dc1e1a23006` |
| `supabase/tests/automatic_account_backup_retention_capacity.sql` | `d2c3acef858d3e374069397ffa7dc2b6ccd1eb1408edb78fb002bd87032f1654` |
| `supabase/tests/automatic_account_backup_retention_concurrency.sh` | `5688840695227acc28fd10a070012b93df81f08ecb85ca8fe44a18708f1cc33c` |
| `supabase/tests/automatic_account_backup_owner_transfer.sql` | `c3beccbdca1107276aff8411851786a435ff763a9c93ab048d2d3205925bba1d` |
| `supabase/tests/automatic_account_backup_retention_wrapper_setup.sql` | `79d443993975328ceabe8ae30f4051acc3c8ab4a9a349400be70c730c83cfdf0` |
| `supabase/tests/automatic_account_backup_retention_wrapper_assertions.sql` | `ac560df4520aef5cf243a8c5e4ff33c85ea9fce19a69cbb70e52f96c1b3a002e` |
| `supabase/tests/automatic_account_backup_retention_rollback_assertions.sql` | `35cfc87a894324ff104f28181ea2edcf75d4a08ca50689bde3cf79559efab696` |
| `supabase/tests/run-automatic-account-backups.sh` | `3b2eb804c903cfb7b82c60ea2e975d13bbb04e70b28b3e9d2e41947204f2eef8` |
| `supabase/tests/run-automatic-account-backups.sh` | `49fb3bdcbbf5b8ea678e5f44e63010281a572f74422a8c6d7990f3ba381e7514` |
| `supabase/tests/run-automatic-account-backup-rpc.sh` | `df53cac2f86a9a9c3f6f3b6c52fd9f9fbc619706fd53bba4608fff2ff94ec91c` |
| `supabase/tests/automatic_account_backup_retention_rollback_assertions.sql` | `39d295193cc7ab2ae9fbb4c142f069a7a582c1a0eb3f4122882206ee6c9997b8` |
| `supabase/tests/automatic_account_backup_retention_wrapper_assertions.sql` | `ffbd8b3104cb2497d1f4eec59c804cfe06ed9d6a900ae28be387a110acc9d34d` |
| `supabase/tests/automatic_account_backup_retention_wrapper_execute.sql` | `4e76e8f3b0e4ae652e14278bb2be917a230cef5baf4b2b116ff3637a6efcde0b` |
| `supabase/tests/automatic_account_backup_retention_wrapper_setup.sql` | `e70b438d8f165d27357f82335924e8a52472286c5e38d1aed7da715b5f43fcfd` |

## PostgreSQL 17.11 validation

The final assembled migration and test runner passed on the official disposable `postgres:17.11` image (`server_version_num = 170011`; image digest `sha256:ff87138949ad9a46f32ff23bd6852b52ce024a13dffe9b4087be98292cdd3b4f`). The runner covered successful application, injected-error transaction rollback, safe rejection of repeat application without partial configuration changes, concurrency, boundary/gap and scheduler behavior, payload/photo integrity, account isolation, permissions, ownership, worker membership cleanup, the 24-hour restore helper and expiry behavior, and capacity checks in a separate clean database. The wrapped-executor test exercised both a self-granted membership row and a separate grantor row, then compared the exact membership rows/options and schema `CREATE` privileges after rollback and successful application. The physical guard test checked the complete ten-relation set, including both new metadata tables; `pg_total_relation_size` includes each relation's indexes and TOAST allocation.

The migration and executable test harness have not changed since that successful run. Only this review document and the separately prepared, unexecuted read-only preflight query were added afterward; the preflight query was not run against production or the disposable database.

Measured results:

| Measure | PostgreSQL 17.11 result |
|---|---:|
| Required retained labels: 38 labels, including five daily labels, up to 32 time-block labels, and a protected backup | 14,813,863 bytes |
| Transition peak: 68 retained snapshots | 26,418,193 bytes |
| Payload bytes after the tested cleanup grace phase | 11,604,330 bytes |
| Shared photo bytes | 115,045 bytes |
| Existing 8 MiB-cap comparison | 21 accepted / 17 rejected snapshots |
| Final account bytes in the boundary test | 8,238,076 bytes |
| Four-account capacity workload: accepted logical backup bytes | 126,926,122 bytes |
| Remaining under the 128 MiB logical cap in that workload | 7,291,606 bytes |
| Backup relation allocation | 132,751,360 bytes |
| Remaining under the 128 MiB relation threshold | 1,466,368 bytes |
| Database size | 141,031,091 bytes of 405,692,000; 264,660,909 bytes remain |
| Per-account bytes | 33,375,201; 33,375,201; 33,375,201; 26,800,519 |
| Per-account headroom under 32 MiB | 179,231; 179,231; 179,231; 6,753,913 bytes |
| Accepted frequent changed saves | 86; 86; 86; 69 (385 KB-class documents, one deduplicated shared photo per account) |

Measured headroom for the distinct workloads:

| Workload / constraint | Usage | Headroom |
|---|---:|---:|
| One account, 38 required labels under proposed 32 MiB account limit | 14,813,863 bytes (14.128 MiB) | 18,740,569 bytes (17.872 MiB) |
| One account, 68-snapshot transition peak under proposed 32 MiB account limit | 26,418,193 bytes (25.194 MiB) | 7,136,239 bytes (6.806 MiB) |
| Four accounts, aggregate logical bytes under 128 MiB | 126,926,122 bytes (121.046 MiB) | 7,291,606 bytes (6.954 MiB) |
| Four accounts, aggregate physical backup relations under 128 MiB | 132,751,360 bytes (126.602 MiB) | 1,466,368 bytes (1.398 MiB) |
| First three four-account accounts, each under 32 MiB | 33,375,201 bytes (31.829 MiB) | 179,231 bytes (0.171 MiB) per account |
| Fourth four-account account, under 32 MiB | 26,800,519 bytes (25.559 MiB) | 6,753,913 bytes (6.441 MiB) |
| Separate 8 MiB-cap boundary case | 8,238,076 bytes (7.856 MiB) | 150,532 bytes (0.144 MiB) under the existing cap |

`maximum_total_bytes` is the same configured **134,217,728-byte** value used by two distinct guards: aggregate logical payload bytes, and the physical sum of ten backup relations measured by `pg_total_relation_size`. The physical sum includes each relation's indexes and TOAST allocation; the ten relations are assets, payloads, payload-to-asset references, source versions, labels, settings, status, response usage, capture gaps, and compacted-source metadata. The 1 MiB pre-write safety margin is additional to the incoming document estimate; it does not change the configured threshold. The separate per-account logical budget is 33,554,432 bytes. The overall database limit remains 405,692,000 bytes and is checked with `pg_database_size`; the monthly response budget remains 268,435,456 bytes and limits response serialization, not stored backups.

Logical byte accounting sums archived snapshot `document_bytes` and deduplicated asset bytes. It intentionally does not credit PostgreSQL JSONB/TOAST compression, so it is conservative for payload quotas, but it does not account for indexes, page slack, and all relation overhead. The physical guard covers those relation structures, while the overall database limit covers the database as a whole. Reaching either logical or physical storage guard rejects capture with a capacity error; reaching the overall database limit also rejects capture. Reaching the monthly response budget fails a response with `Automatic backup response budget reached`. No safeguard deletes backups to make room.

The four-account physical headroom of 1,466,368 bytes (about 1.398 MiB) is small. Index/TOAST growth, page allocation, temporary insertion overhead, and concurrent/retried operations can consume it; the 1 MiB pre-write margin reduces risk but does not guarantee every capture fits. The capacity test rejected three saves at the per-account limit and the next aggregate-constrained save. The first three accounts were within 179,231 bytes of their per-account cap, so one further changed 385 KB-class save would be rejected. Larger documents, more photos, more accounts, or different index/TOAST behavior can reach a limit sooner. The measured workload is not a universal capacity guarantee.

The PostgreSQL 14 comparison supplied by the earlier prototype was 14,813,863 bytes for required labels, 26,418,193 bytes for the transition peak, and 21 accepted / 17 rejected snapshots under the 8 MiB cap. The PostgreSQL 17.11 measurements match those values for the same scenarios; this does not establish identical behavior for all workloads.

## Production preconditions and postchecks

No production checks were run. After separate approval, run this **read-only preflight** before applying anything. The exact standalone query is also included as [`backup-boundary-retention-preflight.sql`](backup-boundary-retention-preflight.sql). It reads only migration metadata, capacity settings, role memberships, schema/table privileges, and object owners; it never reads account state, backup payloads, or photos. Stop if a required migration is absent, `202612070002` is already recorded, any limit differs, or the authority checks do not match the tested executor path.

```sql
with expected(version, purpose, must_be_applied) as (
  values
    ('202612050001', 'automatic account backups', true),
    ('202612050002', 'backup worker schema access', true),
    ('202612050003', 'backup RPC permissions', true),
    ('202612060001', 'backup preview contract', true),
    ('202612070002', 'boundary retention proposal', false)
)
select expected.version,
       expected.purpose,
       expected.must_be_applied,
       migrations.version is not null as is_applied
  from expected
  left join supabase_migrations.schema_migrations migrations
    on migrations.version = expected.version
 order by expected.version;

select current_user as executor,
       executor.rolsuper as executor_is_superuser,
       worker.rolsuper as worker_is_superuser,
       worker.rolbypassrls as worker_bypasses_rls,
       has_schema_privilege(current_user, 'private', 'usage') as executor_private_usage,
       has_schema_privilege(current_user, 'private', 'create') as executor_private_create,
       has_schema_privilege(current_user, 'public', 'usage') as executor_public_usage,
       has_schema_privilege(current_user, 'public', 'create') as executor_public_create,
       has_schema_privilege(current_user, 'auth', 'usage') as executor_auth_usage,
       has_schema_privilege('tend_backup_worker', 'private', 'usage') as worker_private_usage,
       has_schema_privilege('tend_backup_worker', 'private', 'create') as worker_private_create,
       has_schema_privilege('tend_backup_worker', 'public', 'usage') as worker_public_usage,
       has_schema_privilege('tend_backup_worker', 'public', 'create') as worker_public_create,
       has_table_privilege(current_user, 'auth.users', 'references') as executor_auth_user_references,
       has_table_privilege(current_user, 'private.tend_backup_capacity', 'select') as executor_capacity_select,
       has_table_privilege(current_user, 'private.tend_backup_capacity', 'update') as executor_capacity_update,
       has_table_privilege('tend_backup_worker', 'private.tend_backup_capacity', 'update') as worker_capacity_update,
       has_table_privilege(current_user, 'private.tend_backup_source_versions', 'select') as executor_source_select,
       has_table_privilege('tend_backup_worker', 'private.tend_backup_source_versions', 'select') as worker_source_select,
       pg_has_role(current_user, 'tend_backup_worker', 'usage') as executor_worker_inherit,
       pg_has_role(current_user, 'tend_backup_worker', 'set') as executor_can_set_worker,
       has_schema_privilege(current_user, 'supabase_migrations', 'usage') as migration_schema_usage,
       has_table_privilege(current_user, 'supabase_migrations.schema_migrations', 'select') as migration_history_select,
       has_table_privilege(current_user, 'supabase_migrations.schema_migrations', 'insert') as migration_history_insert,
       (select pg_get_userbyid(relation.relowner)
          from pg_catalog.pg_class relation
         where relation.oid = 'private.tend_backup_source_versions'::regclass)
         as source_versions_owner
  from pg_catalog.pg_roles executor
  cross join pg_catalog.pg_roles worker
 where executor.rolname = current_user
   and worker.rolname = 'tend_backup_worker';

select maximum_total_bytes as aggregate_logical_and_relation_threshold_bytes,
       maximum_account_bytes as per_account_logical_limit_bytes,
       maximum_database_bytes as overall_database_limit_bytes,
       maximum_response_bytes_per_month as monthly_response_budget_bytes,
       enabled
  from private.tend_backup_capacity
 where singleton;

select pg_catalog.pg_get_userbyid(membership.member) as member,
       pg_catalog.pg_get_userbyid(membership.grantor) as grantor,
       membership.admin_option,
       membership.inherit_option,
       membership.set_option
  from pg_catalog.pg_auth_members membership
 where membership.roleid = 'tend_backup_worker'::regrole
   and membership.member = current_user::regrole
 order by membership.grantor;

select object_name, owner_name
  from (
    select 'private.tend_backup_capacity'::text as object_name,
           pg_catalog.pg_get_userbyid(relation.relowner) as owner_name
      from pg_catalog.pg_class relation
     where relation.oid = 'private.tend_backup_capacity'::regclass
    union all
    select 'private.tend_backup_source_versions',
           pg_catalog.pg_get_userbyid(relation.relowner)
      from pg_catalog.pg_class relation
     where relation.oid = 'private.tend_backup_source_versions'::regclass
    union all
    select 'private.tend_backup_status',
           pg_catalog.pg_get_userbyid(relation.relowner)
      from pg_catalog.pg_class relation
     where relation.oid = 'private.tend_backup_status'::regclass
  ) objects
 order by object_name;
```

Expected history: the four prerequisite versions are applied, while `202612070002` is absent. Expected current settings are 134,217,728 aggregate bytes, 8,388,608 per account, 405,692,000 overall database bytes, and 268,435,456 monthly response bytes. The worker must not already have `CREATE` on either schema. For the tested restricted executor path, the executor has private/public/auth usage, private/public `CREATE`, `auth.users` REFERENCES, and a valid worker ADMIN membership; the membership options may initially prevent inherit/SET because the migration temporarily adjusts and restores them. The executor or worker must have capacity UPDATE authority, and the source-version table must be owned by the executor or worker. A superuser follows the tested superuser path. The earlier capability results supplied for `postgres` showed migration-schema `USAGE` and history-table `INSERT`, but they do not prove these separate requirements, the live limits, or current ownership. This query has not been run against production.

Only after explicit approval and a clean preflight, execute the complete migration file once in the target project's Supabase SQL Editor, using the authorized `postgres` database role. Do not trim the file, split its transaction, run a deployment command, or apply any other migration. Preserve the full result output. The migration contains the temporary permission wrapper and cleanup; do not make manual role or schema grants around it.

After it commits, and before writing migration history, run these **read-only postchecks**:

```sql
select maximum_total_bytes,
       maximum_account_bytes,
       maximum_database_bytes,
       maximum_response_bytes_per_month,
       enabled
  from private.tend_backup_capacity
 where singleton;

select namespace.nspname || '.' || function.proname as function_name,
       pg_catalog.pg_get_userbyid(function.proowner) as function_owner
  from pg_catalog.pg_proc function
  join pg_catalog.pg_namespace namespace on namespace.oid = function.pronamespace
 where function.oid in (
    'private.tend_backup_resolve_capture_gaps()'::regprocedure,
    'private.tend_backup_relation_bytes()'::regprocedure,
    'private.tend_backup_capture_source(uuid,bigint,integer,timestamptz,text,jsonb)'::regprocedure,
    'private.tend_backup_record_failure(uuid,text,timestamptz)'::regprocedure,
    'private.tend_backup_after_account_save()'::regprocedure,
    'private.tend_backup_capture_boundary(uuid,text,date,text,text,text,timestamptz)'::regprocedure,
    'private.tend_backup_compact_source_versions(uuid,timestamptz)'::regprocedure,
    'private.tend_backup_restore_compacted_source_versions(timestamptz)'::regprocedure,
    'private.tend_backup_dispatch(timestamptz)'::regprocedure,
    'public.tend_initialize_account_backups(text)'::regprocedure
 )
 order by function_name;

select pg_catalog.has_schema_privilege(
         'tend_backup_worker', 'private', 'create'
       ) as worker_private_create,
       pg_catalog.has_schema_privilege(
         'tend_backup_worker', 'public', 'create'
       ) as worker_public_create,
       pg_catalog.has_function_privilege(
         'authenticated',
         'private.tend_backup_dispatch(timestamptz)',
         'execute'
       ) as authenticated_can_dispatch,
       pg_catalog.has_function_privilege(
         'postgres',
         'private.tend_backup_dispatch(timestamptz)',
         'execute'
       ) as postgres_can_dispatch;

select private.tend_backup_relation_bytes() as guarded_relation_bytes,
       sum(pg_catalog.pg_total_relation_size(
         pg_catalog.to_regclass(pg_catalog.format('private.%I', relation_name))
       ))::bigint as independently_summed_relation_bytes
  from (values
    ('tend_backup_assets'),
    ('tend_backup_payloads'),
    ('tend_backup_payload_assets'),
    ('tend_backup_source_versions'),
    ('tend_backup_labels'),
    ('tend_backup_settings'),
    ('tend_backup_status'),
    ('tend_backup_response_usage'),
    ('tend_backup_capture_gaps'),
    ('tend_backup_compacted_source_versions')
  ) as relations(relation_name);

select count(*) as unresolved_gap_count
  from private.tend_backup_capture_gaps
 where resolved_at is null;

select state,
       last_error_code,
       count(*) as account_count,
       count(last_success_at) as accounts_with_successful_capture
  from private.tend_backup_status
 group by state, last_error_code
 order by state, last_error_code;

select version
  from supabase_migrations.schema_migrations
 where version = '202612070002';
```

The capacity result must be 134,217,728 aggregate and per-account 33,554,432, with database and response limits unchanged. All listed functions must be owned by `tend_backup_worker`; the worker must have no `CREATE` on either schema, authenticated users must not be able to dispatch the scheduler, and the guard function's result must equal the independent ten-relation sum. Every retained migration-history result for `202612070002` must still be absent at this point. Review the gap/status aggregates without treating unresolved historical gaps as repaired or a no-op scheduler run as successful capture. Do not copy account identifiers, payloads, or status rows into a report.

Only after the migration has committed and every postcheck above passes, record this one migration version—never before:

```sql
insert into supabase_migrations.schema_migrations (version, name)
values ('202612070002', 'backup_boundary_retention_proposal');
```

Then run this **read-only history verification** and require exactly one row:

```sql
select version, name, count(*) over () as matching_rows
  from supabase_migrations.schema_migrations
 where version = '202612070002';
```

This history insert and verification are future operator steps, not part of this local task; neither was run. If the version already exists at any stage, do not insert again.

### Later production sequence

These are instructions for a separately approved future change; they were not performed here.

1. Run `backup-boundary-retention-preflight.sql` read-only. Confirm the four prerequisite versions are applied, `202612070002` is absent, live limits and executor authority match the expected values, and the worker/source-table ownership is correct. **Pause** and review the complete results; stop on any mismatch.
2. In the approved project's Supabase SQL Editor, execute the entire `202612070002_backup_boundary_retention_proposal.sql` file exactly once as the authorized `postgres` database role. Do not split the transaction or make manual grants. **Pause** and retain the complete result before checking anything else.
3. Run all read-only postchecks above. Confirm the 32 MiB account limit, unchanged aggregate/database/response thresholds, expected function owners, no temporary worker `CREATE`, the complete relation-size sum, unchanged membership options, and that no migration-history row exists yet. **Pause**; do not record history unless every check passes.
4. Only after explicit confirmation that stage 3 passed, insert exactly version `202612070002` with name `backup_boundary_retention_proposal`. Then run the history verification and require exactly one matching row. **Pause** if the insert or verification differs; never mark an unapplied or failed migration as applied.
5. Recheck final capacity values, function ownership, worker permissions, and migration history. Before the migration commits, any SQL error rolls back all its changes. After commit, transaction rollback is unavailable: the 24-hour helper can restore only compacted source metadata while payloads remain; after expiry or missing payloads, intermediate source metadata is unrecoverable. Do not attempt a live restore or delete/overwrite backups as recovery.

## Execution authority and recovery

On disposable PostgreSQL 17.11, the migration was tested as superuser `postgres` and as a restricted executor. The latter already had ADMIN on `tend_backup_worker` but lacked INHERIT/SET; the migration temporarily enabled only the executor's own membership row, and restored the exact pre-existing grantor rows and flags before commit. It also temporarily granted `CREATE` to `tend_backup_worker` on `private` and `public` so the target role could own newly created functions, then revoked both grants. Tests verified worker-owned function identities, no worker schema `CREATE`, no extra scheduler execution rights, and exact membership cleanup after both injected rollback and successful application. No persistent permission or ownership change to the worker role is intended.

No authorized Supabase deployment session was identified for this task. The complete tested method is the SQL Editor procedure above, subject to future explicit approval and the fresh read-only preflight; no production query or mutation was performed here. If the preflight does not match the tested superuser or restricted-executor path, stop. Do not improvise or create a persistent grant.

Before transaction commit, any SQL error rolls back the configuration change and all DDL/DML in the migration; do not record history. After commit, transaction rollback is no longer available. First run the postchecks and do not record history if they fail. The 24-hour helper can restore only compacted source metadata while the corresponding payloads remain available; it is not a full migration rollback. After the 24-hour rollback window and cleanup grace, intentionally compacted intermediate source history is unrecoverable. Labeled, protected, newest, and unresolved-gap records are retained by the proposal. Capacity errors and unknown historical gaps remain explicit; a later successful capture does not repair or prove completeness of older history.

## Separate GitHub deployment record

The accidental GitHub deployment record `8358236105` is unrelated to this package. Read-only inspection found environment `production`, ref `main`, SHA `c0658eee1d645e7d6245acf6b78bfc8532aeff15`, task `deploy`, and zero deployment-status records; GitHub's `production_environment` flag on the record is false. Two successful workflow runs exist on that SHA at 04:12Z, hours before this record was created at 19:21Z; no status or linkage demonstrates that either run completed this deployment. The record is not evidence that the retention migration or application was deployed. It was not deleted, edited, or otherwise changed.

## Approval requested

Review and approve only `202612070002_backup_boundary_retention_proposal.sql` and its exact per-account limit change to 33,554,432 bytes, with the aggregate cap fixed at 134,217,728 bytes. Withhold production application if the fresh preflight differs from the tested baseline, the package hash is not the reviewed hash, or the physical/logical headroom is inadequate for the current workload. No production application, history write, deletion, deployment, account-data change, or billing/infrastructure action is included in this local PR.
