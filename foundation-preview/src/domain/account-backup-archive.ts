import { isValidPersonPhotoDataUrl } from './person-details.ts';
import type { PersonDetails } from './person-details.ts';
import {
  PREVIEW_BACKUP_FORMAT,
  validatePreviewEnvelope
} from './preview-state.ts';
import type { PreviewEnvelope } from './preview-state.ts';
import type { BackupSourceVersion } from './backup-capture.ts';

export const ACCOUNT_BACKUP_ARCHIVE_FORMAT = 'tend.account-backup';
export const ACCOUNT_BACKUP_ARCHIVE_FORMAT_VERSION = 1;
export const BACKUP_ASSET_ORPHAN_GRACE_MS = 24 * 60 * 60 * 1000;

export type BackupPhotoAssetReference = {
  sha256: string;
  byteLength: number;
};

export type BackupArchivePersonDetails = Omit<PersonDetails, 'photoDataUrl'> & {
  photoDataUrl?: string;
  photoAsset?: BackupPhotoAssetReference;
};

export type BackupArchiveSourceDocument = Omit<PreviewEnvelope, 'data'> & {
  data: PreviewEnvelope['data'] & {
    personDetails: BackupArchivePersonDetails[];
  };
};

export type BackupArchivePayload = {
  format: typeof ACCOUNT_BACKUP_ARCHIVE_FORMAT;
  archiveFormatVersion: typeof ACCOUNT_BACKUP_ARCHIVE_FORMAT_VERSION;
  sourceSchemaVersion: number;
  sourceDocument: BackupArchiveSourceDocument;
};

export type BackupPhotoAsset = {
  accountId: string;
  sha256: string;
  byteLength: number;
  dataUrl: string;
};

export type PreparedBackupArchive = {
  accountId: string;
  sourceRevision: number;
  sourceSavedAt: string;
  payload: BackupArchivePayload;
  assets: BackupPhotoAsset[];
};

export type BackupArchiveWriter = {
  ensureAsset: (accountId: string, asset: BackupPhotoAsset) => Promise<BackupPhotoAsset>;
  commitSnapshotAtomically: (input: {
    accountId: string;
    payload: BackupArchivePayload;
    assetKeys: string[];
    label: BackupArchiveLabel;
  }) => Promise<void>;
};

export type BackupArchiveLabel = {
  accountId: string;
  id: string;
  kind: 'daily' | 'block' | 'pre-restore';
  sourceRevision: number;
  sourceSavedAt: string;
  boundaryAt: string | null;
};

