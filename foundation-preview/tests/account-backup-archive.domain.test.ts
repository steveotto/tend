import { describe, expect, it } from 'vitest';
import {
  BackupArchiveError,
  backupAssetKey,
  persistBackupArchive,
  planBackupAssetCleanup,
  prepareBackupArchive,
  restoreBackupArchive
} from '../src/domain/account-backup-archive.ts';
import type {
  BackupArchiveLabel,
  BackupArchiveWriter
} from '../src/domain/account-backup-archive.ts';
import {
  createPreviewEnvelope,
  createSamplePreviewData
} from '../src/domain/preview-state.ts';
import type { SavedRhythm } from '../src/domain/rhythm-editor.ts';

const currentDate = '2026-11-25';
const accountA = 'account-a';
const accountB = 'account-b';
const photoPrefix = 'data:image/jpeg;base64,';
const maxPhoto = `${photoPrefix}${'A'.repeat(450_000 - photoPrefix.length)}`;

function sourceEnvelope() {
  const data = createSamplePreviewData();
  const firstPerson = data.people[0];
  const secondPerson = data.people[1];
  if (!firstPerson || !secondPerson) {
    throw new Error('Synthetic preview fixture is missing people for the backup test.');
  }
  data.personDetails = [
    { personId: firstPerson.id, relationshipLabel: 'Friend', photoDataUrl: maxPhoto },
    { personId: secondPerson.id, relationshipLabel: 'Family', photoDataUrl: maxPhoto }
  ];

  const rhythmId = 'user-rhythm-84000000-0000-4000-8000-000000000022';
  const completionId = 'workout-completion-backup-archive';
  const rhythm: SavedRhythm = {
    id: rhythmId,
    title: 'Synthetic strength benchmark',
    cadence: 'Daily',
    timeLabel: 'Anytime',
    timeOfDay: 'anytime',
    personIds: [],
    categoryIds: ['health'],
    schedule: { frequency: 'daily' },
    primaryFoundationId: null,
    secondaryFoundationIds: [],
    healthLogCapability: 'workout'
  };
  data.savedRhythms = [rhythm];
  data.rhythmHistoryIds = [rhythmId];
  data.completedRhythmIds = [rhythmId];
  data.activeRhythmCompletions = [{ rhythmId, completionId }];
  data.datedRhythmCompletions = [{
    id: completionId,
    rhythmId,
    effectiveDate: currentDate,
    localTime: '15:00',
    timeZone: 'UTC',
    completedAt: `${currentDate}T15:00:00.000Z`,
    recordedAt: `${currentDate}T15:00:00.000Z`
  }];
  data.strength.workouts = [{
    id: 'strength-log-backup-archive',
    date: currentDate,
    muscleIds: ['chest'],
    rhythmId,
    rhythmOccurrence: currentDate,
    completionId
  }];
  return createPreviewEnvelope(data);
}

function sourceVersion(
  accountId = accountA,
  revision = 8,
  savedAt = '2026-11-25T09:59:45.000Z'
) {
  return { accountId, revision, savedAt, document: sourceEnvelope() };
}

