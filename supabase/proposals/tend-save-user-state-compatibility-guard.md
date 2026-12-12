# `tend_save_user_state` compatibility guard proposal

## Existing contract (repository source)

The RPC is defined by `supabase/migrations/202610160001_private_tend_accounts.sql`
and replaced by `supabase/migrations/20261109164116_stale_revision_exceptions_p0001.sql`.
Its signature is:

```sql
public.tend_save_user_state(jsonb, bigint, integer)
  -- p_state, p_expected_revision, p_schema_version
returns table (revision bigint, updated_at timestamptz)
```

It is `SECURITY DEFINER`, uses `SET search_path = ''`, requires `auth.uid()`,
and writes only the authenticated user's `public.tend_user_state` row.
`PUBLIC` and `anon` have no execute permission; `authenticated` has execute
permission. Authenticated users have `SELECT` but no direct table write grants.
For a new row it accepts expected revision `0` and inserts revision `1`. For an
existing row it updates only when `revision = p_expected_revision`, increments
the revision, and otherwise raises the existing stale-write exception. The
revision predicate and row update execute atomically.

The Preview payload is stored as the
`state.tend2AuthenticatedEnvelope` JSON member in
`public.tend_user_state.state`. Its envelope shape is
`{ "format": "tend.synthetic-preview", "schemaVersion": N, "data": {...} }`.
The outer account `schema_version` is currently `1`; it is distinct from the
embedded Preview envelope's schema version. The local Preview serializer and
validator support envelope versions through 68. The existing production backup
functions are pinned to versions 65 and 66 by
`202612090001_spark_backup_v66_compatibility.sql`; local v67/v68 are not
supported by those functions until the proposed follow-on
`202612120002_backup_v68_compatibility.sql` is applied.

The application's ordinary save/import path reads the canonical row and then
calls this RPC. The authenticated account-backup restore path is a separate
`public.tend_restore_account_backup(uuid, bigint, bigint, text, uuid)` RPC. It
reconstructs the full `state` and updates `public.tend_user_state` directly,
so protecting only `tend_save_user_state` would leave a restore bypass. The
guard must therefore run on canonical-row writes, including the restore
update. The repository's backup capture/restore definitions currently accept
versions through 66; that does not establish production support for the local
v67/v68 Preview data.

## Proposed compatibility rules

1. Keep the existing RPC signature, implementation, owner, security-definer
   setting, empty search path, grants, authentication, account isolation, and
   revision behavior unchanged.
2. Enforce the guard with a `BEFORE INSERT OR UPDATE` trigger on
   `public.tend_user_state`. This covers the save RPC and direct canonical-row
   updates made by the supported restore RPC in the same transaction. The
   trigger does not grant table writes or alter backup records.
3. Accept only outer account `schema_version = 1`. Reject null, malformed, or
   unsupported outer schemas without changing the row.
4. A missing embedded envelope is valid for legacy/classic-only rows and new
   classic-only accounts. Once a row has an embedded envelope, a save or
   restore that omits it is rejected. An existing malformed envelope also
   blocks replacement; it is not silently discarded.
5. If an envelope is present, require an object with exactly `format`,
   `schemaVersion`, and `data`; require the exact format string, an integer
   `schemaVersion` from 1 through 68 for an existing envelope, and object-valued
   `data`. Migration `202612120001_tend_user_state_compatibility_guard.sql`
   initially accepts incoming versions 65/66. The follow-on
   `202612120002_backup_v68_compatibility.sql` widens this to 65–68 only after
   backup capture, preview, and restore are updated in the same migration.
   Versions 1–64 are not accepted as incoming writes; clients must validate
   and upgrade them before saving. Unsupported future versions are rejected.
   Treat `data` as opaque JSON in SQL; the application continues to perform its
   complete version-specific domain validation. The database guard is a
   compatibility boundary, not a second implementation of the TypeScript
   domain validator.
6. For an existing valid envelope, accept an incoming v65–v68 envelope only
   when its schema version is equal to or newer than the stored version. This
   permits same-version updates and supported upgrades while rejecting older
   versions, omitted envelopes, malformed data, and unsupported/future
   versions. It does not merge payloads or infer missing fields.
