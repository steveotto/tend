export const BACKUP_CAPACITY_HEADROOM_FRACTION = 0.8;

export type BackupCapacityBaseline = {
  capturedAt: string;
  databaseIncludedQuotaBytes: number;
  databaseUsageBytes: number;
  databaseAllocatedDiskBytes: number;
  databaseDiskUsageBytes: number;
  fileStorageIncludedQuotaBytes: number;
  fileStorageUsageBytes: number;
};

export type BackupCapacityCeilings = {
  capturedAt: string;
  databaseIncludedQuotaCeilingBytes: number;
  databaseDiskCeilingBytes: number;
  databaseEffectiveCeilingBytes: number;
  fileStorageCeilingBytes: number;
};

export type BackupCapacityUse = {
  databaseUsageBytes: number;
  databaseDiskUsageBytes: number;
  fileStorageUsageBytes: number;
};

export type BackupCapacityGrowth = {
  databaseBytes: number;
  fileStorageBytes: number;
};

export type BackupCapacityDecision =
  | { allowed: true }
  | {
      allowed: false;
      reason: 'database-quota-ceiling' | 'database-disk-ceiling' | 'file-storage-ceiling';
    };

export class BackupCapacityError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'BackupCapacityError';
  }
}

function assertNonNegativeBytes(value: number, label: string): void {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new BackupCapacityError(`${label} must be a non-negative whole number of bytes.`);
  }
}

function addBytes(left: number, right: number, label: string): number {
  const total = left + right;
  assertNonNegativeBytes(total, label);
  return total;
}

export function createBackupCapacityCeilings(
  baseline: BackupCapacityBaseline
): BackupCapacityCeilings {
  if (!Number.isFinite(Date.parse(baseline.capturedAt))) {
    throw new BackupCapacityError('A capacity baseline timestamp is required.');
  }
  for (const [label, value] of Object.entries({
    databaseIncludedQuotaBytes: baseline.databaseIncludedQuotaBytes,
    databaseUsageBytes: baseline.databaseUsageBytes,
    databaseAllocatedDiskBytes: baseline.databaseAllocatedDiskBytes,
    databaseDiskUsageBytes: baseline.databaseDiskUsageBytes,
    fileStorageIncludedQuotaBytes: baseline.fileStorageIncludedQuotaBytes,
    fileStorageUsageBytes: baseline.fileStorageUsageBytes
  })) {
    assertNonNegativeBytes(value, label);
  }
  if (baseline.databaseUsageBytes > baseline.databaseIncludedQuotaBytes
    || baseline.fileStorageUsageBytes > baseline.fileStorageIncludedQuotaBytes
    || baseline.databaseDiskUsageBytes > baseline.databaseAllocatedDiskBytes) {
    throw new BackupCapacityError('The baseline reports usage above an included capacity limit.');
  }

  const databaseIncludedQuotaCeilingBytes = baseline.databaseUsageBytes
    + Math.floor(
      (baseline.databaseIncludedQuotaBytes - baseline.databaseUsageBytes)
      * BACKUP_CAPACITY_HEADROOM_FRACTION
    );
  const databaseDiskCeilingBytes = Math.floor(
    baseline.databaseAllocatedDiskBytes * BACKUP_CAPACITY_HEADROOM_FRACTION
  );
  return {
    capturedAt: baseline.capturedAt,
    databaseIncludedQuotaCeilingBytes,
    databaseDiskCeilingBytes,
    databaseEffectiveCeilingBytes: Math.min(
      databaseIncludedQuotaCeilingBytes,
      databaseDiskCeilingBytes
    ),
    fileStorageCeilingBytes: baseline.fileStorageUsageBytes
      + Math.floor(
        (baseline.fileStorageIncludedQuotaBytes - baseline.fileStorageUsageBytes)
        * BACKUP_CAPACITY_HEADROOM_FRACTION
      )
  };
}

export function canCaptureBackupWithinBaseline(
  ceilings: BackupCapacityCeilings,
  current: BackupCapacityUse,
  growth: BackupCapacityGrowth
): BackupCapacityDecision {
  if (!Number.isFinite(Date.parse(ceilings.capturedAt))) {
    throw new BackupCapacityError('A valid fixed capacity baseline is required.');
  }
  for (const [label, value] of Object.entries({
    databaseIncludedQuotaCeilingBytes: ceilings.databaseIncludedQuotaCeilingBytes,
    databaseDiskCeilingBytes: ceilings.databaseDiskCeilingBytes,
    databaseEffectiveCeilingBytes: ceilings.databaseEffectiveCeilingBytes,
    fileStorageCeilingBytes: ceilings.fileStorageCeilingBytes
  })) {
    assertNonNegativeBytes(value, label);
  }
  for (const [label, value] of Object.entries({
    currentDatabaseUsageBytes: current.databaseUsageBytes,
    currentDatabaseDiskUsageBytes: current.databaseDiskUsageBytes,
    currentFileStorageUsageBytes: current.fileStorageUsageBytes,
    estimatedDatabaseGrowthBytes: growth.databaseBytes,
    estimatedFileStorageGrowthBytes: growth.fileStorageBytes
  })) {
    assertNonNegativeBytes(value, label);
  }
  if (addBytes(current.databaseUsageBytes, growth.databaseBytes, 'Projected database usage')
    > ceilings.databaseIncludedQuotaCeilingBytes) {
    return { allowed: false, reason: 'database-quota-ceiling' };
  }
  if (addBytes(current.databaseDiskUsageBytes, growth.databaseBytes, 'Projected database disk usage')
    > ceilings.databaseDiskCeilingBytes) {
    return { allowed: false, reason: 'database-disk-ceiling' };
  }
  if (addBytes(current.fileStorageUsageBytes, growth.fileStorageBytes, 'Projected file-storage usage')
    > ceilings.fileStorageCeilingBytes) {
    return { allowed: false, reason: 'file-storage-ceiling' };
  }
  return { allowed: true };
}
