import { describe, expect, it } from 'vitest';
import {
  BackupCaptureError,
  selectBackupBoundaryVersion
} from '../src/domain/backup-capture.ts';
import {
  canCaptureBackupWithinBaseline,
  createBackupCapacityCeilings
} from '../src/domain/backup-capacity.ts';

const accountA = 'account-a';
const boundary = {
  accountId: accountA,
  id: '2026-11-25:10:00',
  at: '2026-11-25T10:00:00.000Z'
};

describe('delayed account backup capture', () => {
  it('uses the immutable source version at the boundary, not the later state read by a delayed worker', () => {
    const versions = [
      {
        accountId: accountA,
        revision: 8,
        savedAt: '2026-11-25T09:59:45.000Z',
        document: { value: 'boundary state' }
      },
      {
        accountId: accountA,
        revision: 9,
        savedAt: '2026-11-25T10:01:00.000Z',
        document: { value: 'later state' }
      },
      {
        accountId: 'account-b',
        revision: 99,
        savedAt: '2026-11-25T09:59:59.000Z',
        document: { value: 'other account' }
      }
    ];
    const delayedWorkerStartedAt = '2026-11-25T10:05:00.000Z';

    expect(Date.parse(delayedWorkerStartedAt)).toBeGreaterThan(Date.parse(boundary.at));
    expect(selectBackupBoundaryVersion(versions, boundary)).toEqual({
      kind: 'selected',
      boundaryId: boundary.id,
      version: versions[0]
    });
  });

  it('uses an exact-boundary save and reports missing history rather than substituting a later revision', () => {
    const exactBoundary = {
      accountId: accountA,
      revision: 12,
      savedAt: boundary.at,
      document: { value: 'saved at boundary' }
    };
    expect(selectBackupBoundaryVersion([exactBoundary], boundary)).toMatchObject({
      kind: 'selected',
      version: exactBoundary
    });
    expect(selectBackupBoundaryVersion([{
      ...exactBoundary,
      revision: 13,
      savedAt: '2026-11-25T10:00:01.000Z',
      document: { value: 'after boundary only' }
    }], boundary)).toEqual({
      kind: 'unavailable',
      boundaryId: boundary.id,
      reason: 'no-source-version-at-or-before-boundary'
    });
  });

  it('rejects ambiguous duplicate source revisions', () => {
    const version = {
      accountId: accountA,
      revision: 2,
      savedAt: '2026-11-25T09:00:00.000Z',
      document: { value: 'state' }
    };
    expect(() => selectBackupBoundaryVersion([version, version], boundary))
      .toThrowError(BackupCaptureError);
  });
});

describe('fixed activation capacity ceilings', () => {
  const baseline = {
    capturedAt: '2026-11-25T00:00:00.000Z',
    databaseIncludedQuotaBytes: 8_000_000_000,
    databaseUsageBytes: 1_000_000_000,
    databaseAllocatedDiskBytes: 8_000_000_000,
    databaseDiskUsageBytes: 1_000_000_000,
    fileStorageIncludedQuotaBytes: 100_000_000_000,
    fileStorageUsageBytes: 20_000_000_000
  };

  it('calculates absolute ceilings once from activation usage and does not move them with later usage', () => {
    const ceilings = createBackupCapacityCeilings(baseline);
    expect(ceilings).toEqual({
      capturedAt: baseline.capturedAt,
      databaseIncludedQuotaCeilingBytes: 6_600_000_000,
      databaseDiskCeilingBytes: 6_400_000_000,
      databaseEffectiveCeilingBytes: 6_400_000_000,
      fileStorageCeilingBytes: 84_000_000_000
    });
    expect(canCaptureBackupWithinBaseline(
      ceilings,
      {
        databaseUsageBytes: 2_000_000_000,
        databaseDiskUsageBytes: 2_000_000_000,
        fileStorageUsageBytes: 21_000_000_000
      },
      { databaseBytes: 1_000_000, fileStorageBytes: 1_000_000 }
    )).toEqual({ allowed: true });
    expect(ceilings.databaseEffectiveCeilingBytes).toBe(6_400_000_000);
    expect(ceilings.fileStorageCeilingBytes).toBe(84_000_000_000);
  });

  it('stops projected writes at the fixed quota, disk, or file-storage ceiling', () => {
    const ceilings = createBackupCapacityCeilings(baseline);
    expect(canCaptureBackupWithinBaseline(
      ceilings,
      {
        databaseUsageBytes: 6_599_999_999,
        databaseDiskUsageBytes: 5_000_000_000,
        fileStorageUsageBytes: 20_000_000_000
      },
      { databaseBytes: 2, fileStorageBytes: 0 }
    )).toEqual({ allowed: false, reason: 'database-quota-ceiling' });
    expect(canCaptureBackupWithinBaseline(
      ceilings,
      {
        databaseUsageBytes: 6_399_999_999,
        databaseDiskUsageBytes: 6_399_999_999,
        fileStorageUsageBytes: 20_000_000_000
      },
      { databaseBytes: 2, fileStorageBytes: 0 }
    )).toEqual({ allowed: false, reason: 'database-disk-ceiling' });
    expect(canCaptureBackupWithinBaseline(
      ceilings,
      {
        databaseUsageBytes: 1_000_000_000,
        databaseDiskUsageBytes: 1_000_000_000,
        fileStorageUsageBytes: 83_999_999_999
      },
      { databaseBytes: 0, fileStorageBytes: 2 }
    )).toEqual({ allowed: false, reason: 'file-storage-ceiling' });
  });
});
