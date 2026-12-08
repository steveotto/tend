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

authenticatedRpcTest('authenticated backup history to preview integration', () => {
  it('previews a synthetic checkpoint through PostgREST and the real panel', async () => {
    let previewResponse: unknown;
    let previewCalls = 0;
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
      />
    );

    const labels = await screen.findAllByText('Daily history');
    const label = labels[0];
    if (!label) throw new Error('The synthetic backup history did not contain a ready label.');
    const row = label.closest('li');
    if (!row) throw new Error('The synthetic backup label was not rendered in history.');
    fireEvent.click(within(row).getByRole('button', { name: 'Preview' }));

    expect(await screen.findByText(/^Validated read-only preview for revision \d+:/)).toBeTruthy();
    expect(screen.queryByText(/An automatic backup history entry is invalid/)).toBeNull();
    expect(previewCalls).toBe(1);

    const result = isRecord(previewResponse) ? previewResponse : null;
    expect(result).toMatchObject({
      status: 'ready',
      unavailableReason: null,
      protected: false
    });
    const sourceState = result && isRecord(result.sourceState) ? result.sourceState : null;
    const envelope = sourceState && isRecord(sourceState.tend2AuthenticatedEnvelope)
      ? sourceState.tend2AuthenticatedEnvelope
      : null;
    const data = envelope && isRecord(envelope.data) ? envelope.data : null;
    expect(data).not.toBeNull();
    const preview = convertClassicStateToPreviewEnvelope(sourceState, currentDate);
    expect(preview.data.savedRhythms).toEqual([]);
    expect(sourceState?.personDetails).toMatchObject([
      { personId: 'person-a', photoDataUrl: 'data:image/jpeg;base64,/9j/2Q==' },
      { personId: 'person-b', photoDataUrl: 'data:image/jpeg;base64,/9j/2Q==' }
    ]);
    expect(sourceState?.strength).toMatchObject({
      workouts: [{ id: 'workout-later', rhythmId: 'rhythm-a', completionId: 'completion-a' }]
    });
  }, 15000);
});
