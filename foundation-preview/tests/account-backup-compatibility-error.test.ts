import { describe, expect, it, vi } from 'vitest';
import {
  createAutomaticAccountBackupApi,
  PreviewAccountBackupError
} from '../src/storage/preview-account-backup.ts';
import type { AutomaticAccountBackupSupabaseClient } from '../src/storage/preview-account-backup.ts';

describe('canonical compatibility errors', () => {
  it('explains safely when a historical backup is rejected by the restore guard', async () => {
    const rpc = vi.fn(async () => ({
      data: null,
      error: {
        code: 'P0001',
        message: 'TEND_COMPATIBILITY: account data must not be exposed'
      }
    }));
    const client = { rpc } satisfies AutomaticAccountBackupSupabaseClient;
    const api = createAutomaticAccountBackupApi(client);

    await expect(api.restore(
      'b0000000-0000-4000-8000-000000000002',
      12,
      8,
      'a'.repeat(64),
      'c0000000-0000-4000-8000-000000000003'
    )).rejects.toMatchObject({
      name: 'PreviewAccountBackupError',
      kind: 'unsupported',
      message: 'This restore conflicts with the account format currently saved. Update Tend to a compatible version and reload before retrying. No restore was applied.'
    } satisfies Partial<PreviewAccountBackupError>);

    expect(rpc).toHaveBeenCalledOnce();
  });
});