7. Backup restore remains a distinct explicit operation with its existing
   source/revision/hash checks and protected pre-restore backup behavior.
   Migration `202612120002_backup_v68_compatibility.sql` validates both the
   outer backup schema and embedded envelope, and returns the payload hash
   required by the client restore contract. It preserves the exact captured
   document rather than rewriting fields in SQL. A v65/v66 backup over an
   account already at v67/v68 is rejected atomically; the SQL restore path does
   not perform an implicit schema upgrade. The client can validate and upgrade
   an older import before an ordinary save, but older-backup restore into a
   newer account remains an explicit conflict until a separately reviewed
   migration path exists. No silent downgrade or field merge is allowed.
8. Use a fixed, non-sensitive compatibility error message and SQLSTATE
   `P0001`. The error must not contain account data. The client should
   distinguish this message from the existing stale-revision `P0001` and
   instruct the user to update/reload a compatible client before retrying.
9. A rejected operation must leave canonical `state`, `revision`, and
   `updated_at` unchanged. For restore, the surrounding transaction must also
   roll back any safety-copy or restore bookkeeping created before the guarded
   update.

## Proposed files and review boundary

- Migration: `supabase/migrations/202612120001_tend_user_state_compatibility_guard.sql`
- Rollback: `supabase/proposals/rollback_202612120001_tend_user_state_compatibility_guard.sql`
- Disposable SQL/PostgREST tests: `supabase/tests/tend_save_user_state_compatibility_guard.sql`
  and `supabase/tests/run-tend-save-user-state-compatibility-guard.sh`
- Backup compatibility migration:
  `supabase/migrations/202612120002_backup_v68_compatibility.sql`
- Backup compatibility rollback:
  `supabase/proposals/rollback_202612120002_backup_v68_compatibility.sql`
- Synthetic v65–v68 capture/preview/restore tests:
  `supabase/tests/tend_backup_v68_compatibility.sql`

The rollback removes only the compatibility trigger and its private helper.
The existing RPC body and canonical data/backups remain unchanged. Removing
the guard restores the older-client overwrite risk.

## Client behavior and deployment order

The local client maps the fixed `TEND_COMPATIBILITY:` server error to a safe,
actionable unsupported-format message for both ordinary saves and explicit
backup restores. It does not expose server-provided state or account contents.
The guard's `P0001` SQLSTATE is also used by the existing stale-write path, so
clients must distinguish the fixed message prefix before classifying a
`P0001` response as stale.

If these migrations are separately approved for production, apply the save
guard first, then the backup v68 compatibility patch, and deploy any compatible
client only after both are active. The first migration adds a private
validation function and a `BEFORE INSERT OR UPDATE` trigger; the second changes
only the reviewed capture, preview, restore, and guard function bodies. Neither
rewrites canonical rows or backup payloads, alters RLS/grants/capacity/retention,
or provisions infrastructure. Existing v65/v66 clients remain compatible
through both migrations. A v67/v68 client is supported only after the second
migration completes. Older open tabs receive a non-sensitive compatibility
error and must reload; unsaved drafts remain governed by the existing conflict
flow and must not be force-saved.

Rollback in reverse order: first apply
`supabase/proposals/rollback_202612120002_backup_v68_compatibility.sql`, which
restores the v65/v66 capture/preview/restore contract and v65/v66 save
predicate without altering stored state; then, if removing the save guard is
also approved, apply
`supabase/proposals/rollback_202612120001_tend_user_state_compatibility_guard.sql`.
The second rollback removes protection and reintroduces older-client overwrite
risk. Neither rollback downgrades or deletes stored data; after rolling back
the v68 function patch, v67/v68 clients must be stopped from saving/restoring
until the compatible functions are reapplied.

Production approval request: authorize exactly these two SQL migrations, in
order:

1. `supabase/migrations/202612120001_tend_user_state_compatibility_guard.sql`
2. `supabase/migrations/202612120002_backup_v68_compatibility.sql`

They install a canonical-row compatibility trigger and update the reviewed
backup capture/preview/restore function bodies. No account data, backups,
recovery copies, RLS, grants, retention, quotas, billing, or infrastructure
will be changed. Do not execute either migration without that explicit
approval. No production operation has been run.

This is a proposal only. No production migration, live account read/write,
backup restore, commit, PR, merge, or deployment is authorized by this file.