describe('account backup photo archive', () => {
  it('deduplicates account-scoped assets and restores the exact source with its history links', async () => {
    const version = sourceVersion();
    const source = version.document;
    const prepared = await prepareBackupArchive(version, currentDate);

    expect(prepared.assets).toHaveLength(1);
    expect(prepared.assets[0]).toMatchObject({
      accountId: accountA,
      byteLength: 450_000,
      dataUrl: maxPhoto
    });
    expect(JSON.stringify(prepared.payload)).not.toContain(maxPhoto);
    expect(prepared.payload.archiveFormatVersion).toBe(1);
    expect(prepared.payload.sourceSchemaVersion).toBe(source.schemaVersion);
    expect(prepared.payload.sourceDocument.data.personDetails)
      .toEqual(expect.arrayContaining([
        expect.objectContaining({ photoAsset: expect.objectContaining({ byteLength: 450_000 }) }),
        expect.objectContaining({ photoAsset: expect.objectContaining({ byteLength: 450_000 }) })
      ]));

    const restored = await restoreBackupArchive(
      prepared.payload,
      prepared.assets,
      accountA,
      currentDate
    );

    expect(restored).toEqual(source);
    expect(restored.data.personDetails.map(details => details.photoDataUrl))
      .toEqual([maxPhoto, maxPhoto]);
    expect(restored.data.rhythmHistoryIds).toEqual(source.data.rhythmHistoryIds);
    expect(restored.data.datedRhythmCompletions).toEqual(source.data.datedRhythmCompletions);
    expect(restored.data.strength.workouts).toEqual(source.data.strength.workouts);
  });

  it('does not share the same content hash across account namespaces', async () => {
    const accountAArchive = await prepareBackupArchive(sourceVersion(), currentDate);
    const accountARepeat = await prepareBackupArchive(sourceVersion(), currentDate);
    const accountBArchive = await prepareBackupArchive(sourceVersion(accountB), currentDate);

    expect(backupAssetKey(accountA, accountAArchive.assets[0]!.sha256))
      .toBe(backupAssetKey(accountA, accountARepeat.assets[0]!.sha256));
    expect(accountAArchive.assets[0]?.sha256).toBe(accountBArchive.assets[0]?.sha256);
    expect(backupAssetKey(accountA, accountAArchive.assets[0]!.sha256))
      .not.toBe(backupAssetKey(accountB, accountBArchive.assets[0]!.sha256));
    await expect(restoreBackupArchive(
      accountBArchive.payload,
      accountAArchive.assets,
      accountB,
      currentDate
    )).rejects.toMatchObject({ kind: 'owner' });
  });

  it('writes verified objects before atomically committing payload references', async () => {
    const prepared = await prepareBackupArchive(sourceVersion(), currentDate);
    const label = {
      accountId: accountA,
      id: 'block-2026-11-25-morning',
      kind: 'block' as const,
      sourceRevision: 8,
      sourceSavedAt: '2026-11-25T09:59:45.000Z',
      boundaryAt: '2026-11-25T10:00:00.000Z'
    };
    const calls: string[] = [];
    const storedAssets = new Map<string, (typeof prepared.assets)[number]>();
    const writer: BackupArchiveWriter = {
      ensureAsset: async (owner: string, asset: (typeof prepared.assets)[number]) => {
        calls.push(`asset:${owner}`);
        const key = backupAssetKey(owner, asset.sha256);
        const existing = storedAssets.get(key);
        if (existing) return existing;
        storedAssets.set(key, asset);
        return asset;
      },
      commitSnapshotAtomically: async ({ accountId, assetKeys, label: committedLabel }: {
        accountId: string;
        assetKeys: string[];
        label: BackupArchiveLabel;
      }) => {
        calls.push(`commit:${accountId}:${assetKeys.length}:${committedLabel.sourceRevision}`);
      }
    };

    await persistBackupArchive(writer, prepared, label);
    expect(calls).toEqual([`asset:${accountA}`, `commit:${accountA}:1:8`]);
    calls.length = 0;
    await persistBackupArchive(writer, prepared, label);
    expect(storedAssets).toHaveProperty('size', 1);
    expect(calls).toEqual([`asset:${accountA}`, `commit:${accountA}:1:8`]);

    calls.length = 0;
    await expect(persistBackupArchive({
      ...writer,
      ensureAsset: async () => {
        calls.push('asset-failed');
        throw new Error('synthetic object write failure');
      }
    }, prepared, label)).rejects.toThrow('synthetic object write failure');
    expect(calls).toEqual(['asset-failed']);

    await expect(persistBackupArchive({
      ensureAsset: async (_accountId, asset) => asset,
      commitSnapshotAtomically: async () => {
        throw new Error('synthetic atomic commit failure');
      }
    }, prepared, label)).rejects.toThrow('synthetic atomic commit failure');

    calls.length = 0;
    await expect(persistBackupArchive(writer, prepared, {
      ...label,
      sourceRevision: 9,
      sourceSavedAt: '2026-11-25T10:01:00.000Z'
    })).rejects.toMatchObject({ kind: 'invalid' });
    expect(calls).toEqual([]);
  });

  it('rejects a photo whose stored bytes no longer match the reference hash', async () => {
    const prepared = await prepareBackupArchive(sourceVersion(), currentDate);
    const asset = prepared.assets[0];
    if (!asset) throw new Error('Expected a synthetic photo asset.');
    const corrupted = { ...asset, dataUrl: `${asset.dataUrl.slice(0, -1)}B` };

    await expect(restoreBackupArchive(
      prepared.payload,
      [corrupted],
      accountA,
      currentDate
    )).rejects.toMatchObject({ kind: 'corrupt' });
  });

  it('fails closed on malformed source photos before producing a payload', async () => {
    const source = sourceEnvelope();
    source.data.personDetails[0]!.photoDataUrl = 'data:image/svg+xml;base64,PHN2Zy8+';

    await expect(prepareBackupArchive({
      ...sourceVersion(),
      document: source
    }, currentDate))
      .rejects.toBeInstanceOf(BackupArchiveError);
  });

  it('retains referenced assets and applies the 24-hour orphan grace period', () => {
    const protectedHash = 'a'.repeat(64);
    const orphanHash = 'b'.repeat(64);
    const newlyOrphanedHash = 'c'.repeat(64);
    const assets = [
      { accountId: accountA, sha256: protectedHash, orphanedAt: '2026-11-23T00:00:00.000Z' },
      { accountId: accountA, sha256: orphanHash, orphanedAt: '2026-11-23T00:00:00.000Z' },
      { accountId: accountA, sha256: newlyOrphanedHash, orphanedAt: null },
      { accountId: accountB, sha256: protectedHash, orphanedAt: '2026-11-20T00:00:00.000Z' }
    ];
    const labels = [
      { accountId: accountA, assetKeys: [backupAssetKey(accountA, protectedHash)] },
      { accountId: accountB, assetKeys: [backupAssetKey(accountB, protectedHash)] }
    ];

    const beforeGrace = planBackupAssetCleanup(
      accountA,
      assets,
      labels,
      '2026-11-23T23:59:59.999Z'
    );
    expect(beforeGrace).toEqual({
      markOrphaned: [backupAssetKey(accountA, newlyOrphanedHash)],
      clearOrphaned: [backupAssetKey(accountA, protectedHash)],
      deleteAfterGrace: []
    });

    const afterGrace = planBackupAssetCleanup(
      accountA,
      assets,
      labels,
      '2026-11-24T00:00:00.000Z'
    );
    expect(afterGrace.deleteAfterGrace).toEqual([backupAssetKey(accountA, orphanHash)]);
    expect(afterGrace.deleteAfterGrace).not.toContain(backupAssetKey(accountA, protectedHash));
  });
});
