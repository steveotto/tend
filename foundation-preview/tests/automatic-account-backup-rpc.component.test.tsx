import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { AutomaticAccountBackupPanel } from '../src/components/AutomaticAccountBackupPanel.tsx';
import { convertClassicStateToPreviewEnvelope } from '../src/storage/canonical-account.ts';
import {
  createAutomaticAccountBackupApi,
  type AutomaticAccountBackupSupabaseClient
} from '../src/storage/preview-account-backup.ts';

const rpcUrl = process.env.TEND_BACKUP_RPC_URL;
const authToken = process.env.TEND_BACKUP_RPC_TOKEN;
const currentDate = process.env.TEND_BACKUP_RPC_CURRENT_DATE ?? (() => {
  const dateParts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/New_York',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).formatToParts(new Date());
  const part = (type: string) => dateParts.find(datePart => datePart.type === type)?.value;
  const year = part('year');
  const month = part('month');
  const day = part('day');
  if (!year || !month || !day) throw new Error('Could not determine the current New York date.');
  return `${year}-${month}-${day}`;
})();
const authenticatedRpcTest = rpcUrl && authToken ? describe : describe.skip;

afterEach(cleanup);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

authenticatedRpcTest('authenticated protected restore integration', () => {
  it('previews and restores a ready safety copy through PostgREST and the real panel', async () => {
    let previewResponse: unknown;
    let previewCalls = 0;
    let restoreCalls = 0;
    const client = {
      rpc: async (functionName: string, parameters: Record<string, unknown>) => {
        const response = await fetch(`${rpcUrl}/rpc/${functionName}`, {
          method: 'POST',
          headers: {
            authorization: `Bearer ${authToken}`,
            'content-type': 'application/json'
          },
          body: JSON.stringify(parameters)
        });
        const data: unknown = await response.json();
        if (functionName === 'tend_preview_account_backup') {
          previewResponse = data;
          previewCalls += 1;
        }
        if (functionName === 'tend_restore_account_backup'
          || functionName === 'tend_restore_account_backup_upgrade') restoreCalls += 1;
        return response.ok
          ? { data, error: null }
          : { data: null, error: data };
      }
    } satisfies AutomaticAccountBackupSupabaseClient;
    const api = createAutomaticAccountBackupApi(client);

    render(
      <AutomaticAccountBackupPanel
        api={api}
        accountId="a0000000-0000-4000-8000-000000000001"
        authRefreshSequence={0}
        refreshSequence={0}
        currentDate={currentDate}
        isIdentityCurrent={() => true}
        setupError=""
        setupBusy={false}
        onRetrySetup={() => {}}
        restoreReady
        localRaw="synthetic-local-state"
        restoreGuard={expected => expected === 'synthetic-local-state'}
      />
    );

    const dailyRow = (await screen.findAllByRole('listitem'))
      .find(row => row.textContent?.includes('· Daily'));
    if (!dailyRow) throw new Error('The synthetic daily checkpoint was not rendered in history.');
    fireEvent.click(within(dailyRow).getByRole('button', { name: 'View backup' }));
    const dailyDetails = await screen.findByRole('dialog', { name: 'Backup details' });
    expect(await within(dailyDetails).findByText('Validated read-only. Viewing this backup did not change account data.')).toBeTruthy();
    fireEvent.click(within(dailyDetails).getByRole('button', { name: 'Restore this backup' }));
    await screen.findByRole('heading', { name: 'Restore this backup?' });
    fireEvent.click(screen.getByRole('button', { name: 'Restore this backup' }));
    expect(await screen.findByText(/Backup restored\. Your previous account data is available as a protected recovery copy/)).toBeTruthy();

    const firstSafetyLabelInRow = await screen.findByText('Before your last restore', { selector: 'strong' });
    const firstSafetyRow = firstSafetyLabelInRow.closest('li');
    if (!firstSafetyRow) throw new Error('The first protected safety copy was not rendered in history.');
    const firstSafetyLabel = (await api.list()).labels.find(label =>
      label.kind === 'pre-restore' && label.protected && label.status === 'ready'
    );
    if (!firstSafetyLabel) throw new Error('The first protected safety copy metadata was unavailable.');
    fireEvent.click(within(firstSafetyRow).getByRole('button', { name: 'View backup' }));
    const safetyDetails = await screen.findByRole('dialog', { name: 'Backup details' });
    expect(await within(safetyDetails).findByText('Validated read-only. Viewing this backup did not change account data.')).toBeTruthy();
    const technicalDetails = within(safetyDetails).getByText('Technical details').closest('details')!;
    expect(technicalDetails.open).toBe(false);
    fireEvent.click(within(technicalDetails).getByText('Technical details'));
    expect(within(technicalDetails).getByText(/source revision/)).toBeTruthy();
    fireEvent.click(within(safetyDetails).getByRole('button', { name: 'Restore this backup' }));
    await screen.findByRole('heading', { name: 'Restore this backup?' });
    expect(screen.getByText(/Up to two recent recovery copies are kept/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Restore this backup' }));
    expect(await screen.findByText(/Backup restored\. Your previous account data is available as a protected recovery copy/)).toBeTruthy();

    const safetyCopies = (await api.list()).labels.filter(label =>
      label.kind === 'pre-restore' && label.protected && label.status === 'ready'
    );
    expect(safetyCopies).toHaveLength(2);
    expect(safetyCopies.some(label => label.restoreSourceLabelId === firstSafetyLabel.id)).toBe(true);
    expect(restoreCalls).toBe(2);
    expect(previewCalls).toBe(4);
    expect(screen.queryByText(/An automatic backup history entry is invalid/)).toBeNull();

    const result = isRecord(previewResponse) ? previewResponse : null;
    expect(result).toMatchObject({
      status: 'ready',
      unavailableReason: null,
      protected: true
    });
    const sourceState = result && isRecord(result.sourceState) ? result.sourceState : null;
    const envelope = sourceState && isRecord(sourceState.tend2AuthenticatedEnvelope)
      ? sourceState.tend2AuthenticatedEnvelope
      : null;
    const data = envelope && isRecord(envelope.data) ? envelope.data : null;
    expect(data).not.toBeNull();
    const preview = convertClassicStateToPreviewEnvelope(sourceState, currentDate);
    expect(preview.data.savedRhythms).toHaveLength(1);
    expect(preview.data.savedRhythms[0]?.title).toBe('Daily connection');
    expect(sourceState?.personDetails).toMatchObject([
      { personId: 'person-a', photoDataUrl: 'data:image/jpeg;base64,/9j/2Q==' },
      { personId: 'person-b', photoDataUrl: 'data:image/jpeg;base64,/9j/2Q==' }
    ]);
    expect(sourceState?.strength).toMatchObject({
      workouts: [{ id: 'workout-later', rhythmId: 'rhythm-a', completionId: 'completion-a' }]
    });
  }, 15000);
});