export class BackupArchiveError extends Error {
  constructor(
    readonly kind: 'invalid' | 'corrupt' | 'owner' | 'crypto-unavailable',
    message: string
  ) {
    super(message);
    this.name = 'BackupArchiveError';
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function assertAccountId(accountId: string): void {
  if (!accountId.trim() || accountId.includes('/') || accountId.length > 128) {
    throw new BackupArchiveError('invalid', 'A valid account owner is required.');
  }
}

export function backupAssetKey(accountId: string, sha256: string): string {
  assertAccountId(accountId);
  if (!/^[a-f0-9]{64}$/.test(sha256)) {
    throw new BackupArchiveError('invalid', 'The backup asset hash is invalid.');
  }
  return `${accountId}/${sha256}`;
}

export async function sha256DataUrl(dataUrl: string): Promise<string> {
  if (!globalThis.crypto?.subtle) {
    throw new BackupArchiveError(
      'crypto-unavailable',
      'Secure photo hashing is unavailable; the backup was not prepared.'
    );
  }
  const digest = await globalThis.crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(dataUrl)
  );
  return [...new Uint8Array(digest)]
    .map(byte => byte.toString(16).padStart(2, '0'))
    .join('');
}

function cloneEnvelope(envelope: PreviewEnvelope): PreviewEnvelope {
  try {
    return structuredClone(envelope);
  } catch {
    throw new BackupArchiveError('invalid', 'The source snapshot could not be copied safely.');
  }
}

export async function prepareBackupArchive(
  sourceVersion: BackupSourceVersion<PreviewEnvelope>,
  currentDate: string
): Promise<PreparedBackupArchive> {
  const { accountId, revision: sourceRevision, savedAt: sourceSavedAt, document: envelope } = sourceVersion;
  assertAccountId(accountId);
  if (!Number.isSafeInteger(sourceRevision) || sourceRevision < 1
    || !Number.isFinite(Date.parse(sourceSavedAt))) {
    throw new BackupArchiveError('invalid', 'A valid source revision is required.');
  }
  const validation = validatePreviewEnvelope(envelope, currentDate);
  if (!validation.valid) {
    throw new BackupArchiveError(
      'invalid',
      'Only a fully validated source snapshot can be archived.'
    );
  }

  const sourceDocument = cloneEnvelope(envelope);
  const assetsByHash = new Map<string, BackupPhotoAsset>();
  const personDetails: BackupArchivePersonDetails[] = [];

  for (const details of sourceDocument.data.personDetails) {
    const { photoDataUrl, ...withoutPhoto } = details;
    if (photoDataUrl === undefined || photoDataUrl === '') {
      personDetails.push(details);
      continue;
    }
    if (!isValidPersonPhotoDataUrl(photoDataUrl)) {
      throw new BackupArchiveError('invalid', 'A source photo is invalid; no archive was prepared.');
    }

    const sha256 = await sha256DataUrl(photoDataUrl);
    const byteLength = new TextEncoder().encode(photoDataUrl).byteLength;
    const existing = assetsByHash.get(sha256);
    if (existing && existing.dataUrl !== photoDataUrl) {
      throw new BackupArchiveError('corrupt', 'A photo hash collision was detected.');
    }
    if (!existing) {
      assetsByHash.set(sha256, { accountId, sha256, byteLength, dataUrl: photoDataUrl });
    }
    personDetails.push({
      ...withoutPhoto,
      photoAsset: { sha256, byteLength }
    });
  }

  const payload: BackupArchivePayload = {
    format: ACCOUNT_BACKUP_ARCHIVE_FORMAT,
    archiveFormatVersion: ACCOUNT_BACKUP_ARCHIVE_FORMAT_VERSION,
    sourceSchemaVersion: envelope.schemaVersion,
    sourceDocument: {
      ...sourceDocument,
      data: { ...sourceDocument.data, personDetails }
    }
  };
  return {
    accountId,
    sourceRevision,
    sourceSavedAt,
    payload,
    assets: [...assetsByHash.values()]
  };
}

function isBackupPhotoAssetReference(value: unknown): value is BackupPhotoAssetReference {
  return isRecord(value)
    && typeof value.sha256 === 'string'
    && /^[a-f0-9]{64}$/.test(value.sha256)
    && Number.isSafeInteger(value.byteLength)
    && (value.byteLength as number) >= 0;
}

function isBackupArchivePayload(value: unknown): value is BackupArchivePayload {
  if (!isRecord(value)
    || value.format !== ACCOUNT_BACKUP_ARCHIVE_FORMAT
    || value.archiveFormatVersion !== ACCOUNT_BACKUP_ARCHIVE_FORMAT_VERSION
    || !Number.isSafeInteger(value.sourceSchemaVersion)
    || !isRecord(value.sourceDocument)
    || value.sourceDocument.format !== PREVIEW_BACKUP_FORMAT
    || value.sourceDocument.schemaVersion !== value.sourceSchemaVersion
    || !isRecord(value.sourceDocument.data)
    || !Array.isArray(value.sourceDocument.data.personDetails)) return false;

  return value.sourceDocument.data.personDetails.every(details =>
    isRecord(details)
    && (details.photoAsset === undefined || isBackupPhotoAssetReference(details.photoAsset))
    && (details.photoDataUrl === undefined
      || typeof details.photoDataUrl === 'string' && details.photoDataUrl.length === 0)
    && !(details.photoAsset !== undefined && details.photoDataUrl !== undefined)
  );
}

export async function persistBackupArchive(
  writer: BackupArchiveWriter,
  prepared: PreparedBackupArchive,
  label: BackupArchiveLabel
): Promise<void> {
  assertAccountId(prepared.accountId);
  if (!isBackupArchivePayload(prepared.payload)) {
    throw new BackupArchiveError('corrupt', 'The prepared backup document is invalid.');
  }
  if (label.accountId !== prepared.accountId
    || !label.id.trim()
    || label.sourceRevision !== prepared.sourceRevision
    || label.sourceSavedAt !== prepared.sourceSavedAt
    || (label.kind === 'pre-restore'
      ? label.boundaryAt !== null
      : label.boundaryAt === null
        || !Number.isFinite(Date.parse(label.boundaryAt))
        || Date.parse(label.sourceSavedAt) > Date.parse(label.boundaryAt))) {
    throw new BackupArchiveError('invalid', 'The backup label does not match a valid source version.');
  }
  const assetsByHash = new Map<string, BackupPhotoAsset>();
  for (const asset of prepared.assets) {
    if (asset.accountId !== prepared.accountId
      || !isValidPersonPhotoDataUrl(asset.dataUrl)
      || await sha256DataUrl(asset.dataUrl) !== asset.sha256
      || new TextEncoder().encode(asset.dataUrl).byteLength !== asset.byteLength
      || assetsByHash.has(asset.sha256)) {
      throw new BackupArchiveError('corrupt', 'A prepared backup photo failed integrity validation.');
    }
    assetsByHash.set(asset.sha256, asset);
  }

  const referenced = new Map<string, number>();
  for (const details of prepared.payload.sourceDocument.data.personDetails) {
    if (!details.photoAsset) continue;
    const previousLength = referenced.get(details.photoAsset.sha256);
    if (previousLength !== undefined && previousLength !== details.photoAsset.byteLength) {
      throw new BackupArchiveError('corrupt', 'A photo reference has inconsistent size metadata.');
    }
    referenced.set(details.photoAsset.sha256, details.photoAsset.byteLength);
  }
  if (referenced.size !== assetsByHash.size) {
    throw new BackupArchiveError('corrupt', 'The archive has missing or unreferenced photo assets.');
  }
  for (const [sha256, byteLength] of referenced) {
    const asset = assetsByHash.get(sha256);
    if (!asset || asset.byteLength !== byteLength) {
      throw new BackupArchiveError('corrupt', 'The archive does not contain every referenced photo.');
    }
  }

  for (const asset of assetsByHash.values()) {
    const stored = await writer.ensureAsset(prepared.accountId, asset);
    if (stored.accountId !== prepared.accountId
      || stored.sha256 !== asset.sha256
      || stored.byteLength !== asset.byteLength
      || stored.dataUrl !== asset.dataUrl
      || !isValidPersonPhotoDataUrl(stored.dataUrl)
      || await sha256DataUrl(stored.dataUrl) !== stored.sha256
      || new TextEncoder().encode(stored.dataUrl).byteLength !== stored.byteLength) {
      throw new BackupArchiveError('corrupt', 'The stored photo asset failed integrity validation.');
    }
  }
  await writer.commitSnapshotAtomically({
    accountId: prepared.accountId,
    payload: prepared.payload,
    assetKeys: [...referenced.keys()].map(sha256 => backupAssetKey(prepared.accountId, sha256)),
    label
  });
}

export async function restoreBackupArchive(
  payload: unknown,
  assets: readonly BackupPhotoAsset[],
  accountId: string,
  currentDate: string
): Promise<PreviewEnvelope> {
  assertAccountId(accountId);
  if (!isBackupArchivePayload(payload)) {
    throw new BackupArchiveError('corrupt', 'The backup archive document is invalid.');
  }

  const assetsByKey = new Map<string, BackupPhotoAsset>();
  for (const asset of assets) {
    if (asset.accountId !== accountId) {
      throw new BackupArchiveError('owner', 'A photo asset belongs to a different account.');
    }
    const key = backupAssetKey(asset.accountId, asset.sha256);
    if (assetsByKey.has(key)) {
      throw new BackupArchiveError('corrupt', 'The backup contains duplicate asset records.');
    }
    assetsByKey.set(key, asset);
  }

  const personDetails: PersonDetails[] = [];
  for (const details of payload.sourceDocument.data.personDetails) {
    if (!details.photoAsset) {
      personDetails.push(details);
      continue;
    }

    const key = backupAssetKey(accountId, details.photoAsset.sha256);
    const asset = assetsByKey.get(key);
    if (!asset) {
      throw new BackupArchiveError('owner', 'A required photo asset is missing for this account.');
    }
    if (asset.accountId !== accountId) {
      throw new BackupArchiveError('owner', 'A photo asset belongs to a different account.');
    }
    const actualHash = await sha256DataUrl(asset.dataUrl);
    const actualLength = new TextEncoder().encode(asset.dataUrl).byteLength;
    if (!isValidPersonPhotoDataUrl(asset.dataUrl)
      || actualHash !== details.photoAsset.sha256
      || actualHash !== asset.sha256
      || actualLength !== details.photoAsset.byteLength
      || actualLength !== asset.byteLength) {
      throw new BackupArchiveError('corrupt', 'A backup photo failed integrity validation.');
    }
    const { photoAsset: _photoAsset, ...withoutReference } = details;
    personDetails.push({ ...withoutReference, photoDataUrl: asset.dataUrl });
  }

  const restored = {
    ...payload.sourceDocument,
    data: { ...payload.sourceDocument.data, personDetails }
  };
  const validation = validatePreviewEnvelope(restored, currentDate);
  if (!validation.valid) {
    throw new BackupArchiveError('corrupt', 'The restored snapshot failed full validation.');
  }
  return restored;
}

export type BackupAssetManifestEntry = {
  accountId: string;
  sha256: string;
  orphanedAt: string | null;
};

export type BackupAssetRetentionLabel = {
  accountId: string;
  assetKeys: readonly string[];
};

export type BackupAssetCleanupPlan = {
  markOrphaned: string[];
  clearOrphaned: string[];
  deleteAfterGrace: string[];
};

export function planBackupAssetCleanup(
  accountId: string,
  assets: readonly BackupAssetManifestEntry[],
  labels: readonly BackupAssetRetentionLabel[],
  now: string
): BackupAssetCleanupPlan {
  assertAccountId(accountId);
  const nowMs = Date.parse(now);
  if (!Number.isFinite(nowMs)) {
    throw new BackupArchiveError('invalid', 'A valid cleanup time is required.');
  }

  const referenced = new Set<string>();
  for (const label of labels) {
    if (label.accountId !== accountId) continue;
    for (const key of label.assetKeys) {
      if (!key.startsWith(`${accountId}/`)) {
        throw new BackupArchiveError('owner', 'A retained backup references another account.');
      }
      referenced.add(key);
    }
  }

  const plan: BackupAssetCleanupPlan = {
    markOrphaned: [],
    clearOrphaned: [],
    deleteAfterGrace: []
  };
  for (const asset of assets) {
    if (asset.accountId !== accountId) continue;
    const key = backupAssetKey(asset.accountId, asset.sha256);
    if (referenced.has(key)) {
      if (asset.orphanedAt !== null) plan.clearOrphaned.push(key);
      continue;
    }
    if (asset.orphanedAt === null) {
      plan.markOrphaned.push(key);
      continue;
    }
    const orphanedAtMs = Date.parse(asset.orphanedAt);
    if (!Number.isFinite(orphanedAtMs)) {
      throw new BackupArchiveError('corrupt', 'An asset has an invalid orphan timestamp.');
    }
    if (orphanedAtMs + BACKUP_ASSET_ORPHAN_GRACE_MS <= nowMs) {
      plan.deleteAfterGrace.push(key);
    }
  }
  return plan;
}
