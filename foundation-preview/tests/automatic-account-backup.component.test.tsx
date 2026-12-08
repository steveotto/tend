import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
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

afterEach(cleanup);

function automaticBackupApi() {
  let timeZone = 'America/Los_Angeles';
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
            latestAccountRevision: 7,
            latestSourceRevision: 7,
            latestCaptureGapErrorCode: null,
            hasUnresolvedCaptureGap: false
          },
          labels: [{
            id: backupId,
            kind: 'daily',
            localDate: '2026-12-04',
            blockId: null,
            timeZone,
            boundaryAt: '2026-12-05T08:00:00Z',
            sourceRevision: 7,
            sourceSchemaVersion: 1,
            archiveFormatVersion: 1,
            status: 'ready',
            unavailableReason: null,
            protected: false
          }]
        },
        error: null
      };
    }
    if (functionName === 'tend_preview_account_backup') {
      return {
        data: {
          id: backupId,
          kind: 'daily',
          localDate: '2026-12-04',
          blockId: null,
          timeZone,
          boundaryAt: '2026-12-05T08:00:00Z',
          sourceRevision: 7,
          sourceSchemaVersion: 1,
          archiveFormatVersion: 1,
          status: 'ready',
          unavailableReason: null,
          protected: false,
          sourceState
        },
        error: null
      };
    }
    throw new Error(`Unexpected automatic backup RPC ${functionName}`);
  });
  const client = { rpc } satisfies AutomaticAccountBackupSupabaseClient;
  return { api: createAutomaticAccountBackupApi(client), rpc };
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
    expect(await screen.findByText('Daily history')).toBeTruthy();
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

    expect(await screen.findByText('Daily history')).toBeTruthy();
    expect(screen.getByText('Automatic account backups are active.')).toBeTruthy();
    expect(screen.getByLabelText('Backup time zone')).toHaveProperty('value', 'America/Los_Angeles');
    expect(screen.queryByRole('button', { name: /restore/i })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Preview' }));
    expect(await screen.findByText(
      'Validated read-only preview for revision 7: 0 Rhythms, 0 completion records, and 0 workouts.'
    )).toBeTruthy();

    fireEvent.change(screen.getByLabelText('Backup time zone'), {
      target: { value: 'Europe/Paris' }
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save time zone' }));
    await waitFor(() => {
      expect(screen.getByLabelText('Backup time zone')).toHaveProperty('value', 'Europe/Paris');
    });
    expect(screen.getByText(
      'Backup time zone updated. Existing backup labels keep their original time zone.'
    )).toBeTruthy();
    expect(rpc.mock.calls.map(([name]) => name)).toEqual([
      'tend_list_account_backups',
      'tend_preview_account_backup',
      'tend_set_backup_time_zone',
      'tend_list_account_backups'
    ]);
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

    expect(await screen.findByText('Daily history')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Preview' }));
    expect(await screen.findByRole('alert').then(node => node.textContent)).toMatch(/response failed validation/i);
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

    expect(await screen.findByText('Daily history')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Preview' }));
    expect(await screen.findByRole('alert').then(node => node.textContent)).toMatch(
      /response failed validation/i
    );
    expect(screen.getByText('Daily history')).toBeTruthy();
    fireEvent.click(screen.getAllByText('Copy diagnostic report')[0]!);
    const report = screen.getByRole('textbox', { name: 'Diagnostic report preview' }) as HTMLTextAreaElement;
    expect(report.value).toContain('"code": "backup.history.label.invalid"');
    expect(report.value).toContain('"preview.label.status"');
    expect(report.value).not.toContain('synthetic-only');
    expect(calls).toEqual(['tend_list_account_backups', 'tend_preview_account_backup']);
  });
});
