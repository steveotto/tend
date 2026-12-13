import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AutomaticAccountBackupPanel } from '../src/components/AutomaticAccountBackupPanel.tsx';
import { createEmptyPreviewData, createPreviewEnvelope } from '../src/domain/preview-state.ts';
import type {
  AutomaticAccountBackupApi,
  AutomaticAccountBackupSupabaseClient
} from '../src/storage/preview-account-backup.ts';
import {
  createAutomaticAccountBackupApi,
  PreviewAccountBackupError
} from '../src/storage/preview-account-backup.ts';

const accountId = 'a0000000-0000-4000-8000-000000000001';
const backupId = 'b0000000-0000-4000-8000-000000000002';
const safetyBackupId = 'c0000000-0000-4000-8000-000000000003';
const secondSafetyBackupId = 'c0000000-0000-4000-8000-000000000004';
const thirdSafetyBackupId = 'c0000000-0000-4000-8000-000000000005';
const payloadHash = 'a'.repeat(64);

afterEach(cleanup);

function automaticBackupApi() {
  let timeZone = 'America/Los_Angeles';
  let latestRevision = 7;
  const restoreResults: Array<{
    requestId: string;
    labelId: string;
    sourceRevision: number;
    sourcePayloadHash: string;
    restoredRevision: number;
    safetyLabelId: string;
  }> = [];
  const sourceState = {
    people: [],
    prayers: [{
      id: 'legacy-prayer',
      text: 'Keep this synthetic prayer',
      personId: null,
      sharedWith: [],
      added: '2026-12-01T00:00:00.000Z',
      updatedAt: '2026-12-01T00:00:00.000Z',
      prayerLogs: []
    }],
    tend2AuthenticatedEnvelope: createPreviewEnvelope(createEmptyPreviewData())
  };
  const rpc = vi.fn(async (functionName: string, parameters: Record<string, unknown>) => {
    if (functionName === 'tend_initialize_account_backups'
      || functionName === 'tend_set_backup_time_zone') {
      if (functionName === 'tend_set_backup_time_zone') {
        timeZone = String(parameters.p_time_zone);
      }
      return {
        data: {
          timeZone,
          timeZoneUpdatedAt: '2026-12-05T12:00:00Z',
          timeZoneSource: 'user-selected',
          captureState: 'ready',
          lastErrorCode: null
        },
        error: null
      };
    }
    if (functionName === 'tend_list_account_backups') {
      return {
        data: {
          settings: {
            timeZone,
            timeZoneUpdatedAt: '2026-12-05T12:00:00Z',
            timeZoneSource: 'user-selected'
          },
          status: {
            state: 'ready',
            lastAttemptAt: '2026-12-05T12:00:00Z',
            lastSuccessAt: '2026-12-05T12:00:00Z',
            lastBoundaryAt: '2026-12-05T12:00:00Z',
            lastErrorCode: null,
            latestAccountRevision: latestRevision,
            latestSourceRevision: 7,
            latestCaptureGapErrorCode: null,
            hasUnresolvedCaptureGap: false
          },
          labels: [
            {
              id: backupId,
              kind: 'daily',
              localDate: '2026-12-04',
              blockId: null,
              timeZone,
              boundaryAt: '2026-12-05T08:00:00Z',
              sourceRevision: 7,
              sourceSchemaVersion: 68,
              archiveFormatVersion: 1,
              status: 'ready',
              unavailableReason: null,
              protected: false
            },
            ...restoreResults.map((restoreResult, index) => {
              const rotated = index === 0 && restoreResults.length >= 3;
              return {
              id: restoreResult.safetyLabelId,
              kind: 'pre-restore',
              localDate: '2026-12-05',
              blockId: null,
              timeZone,
              boundaryAt: new Date(Date.parse('2026-12-05T12:05:00Z') + index * 60_000).toISOString(),
              sourceRevision: rotated ? null : 7,
              sourceSchemaVersion: 68,
              archiveFormatVersion: 1,
              status: rotated ? 'unavailable' : 'ready',
              unavailableReason: rotated ? 'retention-rotation' : null,
              protected: !rotated,
              restoreRequestId: restoreResult.requestId,
              restoreSourceLabelId: restoreResult.labelId,
              restoreSourceRevision: restoreResult.sourceRevision,
              restoredRevision: restoreResult.restoredRevision
              };
            })
          ]
        },
        error: null
      };
    }
    if (functionName === 'tend_preview_account_backup') {
      const labelId = String(parameters.p_label_id);
      const safetyLabel = restoreResults.find(result => result.safetyLabelId === labelId);
      return {
        data: {
          id: labelId,
          kind: safetyLabel ? 'pre-restore' : 'daily',
          localDate: safetyLabel ? '2026-12-05' : '2026-12-04',
          blockId: null,
          timeZone,
          boundaryAt: '2026-12-05T08:00:00Z',
          sourceRevision: 7,
          sourcePayloadHash: payloadHash,
          sourceSchemaVersion: 68,
          archiveFormatVersion: 1,
          status: 'ready',
          unavailableReason: null,
          protected: Boolean(safetyLabel),
          sourceState
        },
        error: null
      };
    }
    if (functionName === 'tend_restore_account_backup') {
      latestRevision += 1;
      const restoreResult = {
        requestId: String(parameters.p_request_id),
        labelId: String(parameters.p_label_id),
        sourceRevision: Number(parameters.p_expected_source_revision),
        sourcePayloadHash: String(parameters.p_expected_payload_hash),
        restoredRevision: latestRevision,
        safetyLabelId: [
          safetyBackupId,
          secondSafetyBackupId,
          thirdSafetyBackupId
        ][restoreResults.length]!
      };
      restoreResults.push(restoreResult);
      return { data: restoreResult, error: null };
    }
    throw new Error(`Unexpected automatic backup RPC ${functionName}`);
  });
  const client = { rpc } satisfies AutomaticAccountBackupSupabaseClient;
  return { api: createAutomaticAccountBackupApi(client), rpc };
}

