import { describe, expect, it } from 'vitest';
import { preserveSyncRecovery, syncRecoveryPrefix } from '../src/storage/sync-recovery.ts';
import type { PreviewImmutableRecoveryArchive } from '../src/storage/preview-recovery-indexeddb.ts';

describe('immutable sync recovery', () => {
  it('keeps successive revisions and accounts, and reuses an existing copy on retry', async () => {
    const copies = new Map<string, string>();
    const archive: PreviewImmutableRecoveryArchive = {
      addIfAbsent: async (key, raw) => {
        if (copies.has(key)) return 'exists';
        copies.set(key, raw);
        return 'added';
      },
      get: async key => copies.get(key) ?? null,
      getAll: async prefix => [...copies].filter(([key]) => key.startsWith(prefix))
        .map(([key, raw]) => ({ key, raw }))
    };
    await preserveSyncRecovery(archive, 'a', 1, 'first', raw => raw === 'first');
    await preserveSyncRecovery(archive, 'a', 2, 'second', raw => raw === 'second');
    await preserveSyncRecovery(archive, 'b', 1, 'other', raw => raw === 'other');
    expect(await preserveSyncRecovery(archive, 'a', 1, 'retry metadata', raw => raw === 'first'))
      .toBe('first');
    expect(await archive.getAll(syncRecoveryPrefix('a'))).toEqual([
      { key: 'account:a:sync-recovery:1', raw: 'first' },
      { key: 'account:a:sync-recovery:2', raw: 'second' }
    ]);
    await expect(preserveSyncRecovery(archive, 'a', 1, 'different', raw => raw === 'different'))
      .rejects.toThrow('could not be verified');
    expect(copies.get('account:a:sync-recovery:1')).toBe('first');
    expect(copies.get('account:b:sync-recovery:1')).toBe('other');
  });

  it('refuses an archive write that reports success without storing the copy', async () => {
    const archive: PreviewImmutableRecoveryArchive = {
      addIfAbsent: async () => 'added', get: async () => null, getAll: async () => []
    };
    await expect(preserveSyncRecovery(archive, 'a', 1, 'copy', () => true))
      .rejects.toThrow('no account write was attempted');
  });
});
