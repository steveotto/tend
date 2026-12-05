import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { AutomaticAccountBackupPanel } from '../src/components/AutomaticAccountBackupPanel.tsx';
import { createEmptyPreviewData, createPreviewEnvelope } from '../src/domain/preview-state.ts';
import type { AutomaticAccountBackupSupabaseClient } from '../src/storage/preview-account-backup.ts';
import { createAutomaticAccountBackupApi } from '../src/storage/preview-account-backup.ts';

const accountId = 'a0000000-0000-4000-8000-000000000001';
const backupId = 'b0000000-0000-4000-8000-000000000002';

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
            lastErrorCode: null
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
  it('initializes the time zone, shows history, and validates a read-only preview', async () => {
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
      />
    );

    expect(await screen.findByText('Daily history')).toBeTruthy();
    expect(screen.getByText('Automatic account backups are active.')).toBeTruthy();
    expect(screen.getByLabelText('Backup time zone')).toHaveProperty('value', 'America/Los_Angeles');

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
});
