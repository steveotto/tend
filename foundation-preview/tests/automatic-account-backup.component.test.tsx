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
    prayers: [],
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
              sourceSchemaVersion: 65,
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
              boundaryAt: '2026-12-05T12:05:00Z',
              sourceRevision: rotated ? null : 7,
              sourceSchemaVersion: 65,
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
          sourceSchemaVersion: 1,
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
    expect(screen.queryByRole('button', { name: 'Restore this version' })).toBeNull();
    const detail = await openSavedVersion();
    expect(detail.getByText(/0 People, 0 Prayer requests, 0 Prayer history logs/)).toBeTruthy();
    expect(detail.queryByRole('button', { name: 'Restore this version' })).toBeNull();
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
    fireEvent.click(screen.getByRole('button', { name: 'Restore this version' }));
    expect(await screen.findByRole('heading', { name: 'Restore this historical checkpoint?' })).toBeTruthy();
    expect(screen.getByText(/This replaces your account data with this backup/)).toBeTruthy();
    expect(rpc.mock.calls.some(([name]) => name === 'tend_restore_account_backup')).toBe(false);

    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(await screen.findByText('Restore cancelled. No account data was changed.')).toBeTruthy();
    expect(rpc.mock.calls.some(([name]) => name === 'tend_restore_account_backup')).toBe(false);

    await openSavedVersion();
    fireEvent.click(screen.getByRole('button', { name: 'Restore this version' }));
    await screen.findByRole('heading', { name: 'Restore this historical checkpoint?' });
    fireEvent.click(screen.getByRole('button', { name: 'Confirm restore' }));
    expect(await screen.findByText(/Account data was restored from revision 7 as revision 8/)).toBeTruthy();
    expect(await screen.findByText('Today · Pre-restore')).toBeTruthy();
    expect(screen.getByText(/Created before restoring checkpoint revision 7; account revision 8 followed/)).toBeTruthy();
    const safetyRow = screen.getByText('Today · Pre-restore').closest('li');
    expect(safetyRow).toBeTruthy();
    expect(within(safetyRow!).getByText(
      /Created before restoring checkpoint revision 7; account revision 8 followed/
    )).toBeTruthy();
    fireEvent.click(within(safetyRow!).getByRole('button', { name: 'View backup' }));
    const safetyDetail = await screen.findByRole('dialog', { name: 'Backup details' });
    expect(await within(safetyDetail).findByText(/Validated read-only/)).toBeTruthy();
    expect(within(safetyDetail).getByRole('button', { name: 'Restore this version' })).toBeTruthy();
    fireEvent.click(within(safetyDetail).getByRole('button', { name: 'Restore this version' }));
    expect(await screen.findByText(
      /This safety copy was saved before restoring checkpoint revision 7; that restore advanced the account to revision 8/
    )).toBeTruthy();
    expect(screen.getByText(/only the oldest eligible protected copy is rotated/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Confirm restore' }));
    expect(await screen.findByText(/Account data was restored from revision 7 as revision 9/)).toBeTruthy();
    expect(rpc.mock.calls.filter(([name]) => name === 'tend_restore_account_backup')).toHaveLength(2);
    expect(rpc.mock.calls.filter(([name]) => name === 'tend_restore_account_backup')[1]?.[1])
      .toMatchObject({
        p_label_id: safetyBackupId,
        p_expected_revision: 8,
        p_expected_source_revision: 7,
        p_expected_payload_hash: payloadHash
      });
    const oldestSafetyRow = screen.getByText(/account revision 8 followed/).closest('li');
    expect(oldestSafetyRow).toBeTruthy();
      fireEvent.click(within(oldestSafetyRow!).getByRole('button', { name: 'View backup' }));
      const oldestSafetyDetail = await screen.findByRole('dialog', { name: 'Backup details' });
      await within(oldestSafetyDetail).findByText(/Validated read-only/);
      fireEvent.click(within(oldestSafetyDetail).getByRole('button', { name: 'Restore this version' }));
    await screen.findByRole('heading', { name: 'Restore this historical checkpoint?' });
    fireEvent.click(screen.getByRole('button', { name: 'Confirm restore' }));
    expect(await screen.findByText(/Account data was restored from revision 7 as revision 10/)).toBeTruthy();
    const rotatedSafetyRow = screen.getByText(/account revision 8 followed/).closest('li');
    expect(rotatedSafetyRow).toBeTruthy();
    expect(within(rotatedSafetyRow!).getByText('Unavailable backup')).toBeTruthy();
    fireEvent.click(within(rotatedSafetyRow!).getByRole('button', { name: 'View backup' }));
    expect(await screen.findByText(/unavailable and cannot be validated or restored/i)).toBeTruthy();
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
    const restoreTrigger = within(detail).getByRole('button', { name: 'Restore this version' });
    restoreTrigger.focus();
    fireEvent.click(restoreTrigger);
    const heading = await screen.findByRole('heading', {
      name: 'Restore this historical checkpoint?'
    });
    const dialog = screen.getByRole('dialog');
    expect(document.activeElement).toBe(heading);

    const first = dialog.querySelector<HTMLElement>('button:not([disabled])');
    const last = screen.getByRole('button', { name: 'Confirm restore' });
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
    fireEvent.click(screen.getByRole('button', { name: 'Restore this version' }));
    await screen.findByRole('heading', { name: 'Restore this historical checkpoint?' });
    fireEvent.click(screen.getByRole('button', { name: 'Confirm restore' }));

    expect(await screen.findByText(/Account data was restored from revision 7 as revision 8/)).toBeTruthy();
    expect(restore).toHaveBeenCalledTimes(1);
    expect(screen.getByText('Today · Pre-restore')).toBeTruthy();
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
    fireEvent.click(screen.getByRole('button', { name: 'Restore this version' }));
    expect((await screen.findByRole('alert')).textContent).toMatch(/Save this device and resolve any sync conflict/);
    expect(screen.queryByRole('heading', { name: 'Restore this historical checkpoint?' })).toBeNull();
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
    fireEvent.click(screen.getByRole('button', { name: 'Restore this version' }));
    await screen.findByRole('heading', { name: 'Restore this historical checkpoint?' });
    fireEvent.click(screen.getByRole('button', { name: 'Confirm restore' }));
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
