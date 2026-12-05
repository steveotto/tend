export type BackupSourceVersion<T> = {
  accountId: string;
  revision: number;
  savedAt: string;
  document: T;
};

export type BackupCaptureBoundary = {
  accountId: string;
  id: string;
  at: string;
};

export type BackupBoundarySelection<T> =
  | {
      kind: 'selected';
      boundaryId: string;
      version: BackupSourceVersion<T>;
    }
  | {
      kind: 'unavailable';
      boundaryId: string;
      reason: 'no-source-version-at-or-before-boundary';
    };

export class BackupCaptureError extends Error {
  constructor(
    readonly kind: 'invalid' | 'ambiguous',
    message: string
  ) {
    super(message);
    this.name = 'BackupCaptureError';
  }
}

export function selectBackupBoundaryVersion<T>(
  versions: readonly BackupSourceVersion<T>[],
  boundary: BackupCaptureBoundary
): BackupBoundarySelection<T> {
  if (!boundary.accountId.trim() || !boundary.id.trim() || !Number.isFinite(Date.parse(boundary.at))) {
    throw new BackupCaptureError('invalid', 'A valid account and capture boundary are required.');
  }
  const boundaryTime = Date.parse(boundary.at);
  const accountVersions = versions.filter(version => version.accountId === boundary.accountId);
  const seenRevisions = new Set<number>();
  for (const version of accountVersions) {
    if (!Number.isSafeInteger(version.revision) || version.revision < 1
      || !Number.isFinite(Date.parse(version.savedAt))) {
      throw new BackupCaptureError('invalid', 'A source revision in the capture journal is invalid.');
    }
    if (seenRevisions.has(version.revision)) {
      throw new BackupCaptureError('ambiguous', 'A source revision appears more than once in the capture journal.');
    }
    seenRevisions.add(version.revision);
  }

  const eligible = accountVersions
    .filter(version => Date.parse(version.savedAt) <= boundaryTime)
    .sort((left, right) =>
      Date.parse(right.savedAt) - Date.parse(left.savedAt)
      || right.revision - left.revision
    );
  const version = eligible[0];
  if (!version) {
    return {
      kind: 'unavailable',
      boundaryId: boundary.id,
      reason: 'no-source-version-at-or-before-boundary'
    };
  }
  return { kind: 'selected', boundaryId: boundary.id, version };
}