async function openSavedVersion(label = 'Yesterday · Daily') {
  const labelNode = await screen.findByText(label);
  const row = labelNode.closest('li');
  if (!row) throw new Error('Saved version row was not rendered.');
  fireEvent.click(within(row).getByRole('button', { name: 'View backup' }));
  const detail = await screen.findByRole('dialog', { name: 'Backup details' });
  await within(detail).findByText(/Validated read-only/);
  return within(detail);
}

describe('automatic account backup recovery page', () => {
  it('initializes settings without coupling initialization to history reads', async () => {
    const { api, rpc } = automaticBackupApi();
    await expect(api.initialize('America/Los_Angeles')).resolves.toMatchObject({
      timeZone: 'America/Los_Angeles',
      timeZoneSource: 'user-selected'
    });
    expect(rpc.mock.calls.map(([name]) => name)).toEqual([
      'tend_initialize_account_backups'
    ]);
  });

  it('shows an actionable permission error without exposing database details', async () => {
    const api = createAutomaticAccountBackupApi({
      rpc: vi.fn(async () => ({
        data: null,
        error: { code: '42501', message: 'permission denied for schema auth' }
      }))
    } satisfies AutomaticAccountBackupSupabaseClient);

    const error = await api.list().catch(value => value);
    expect(error).toBeInstanceOf(PreviewAccountBackupError);
    expect((error as Error).message).toContain('denied authorization (42501)');
    expect((error as Error).message).not.toContain('permission denied for schema auth');
    expect(error).toMatchObject({
      safeError: { category: 'authorization', backendCode: '42501' }
    });
  });

  it('shows a history error and retries the history request without an initialization call', async () => {
    const baseApi = automaticBackupApi().api;
    let failed = false;
    const list = vi.fn(async () => {
      if (!failed) {
        failed = true;
        throw new PreviewAccountBackupError(
          'request',
          'Could not read backup history.',
          undefined,
          { category: 'authorization', backendCode: '42501' }
        );
      }
      return baseApi.list();
    });
    const api: AutomaticAccountBackupApi = { ...baseApi, list };
    const onRetrySetup = vi.fn();

    render(
      <AutomaticAccountBackupPanel
        api={api}
        accountId={accountId}
        authRefreshSequence={0}
        refreshSequence={0}
        currentDate="2026-12-05"
        isIdentityCurrent={() => true}
        setupError=""
        setupBusy={false}
        onRetrySetup={onRetrySetup}
      />
    );

    expect(await screen.findByText('Automatic backup status could not be loaded.')).toBeTruthy();
    expect(screen.queryByText('Checking automatic backup status…')).toBeNull();
    expect(screen.getByRole('alert').textContent).toMatch(/access.*denied/i);
    fireEvent.click(screen.getAllByText('Copy diagnostic report')[0]!);
    const report = screen.getByRole('textbox', { name: 'Diagnostic report preview' }) as HTMLTextAreaElement;
    expect(report.value).toContain('"backendCode": "42501"');
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByText('Yesterday · Daily')).toBeTruthy();
    expect(list).toHaveBeenCalledTimes(2);
    expect(onRetrySetup).not.toHaveBeenCalled();
  });

  it('shows history and validates a read-only preview', async () => {
    const { api, rpc } = automaticBackupApi();
    render(
      <AutomaticAccountBackupPanel
        api={api}
        accountId={accountId}
        authRefreshSequence={0}
        refreshSequence={0}
        currentDate="2026-12-05"
        isIdentityCurrent={() => true}
        setupError=""
        setupBusy={false}
        onRetrySetup={() => {}}
      />
    );

    expect(await screen.findByText('Yesterday · Daily')).toBeTruthy();
    expect(screen.getByText('Automatic account backups are active.')).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Saved versions' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Restore this backup' })).toBeNull();
    const detail = await openSavedVersion();
    expect(detail.getByText(/0\s+People,\s+1\s+Prayer requests,\s+0\s+Prayer history logs/)).toBeTruthy();
    expect(detail.queryByRole('button', { name: 'Restore this backup' })).toBeNull();
    fireEvent.click(detail.getByRole('button', { name: 'Close' }));

    fireEvent.click(screen.getByRole('button', { name: 'Change' }));
    const timeZoneDialog = await screen.findByRole('dialog', { name: 'Change backup time zone' });
    fireEvent.change(within(timeZoneDialog).getByLabelText('Search time zones'), {
      target: { value: 'Europe/Paris' }
    });

    fireEvent.click(within(timeZoneDialog).getByRole('button', { name: 'Save time zone' }));
    await screen.findByText(/Backup time zone saved/);
    expect(screen.getByText(
      'Backup time zone saved. Existing saved versions keep their original time zone.'
    )).toBeTruthy();
    expect(rpc.mock.calls.map(([name]) => name)).toEqual([
      'tend_list_account_backups',
      'tend_preview_account_backup',
      'tend_set_backup_time_zone',
      'tend_list_account_backups'
    ]);
  });

  it('orders saved versions by checkpoint time and keeps unavailable entries collapsed', async () => {
    const baseApi = automaticBackupApi().api;
    const baseList = await baseApi.list();
    const daily = baseList.labels[0]!;
    const labels = [
      { ...daily, boundaryAt: '2026-12-05T08:00:00Z' },
      {
        ...daily,
        id: 'a0000000-0000-4000-8000-000000000006',
        kind: 'block' as const,
        localDate: '2026-12-05',
        blockId: 'lunch',
        boundaryAt: '2026-12-05T12:15:00Z'
      },
      {
        ...daily,
        id: 'c0000000-0000-4000-8000-000000000003',
        kind: 'pre-restore' as const,
        localDate: '2026-12-05',
        blockId: null,
        boundaryAt: '2026-12-05T12:15:00Z',
        protected: true
      },
      {
        ...daily,
        id: 'd0000000-0000-4000-8000-000000000007',
        kind: 'pre-restore' as const,
        localDate: '2026-12-05',
        blockId: null,
        boundaryAt: '2026-12-05T15:00:00Z',
        sourceRevision: null,
        status: 'unavailable' as const,
        unavailableReason: 'retention-rotation',
        protected: false,
        restoreRequestId: 'e0000000-0000-4000-8000-000000000008',
        restoreSourceLabelId: backupId,
        restoreSourceRevision: 7,
        restoredRevision: 8
      }
    ];
    const api: AutomaticAccountBackupApi = {
      ...baseApi,
      list: vi.fn(async () => ({ ...baseList, labels }))
    };

    render(
      <AutomaticAccountBackupPanel
        api={api}
        accountId={accountId}
        authRefreshSequence={0}
        refreshSequence={0}
        currentDate="2026-12-05"
        isIdentityCurrent={() => true}
        setupError=""
        setupBusy={false}
        onRetrySetup={() => {}}
      />
    );

    const newest = await screen.findByText('Today · Lunch');
    const readyList = newest.closest('ul');
    expect(readyList).toBeTruthy();
    expect([...readyList!.querySelectorAll('li')].map(row => row.querySelector('strong')?.textContent))
      .toEqual(['Today · Lunch', 'Before your last restore', 'Yesterday · Daily']);
    expect(screen.getByText('Unavailable backups (1)').closest('details')?.open).toBe(false);

    fireEvent.click(screen.getByText('Unavailable backups (1)'));
    const unavailableDetails = screen.getByText('Unavailable backups (1)').closest('details')!;
    expect(unavailableDetails.open).toBe(true);
    const unavailableRow = within(unavailableDetails)
      .getByText(/replaced after a successful restore/)
      .closest('li');
    expect(unavailableRow).toBeTruthy();
    fireEvent.click(within(unavailableRow!).getByRole('button', { name: 'View backup' }));
    const detail = await screen.findByRole('dialog', { name: 'Backup details' });
    expect(within(detail).getByRole('alert').textContent)
      .toMatch(/replaced after a successful restore and is no longer available/);
    expect(within(detail).queryByRole('button', { name: 'Restore this backup' })).toBeNull();
  });

  it('restores a ready protected copy after preview while preserving its prior lineage', async () => {
    const { api, rpc } = automaticBackupApi();
    const onRestoreLockChange = vi.fn();
    render(
      <AutomaticAccountBackupPanel
        api={api}
        accountId={accountId}
        authRefreshSequence={0}
        refreshSequence={0}
        currentDate="2026-12-05"
        isIdentityCurrent={() => true}
        setupError=""
        setupBusy={false}
        onRetrySetup={() => {}}
        restoreReady
        localRaw="synthetic-local-state"
        restoreGuard={expected => expected === 'synthetic-local-state'}
        onRestoreLockChange={onRestoreLockChange}
      />
    );

    expect(await screen.findByText('Yesterday · Daily')).toBeTruthy();
    await openSavedVersion();
    fireEvent.click(screen.getByRole('button', { name: 'Restore this backup' }));
    expect(await screen.findByRole('heading', { name: 'Restore this backup?' })).toBeTruthy();
    expect(screen.getByText(
      'This replaces your account data across devices. Changes after this backup will be replaced. We’ll save a recovery copy first.'
    )).toBeTruthy();
    expect(screen.getByText(
      'Up to two recent recovery copies are kept. After a successful restore, the oldest may be replaced. If there isn’t enough space to safely save a new recovery copy, nothing changes.'
    )).toBeTruthy();
    expect(rpc.mock.calls.some(([name]) => name === 'tend_restore_account_backup')).toBe(false);

    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(await screen.findByText('Restore cancelled. No account data was changed.')).toBeTruthy();
    expect(rpc.mock.calls.some(([name]) => name === 'tend_restore_account_backup')).toBe(false);

    await openSavedVersion();
    fireEvent.click(screen.getByRole('button', { name: 'Restore this backup' }));
    await screen.findByRole('heading', { name: 'Restore this backup?' });
    fireEvent.click(screen.getByRole('button', { name: 'Restore this backup' }));
    expect(await screen.findByText(/Backup restored\. Your previous account data is available as a protected recovery copy/)).toBeTruthy();
    expect(await screen.findByText('Before your last restore')).toBeTruthy();
    const mainTechnicalDetails = screen.getAllByText('Technical details')[0]!.closest('details')!;
    expect(mainTechnicalDetails.open).toBe(false);
    fireEvent.click(within(mainTechnicalDetails).getByText('Technical details'));
    expect(within(mainTechnicalDetails).getByText(/prior restore source revision 7/)).toBeTruthy();
    const safetyRow = screen.getByText('Before your last restore').closest('li');
    expect(safetyRow).toBeTruthy();
    expect(within(safetyRow!).getByText('Protected recovery copy')).toBeTruthy();
    fireEvent.click(within(safetyRow!).getByRole('button', { name: 'View backup' }));
    const safetyDetail = await screen.findByRole('dialog', { name: 'Backup details' });
    expect(await within(safetyDetail).findByText(/Validated read-only/)).toBeTruthy();
    expect(within(safetyDetail).getByRole('button', { name: 'Restore this backup' })).toBeTruthy();
    fireEvent.click(within(safetyDetail).getByRole('button', { name: 'Restore this backup' }));
    expect(await screen.findByText(/Up to two recent recovery copies are kept/)).toBeTruthy();
    expect(screen.getByText(/If there isn’t enough space to safely save a new recovery copy, nothing changes/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Restore this backup' }));
    expect(await screen.findByText(/Backup restored\. Your previous account data is available as a protected recovery copy/)).toBeTruthy();
    expect(rpc.mock.calls.filter(([name]) => name === 'tend_restore_account_backup')).toHaveLength(2);
    expect(rpc.mock.calls.filter(([name]) => name === 'tend_restore_account_backup')[1]?.[1])
      .toMatchObject({
        p_label_id: safetyBackupId,
        p_expected_revision: 8,
        p_expected_source_revision: 7,
        p_expected_payload_hash: payloadHash
      });
    const safetyHistory = screen.getByText('Before your last restore').closest('ul')!;
    const oldestSafetyRow = safetyHistory.querySelectorAll('li')[1];
    expect(oldestSafetyRow).toBeTruthy();
    fireEvent.click(within(oldestSafetyRow!).getByRole('button', { name: 'View backup' }));
    const oldestSafetyDetail = await screen.findByRole('dialog', { name: 'Backup details' });
    await within(oldestSafetyDetail).findByText(/Validated read-only/);
    fireEvent.click(within(oldestSafetyDetail).getByRole('button', { name: 'Restore this backup' }));
    await screen.findByRole('heading', { name: 'Restore this backup?' });
    fireEvent.click(screen.getByRole('button', { name: 'Restore this backup' }));
    expect(await screen.findByText(/Backup restored\. Your previous account data is available as a protected recovery copy/)).toBeTruthy();
    fireEvent.click(screen.getByText('Unavailable backups (1)'));
    const rotatedSafetyRow = screen.getByText(
      'This recovery copy was replaced after a successful restore and is no longer available.'
    ).closest('li');
    expect(rotatedSafetyRow).toBeTruthy();
    fireEvent.click(within(rotatedSafetyRow!).getByRole('button', { name: 'View backup' }));
    const rotatedDetail = screen.getByRole('dialog', { name: 'Backup details' });
    expect(within(rotatedDetail).getByRole('alert').textContent)
      .toMatch(/replaced after a successful restore and is no longer available/i);
    const restoreCalls = rpc.mock.calls.filter(([name]) => name === 'tend_restore_account_backup');
    expect(restoreCalls).toHaveLength(3);
    expect(restoreCalls[0]?.[1])
      .toMatchObject({
        p_expected_source_revision: 7,
        p_expected_payload_hash: payloadHash
      });
    expect(restoreCalls[2]?.[1]).toMatchObject({
      p_label_id: safetyBackupId,
      p_expected_revision: 9,
      p_expected_source_revision: 7,
      p_expected_payload_hash: payloadHash
    });
    expect(onRestoreLockChange.mock.calls).toEqual([
      [true], [false], [true], [false], [true], [false], [true], [false]
    ]);
  });

  it('traps keyboard focus in the restore dialog and restores focus on Escape', async () => {
    const { api, rpc } = automaticBackupApi();
    render(
      <AutomaticAccountBackupPanel
        api={api}
        accountId={accountId}
        authRefreshSequence={0}
        refreshSequence={0}
        currentDate="2026-12-05"
        isIdentityCurrent={() => true}
        setupError=""
        setupBusy={false}
        onRetrySetup={() => {}}
        restoreReady
        localRaw="synthetic-local-state"
        restoreGuard={expected => expected === 'synthetic-local-state'}
      />
    );

    expect(await screen.findByText('Yesterday · Daily')).toBeTruthy();
    const row = screen.getByText('Yesterday · Daily').closest('li')!;
    const trigger = within(row).getByRole('button', { name: 'View backup' });
    fireEvent.click(trigger);
    const detail = await screen.findByRole('dialog', { name: 'Backup details' });
    await within(detail).findByText(/Validated read-only/);
    const restoreTrigger = within(detail).getByRole('button', { name: 'Restore this backup' });
    restoreTrigger.focus();
    fireEvent.click(restoreTrigger);
    const heading = await screen.findByRole('heading', {
      name: 'Restore this backup?'
    });
    const dialog = screen.getByRole('dialog');
    expect(document.activeElement).toBe(heading);

    const first = dialog.querySelector<HTMLElement>('button:not([disabled])');
    const last = screen.getByRole('button', { name: 'Restore this backup' });
    expect(first).toBeTruthy();
    first!.focus();
    fireEvent.keyDown(first!, { key: 'Tab', shiftKey: true });
    expect(document.activeElement).toBe(last);
    fireEvent.keyDown(last, { key: 'Tab' });
    expect(document.activeElement).toBe(first);

    fireEvent.keyDown(dialog, { key: 'Escape' });
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
      expect(document.activeElement).toBe(trigger);
    });
    expect(rpc.mock.calls.some(([name]) => name === 'tend_restore_account_backup')).toBe(false);
  });

  it('explains and explicitly upgrades an older backup without changing its source', async () => {
    const baseApi = automaticBackupApi().api;
    const baseList = await baseApi.list();
    const sourceLabel = { ...baseList.labels[0]!, sourceSchemaVersion: 65 };
    const legacyEnvelope = JSON.parse(JSON.stringify(
      createPreviewEnvelope(createEmptyPreviewData())
    )) as { format: string; schemaVersion: number; data: Record<string, unknown> };
    legacyEnvelope.schemaVersion = 65;
    delete legacyEnvelope.data.planningSettings;
    delete legacyEnvelope.data.planningPlans;
    const sourceState = {
      people: [],
      prayers: [],
      classicField: { keep: true },
      tend2AuthenticatedEnvelope: legacyEnvelope
    };
    const preview = {
      ...sourceLabel,
      sourcePayloadHash: payloadHash,
      sourceState
    };
    const restoreUpgraded = vi.fn(async (
      _labelId: string,
      _expectedRevision: number,
      sourceRevision: number,
      sourcePayloadHash: string,
      requestId: string,
      upgradedState: Record<string, unknown>
    ) => ({
      requestId,
      sourceRevision,
      sourcePayloadHash,
      restoredRevision: 8,
      safetyLabelId: safetyBackupId,
      upgradedState
    }));
    const api: AutomaticAccountBackupApi = {
      ...baseApi,
      list: vi.fn(async () => ({ ...baseList, labels: [sourceLabel] })),
      preview: vi.fn(async () => preview),
      restore: vi.fn(async () => {
        throw new Error('ordinary restore must not be used for an older backup');
      }),
      restoreUpgraded
    };

    render(
      <AutomaticAccountBackupPanel
        api={api}
        accountId={accountId}
        authRefreshSequence={0}
        refreshSequence={0}
        currentDate="2026-12-05"
        isIdentityCurrent={() => true}
        setupError=""
        setupBusy={false}
        onRetrySetup={() => {}}
        restoreReady
        localRaw="synthetic-local-state"
        restoreGuard={expected => expected === 'synthetic-local-state'}
      />
    );

    const detail = await openSavedVersion();
    expect(detail.getByText(/v65 backup does not contain Snooze history and frozen scores or planning settings/)).toBeTruthy();
    fireEvent.click(detail.getByRole('button', { name: 'Restore this backup' }));
    const dialog = await screen.findByRole('dialog', { name: 'Restore this backup?' });
    expect(within(dialog).getByText(/explicit upgrade, not a merge/i)).toBeTruthy();
    expect(within(dialog).getByText(/selected saved version stays unchanged/i)).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Restore this backup' }));

    expect(await screen.findByText(/Backup restored\. Your previous account data is available as a protected recovery copy/)).toBeTruthy();
    expect(restoreUpgraded).toHaveBeenCalledOnce();
    expect(api.restore).not.toHaveBeenCalled();
    const restored = restoreUpgraded.mock.calls[0]?.[5];
    expect(restored).toMatchObject({
      prayers: sourceState.prayers,
      classicField: { keep: true },
      tend2AuthenticatedEnvelope: {
        schemaVersion: 68,
        data: { planningSettings: [], planningPlans: [] }
      }
    });
    expect(sourceState.tend2AuthenticatedEnvelope.schemaVersion).toBe(65);
  });

  it('shows capacity refusal without claiming the account changed', async () => {
    const baseApi = automaticBackupApi().api;
    const restore = vi.fn(async (
      _labelId: string,
      _expectedRevision: number,
      _expectedSourceRevision: number,
      _expectedPayloadHash: string,
      _requestId: string
    ) => {
      throw new PreviewAccountBackupError(
        'request',
        'The protected safety copy or restore could not fit within the existing backup capacity. No account data was changed.',
        undefined,
        { category: 'capacity', backendCode: '54000' }
      );
    });
    const api: AutomaticAccountBackupApi = { ...baseApi, restore };
    render(
      <AutomaticAccountBackupPanel
        api={api}
        accountId={accountId}
        authRefreshSequence={0}
        refreshSequence={0}
        currentDate="2026-12-05"
        isIdentityCurrent={() => true}
        setupError=""
        setupBusy={false}
        onRetrySetup={() => {}}
        restoreReady
        localRaw="synthetic-local-state"
        restoreGuard={expected => expected === 'synthetic-local-state'}
      />
    );

    await openSavedVersion();
    fireEvent.click(screen.getByRole('button', { name: 'Restore this backup' }));
    await screen.findByRole('heading', { name: 'Restore this backup?' });
    fireEvent.click(screen.getByRole('button', { name: 'Restore this backup' }));

    expect((await screen.findByRole('alert')).textContent)
      .toContain('The protected safety copy or restore could not fit within the existing backup capacity. No account data was changed.');
    expect(restore).toHaveBeenCalledOnce();
    expect(screen.queryByText(/^Backup restored/)).toBeNull();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('reconciles an ambiguous restore response from history without repeating the RPC', async () => {
    const baseApi = automaticBackupApi().api;
    const restore = vi.fn(async (
      labelId: string,
      expectedRevision: number,
      expectedSourceRevision: number,
      expectedPayloadHash: string,
      requestId: string
    ) => {
      await baseApi.restore(
        labelId,
        expectedRevision,
        expectedSourceRevision,
        expectedPayloadHash,
        requestId
      );
      throw new PreviewAccountBackupError(
        'request',
        'The restore response was lost.',
        undefined,
        { category: 'network' }
      );
    });
    const api: AutomaticAccountBackupApi = { ...baseApi, restore };
    render(
      <AutomaticAccountBackupPanel
        api={api}
        accountId={accountId}
        authRefreshSequence={0}
        refreshSequence={0}
        currentDate="2026-12-05"
        isIdentityCurrent={() => true}
        setupError=""
        setupBusy={false}
        onRetrySetup={() => {}}
        restoreReady
        localRaw="synthetic-local-state"
        restoreGuard={expected => expected === 'synthetic-local-state'}
      />
    );

    expect(await screen.findByText('Yesterday · Daily')).toBeTruthy();
    await openSavedVersion();
    fireEvent.click(screen.getByRole('button', { name: 'Restore this backup' }));
    await screen.findByRole('heading', { name: 'Restore this backup?' });
    fireEvent.click(screen.getByRole('button', { name: 'Restore this backup' }));

    expect(await screen.findByText(/Backup restored\. Your previous account data is available as a protected recovery copy/)).toBeTruthy();
    expect(restore).toHaveBeenCalledTimes(1);
    expect(screen.getByText('Before your last restore')).toBeTruthy();
  });

  it('blocks restore when local state is unsaved and rechecks it before confirmation', async () => {
    const { api, rpc } = automaticBackupApi();
    const firstView = render(
      <AutomaticAccountBackupPanel
        api={api}
        accountId={accountId}
        authRefreshSequence={0}
        refreshSequence={0}
        currentDate="2026-12-05"
        isIdentityCurrent={() => true}
        setupError=""
        setupBusy={false}
        onRetrySetup={() => {}}
        restoreReady
        localRaw="synthetic-local-state"
        restoreGuard={() => false}
      />
    );

    expect(await screen.findByText('Yesterday · Daily')).toBeTruthy();
    await openSavedVersion();
    fireEvent.click(screen.getByRole('button', { name: 'Restore this backup' }));
    expect((await screen.findByRole('alert')).textContent).toMatch(/Save this device and resolve any sync conflict/);
    expect(screen.queryByRole('heading', { name: 'Restore this backup?' })).toBeNull();
    expect(rpc.mock.calls.filter(([name]) => name === 'tend_preview_account_backup')).toHaveLength(1);
    expect(rpc.mock.calls.some(([name]) => name === 'tend_restore_account_backup')).toBe(false);
    firstView.unmount();

    let guardChecks = 0;
    const recheckedApi = automaticBackupApi().api;
    const restore = vi.spyOn(recheckedApi, 'restore');
    const view = render(
      <AutomaticAccountBackupPanel
        api={recheckedApi}
        accountId={accountId}
        authRefreshSequence={1}
        refreshSequence={1}
        currentDate="2026-12-05"
        isIdentityCurrent={() => true}
        setupError=""
        setupBusy={false}
        onRetrySetup={() => {}}
        restoreReady
        localRaw="synthetic-local-state"
        restoreGuard={() => ++guardChecks < 3}
      />
    );
    expect(await screen.findByText('Yesterday · Daily')).toBeTruthy();
    await openSavedVersion();
    fireEvent.click(screen.getByRole('button', { name: 'Restore this backup' }));
    await screen.findByRole('heading', { name: 'Restore this backup?' });
    fireEvent.click(screen.getByRole('button', { name: 'Restore this backup' }));
    expect((await screen.findByRole('alert')).textContent).toMatch(/device changed after review/i);
    expect(guardChecks).toBe(3);
    expect(restore).not.toHaveBeenCalled();
    view.unmount();
  });

  it('reports an invalid preview response through the actual history-to-preview API path', async () => {
    const rpc = vi.fn(async (name: string) => ({
      data: name === 'tend_list_account_backups'
        ? {
            settings: null,
            status: {
              state: 'ready',
              lastAttemptAt: null,
              lastSuccessAt: null,
              lastBoundaryAt: null,
              lastErrorCode: null,
              latestAccountRevision: null,
              latestSourceRevision: null,
              latestCaptureGapErrorCode: null,
              hasUnresolvedCaptureGap: false
            },
            labels: [{
              id: backupId,
              kind: 'daily',
              localDate: '2026-12-04',
              blockId: null,
              timeZone: 'UTC',
              boundaryAt: '2026-12-05T08:00:00Z',
              sourceRevision: 7,
              sourceSchemaVersion: 1,
              archiveFormatVersion: 1,
              status: 'ready',
              unavailableReason: null,
              protected: false
            }]
          }
        : {
            id: backupId,
            kind: 'daily',
            localDate: '2026-12-04',
            blockId: null,
            timeZone: 'UTC',
            boundaryAt: '2026-12-05T08:00:00Z',
            sourceRevision: 7,
            sourceSchemaVersion: 1,
            archiveFormatVersion: 1,
            status: 'ready',
            unavailableReason: null,
            protected: false,
            leakedPayload: 'PRIVATE BACKUP CONTENT'
          },
      error: null
    }));
    const api = createAutomaticAccountBackupApi({
      rpc
    } satisfies AutomaticAccountBackupSupabaseClient);

    render(
      <AutomaticAccountBackupPanel
        api={api}
        accountId={accountId}
        authRefreshSequence={0}
        refreshSequence={0}
        currentDate="2026-12-05"
        isIdentityCurrent={() => true}
        setupError=""
        setupBusy={false}
        onRetrySetup={() => {}}
      />
    );

    expect(await screen.findByText('Yesterday · Daily')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'View backup' }));
    expect(await screen.findByRole('alert').then(node => node.textContent)).toMatch(/preview is incomplete/i);
    expect(screen.queryByText('PRIVATE BACKUP CONTENT')).toBeNull();
    fireEvent.click(screen.getAllByText('Copy diagnostic report')[0]!);
    const report = screen.getByRole('textbox', { name: 'Diagnostic report preview' }) as HTMLTextAreaElement;
    expect(report.value).toContain('"stage": "backup-history"');
    expect(report.value).toContain('"code": "backup.preview.response.invalid"');
    expect(report.value).toContain('"sourceState"');
    expect(report.value).not.toContain('PRIVATE BACKUP CONTENT');
    expect(rpc.mock.calls.map(([name]) => name)).toEqual([
      'tend_list_account_backups',
      'tend_preview_account_backup'
    ]);
  });

  it('identifies the missing status field in the currently deployed preview response', async () => {
    const calls: string[] = [];
    const rpc = vi.fn(async (name: string) => {
      calls.push(name);
      return {
        data: name === 'tend_list_account_backups'
          ? {
              settings: null,
              status: {
                state: 'ready',
                lastAttemptAt: null,
                lastSuccessAt: null,
                lastBoundaryAt: null,
                lastErrorCode: null,
                latestAccountRevision: null,
                latestSourceRevision: null,
                latestCaptureGapErrorCode: null,
                hasUnresolvedCaptureGap: false
              },
              labels: [{
                id: backupId,
                kind: 'daily',
                localDate: '2026-12-04',
                blockId: null,
                timeZone: 'UTC',
                boundaryAt: '2026-12-05T08:00:00Z',
                sourceRevision: 7,
                sourceSchemaVersion: 1,
                archiveFormatVersion: 1,
                status: 'ready',
                unavailableReason: null,
                protected: false
              }]
            }
          : {
              id: backupId,
              kind: 'daily',
              localDate: '2026-12-04',
              blockId: null,
              timeZone: 'UTC',
              boundaryAt: '2026-12-05T08:00:00Z',
              sourceRevision: 7,
              sourceSchemaVersion: 1,
              archiveFormatVersion: 1,
              sourcePayloadHash: payloadHash,
              sourceState: { private: 'synthetic-only' }
            },
        error: null
      };
    });
    const api = createAutomaticAccountBackupApi({
      rpc
    } satisfies AutomaticAccountBackupSupabaseClient);

    render(
      <AutomaticAccountBackupPanel
        api={api}
        accountId={accountId}
        authRefreshSequence={0}
        refreshSequence={0}
        currentDate="2026-12-05"
        isIdentityCurrent={() => true}
        setupError=""
        setupBusy={false}
        onRetrySetup={() => {}}
      />
    );

    expect(await screen.findByText('Yesterday · Daily')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'View backup' }));
    expect(await screen.findByRole('alert').then(node => node.textContent)).toMatch(/history entry is invalid/i);
    expect(screen.getAllByText('Yesterday · Daily').length).toBeGreaterThan(1);
    fireEvent.click(screen.getAllByText('Copy diagnostic report')[0]!);
    const report = screen.getByRole('textbox', { name: 'Diagnostic report preview' }) as HTMLTextAreaElement;
    expect(report.value).toContain('"code": "backup.history.label.invalid"');
    expect(report.value).toContain('"preview.label.status"');
    expect(report.value).not.toContain('synthetic-only');
    expect(calls).toEqual(['tend_list_account_backups', 'tend_preview_account_backup']);
  });
});
