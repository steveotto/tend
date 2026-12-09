import type { PreviewImmutableRecoveryArchive } from './preview-recovery-indexeddb.ts';

export function syncRecoveryPrefix(accountId: string): string {
  return `account:${accountId}:sync-recovery:`;
}

// IndexedDB's add-only transaction prevents another tab from replacing a copy.
// A retry may reuse an existing copy only after the caller validates its contents.
export async function preserveSyncRecovery(
  archive: PreviewImmutableRecoveryArchive,
  accountId: string,
  revision: number,
  raw: string,
  matches: (saved: string) => boolean
): Promise<string> {
  const key = `${syncRecoveryPrefix(accountId)}${revision}`;
  await archive.addIfAbsent(key, raw);
  const saved = await archive.get(key);
  if (saved === null || !matches(saved)) {
    throw new Error('The new account recovery copy could not be verified. Existing recovery copies were kept; no account write was attempted.');
  }
  return saved;
}
