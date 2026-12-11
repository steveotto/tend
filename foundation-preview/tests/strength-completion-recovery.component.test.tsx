/** @vitest-environment jsdom */

import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../src/App.tsx';
import { createAuthenticatedPreviewIdentity } from '../src/domain/preview-identity.ts';
import {
  createPreviewEnvelope,
  createSamplePreviewData,
  parsePreviewBackup
} from '../src/domain/preview-state.ts';
import type { PreviewData } from '../src/domain/preview-state.ts';
import type { SavedRhythm } from '../src/domain/rhythm-editor.ts';
import type { PreviewAccountBackupApi } from '../src/storage/preview-account-backup.ts';
import {
  browserPreviewStorage,
  loadPreview,
  PREVIEW_STORAGE_KEY,
  writePreview
} from '../src/storage/preview-storage.ts';
import { installMemoryStorage } from './memory-storage.ts';

const currentDate = '2026-11-06';
const accountId = 'c0000000-0000-4000-8000-000000000288';

function missingCompletionData(): PreviewData {
  const data = createSamplePreviewData();
  const rhythms: SavedRhythm[] = Array.from({ length: 7 }, (_, index) => ({
    id: `user-rhythm-84000000-0000-4000-8000-0000000000${String(index + 1).padStart(2, '0')}`,
    title: `Recovery Workout Rhythm ${index + 1}`,
    cadence: 'Daily',
    timeLabel: 'Anytime',
    timeOfDay: 'anytime',
    personIds: [],
    categoryIds: ['health'],
    schedule: { frequency: 'daily' },
    primaryFoundationId: 'health-strength',
    secondaryFoundationIds: [],
    healthLogCapability: 'workout'
  }));
  data.savedRhythms = rhythms;
  data.archivedRhythmIds = [];
  data.rhythmHistoryIds = rhythms.map(rhythm => rhythm.id);
  data.datedRhythmCompletions = [];
  data.activeRhythmCompletions = [];
  data.completedRhythmIds = [];
  data.strength.workouts = [
    ...rhythms.map((rhythm, index) => ({
      id: `linked-workout-${index + 1}`,
      date: currentDate,
      muscleIds: ['chest' as const],
      rhythmId: rhythm.id,
      rhythmOccurrence: currentDate,
      completionId: `missing-completion-${index + 1}`
    })),
    ...Array.from({ length: 8 }, (_, index) => ({
      id: `unlinked-workout-${index + 1}`,
      date: currentDate,
      muscleIds: ['chest' as const],
      workoutName: `Unlinked workout ${index + 1}`
    }))
  ];
  return data;
}

function completeHistoricalLinks(data: PreviewData): PreviewData {
  const linkedWorkouts = data.strength.workouts.filter(workout => workout.completionId);
  data.datedRhythmCompletions = linkedWorkouts.map(workout => ({
    id: workout.completionId!,
    rhythmId: workout.rhythmId!,
    effectiveDate: currentDate,
    localTime: '08:00',
    timeZone: 'UTC',
    completedAt: `${currentDate}T08:00:00.000Z`,
    recordedAt: `${currentDate}T08:00:00.000Z`
  }));
  return data;
}

beforeEach(() => {
  installMemoryStorage();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('Strength completion recovery', () => {
  it('loads all account records for review but keeps missing links invalid and blocks writes', () => {
    const identity = createAuthenticatedPreviewIdentity(accountId, 1);
    const storage = browserPreviewStorage(identity);
    if (!storage) throw new Error('Synthetic account storage scope is unavailable.');
    const data = missingCompletionData();
    const raw = JSON.stringify(createPreviewEnvelope(data));
    storage.setItem(PREVIEW_STORAGE_KEY, raw);

    const strictValidation = parsePreviewBackup(raw, currentDate);
    expect(strictValidation.valid).toBe(false);
    if (strictValidation.valid) throw new Error('The missing completion links must remain invalid.');
    expect(strictValidation.diagnostic).toMatchObject({
      code: 'preview.strength.completion-link.invalid',
      strengthCompletionLinks: {
        workouts: 15,
        linked: 0,
        unlinked: 8,
        invalid: 7,
        missingCompletion: 7
      }
    });

    const loaded = loadPreview(storage, currentDate);
    expect(loaded).toMatchObject({
      kind: 'loaded-with-warnings',
      warning: {
        code: 'preview.strength.completion-link.invalid',
        strengthCompletionLinks: {
          workouts: 15,
          linked: 0,
          unlinked: 8,
          invalid: 7,
          missingCompletion: 7
        }
      }
    });
    if (loaded.kind !== 'loaded-with-warnings') {
      throw new Error('Missing completion links should load in recovery-review mode.');
    }
    expect(loaded.message).toContain(
      'Strength workout links need review: 15 total, 0 linked, 8 unlinked, 7 invalid; 7 reference missing completion records.'
    );
    expect(loaded.data.savedRhythms.map(rhythm => rhythm.title))
      .toEqual(data.savedRhythms.map(rhythm => rhythm.title));
    expect(loaded.data.strength.workouts).toHaveLength(15);
    expect(loaded.data.strength.workouts.filter(workout => workout.completionId)).toHaveLength(7);
    expect(storage.getItem(PREVIEW_STORAGE_KEY)).toBe(raw);

    const write = writePreview(storage, loaded.data, raw, { currentDate });
    expect(write.kind).toBe('error');
    expect(storage.getItem(PREVIEW_STORAGE_KEY)).toBe(raw);

    const mismatchedData = structuredClone(data);
    mismatchedData.strength.workouts[0]!.rhythmId =
      'user-rhythm-84000000-0000-4000-8000-000000000099';
    const mismatchedRaw = JSON.stringify(createPreviewEnvelope(mismatchedData));
    storage.setItem(PREVIEW_STORAGE_KEY, mismatchedRaw);
    expect(loadPreview(storage, currentDate)).toMatchObject({
      kind: 'corrupt',
      raw: mismatchedRaw
    });
  });

  it('shows the saved account Rhythms and does not start account sync for unresolved links', async () => {
    const identity = createAuthenticatedPreviewIdentity(accountId, 1);
    const storage = browserPreviewStorage(identity);
    if (!storage) throw new Error('Synthetic account storage scope is unavailable.');
    const raw = JSON.stringify(createPreviewEnvelope(missingCompletionData()));
    storage.setItem(PREVIEW_STORAGE_KEY, raw);
    const accountBackupApi: PreviewAccountBackupApi = {
      read: vi.fn(async () => null),
      save: vi.fn(async () => 1)
    };

    render(<App identity={identity} accountBackupApi={accountBackupApi} />);
    expect(await screen.findByText(/Saved data is displayed read-only because of unresolved Strength workout links/)).toBeTruthy();
    await userWaitForTodayView();
    expect(screen.getByRole('button', { name: 'Start workout Recovery Workout Rhythm 1' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Start workout Recovery Workout Rhythm 7' })).toBeTruthy();
    expect(storage.getItem(PREVIEW_STORAGE_KEY)).toBe(raw);
    expect(accountBackupApi.read).not.toHaveBeenCalled();
    expect(accountBackupApi.save).not.toHaveBeenCalled();
  });

  it('blocks an explicit empty-backup replacement and preserves the rejected source across reload', async () => {
    const user = userEvent.setup();
    const createObjectURL = vi.fn((_blob: Blob) => 'blob:exact-recovery-source');
    vi.stubGlobal('URL', {
      createObjectURL,
      revokeObjectURL: vi.fn()
    });
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});

    const identity = createAuthenticatedPreviewIdentity(accountId, 1);
    const storage = browserPreviewStorage(identity);
    if (!storage) throw new Error('Synthetic account storage scope is unavailable.');
    const raw = JSON.stringify(createPreviewEnvelope(missingCompletionData()));
    storage.setItem(PREVIEW_STORAGE_KEY, raw);

    const emptyAccount = createSamplePreviewData();
    emptyAccount.savedRhythms = [];
    emptyAccount.archivedRhythmIds = [];
    emptyAccount.rhythmHistoryIds = [];
    emptyAccount.datedRhythmCompletions = [];
    emptyAccount.activeRhythmCompletions = [];
    emptyAccount.completedRhythmIds = [];
    emptyAccount.rhythmCompletionOverrides = [];
    emptyAccount.strength.workouts = [];
    const emptyBackupRaw = JSON.stringify(createPreviewEnvelope(emptyAccount));
    expect(parsePreviewBackup(emptyBackupRaw, currentDate).valid).toBe(true);

    const accountBackupApi: PreviewAccountBackupApi = {
      read: vi.fn(async () => null),
      save: vi.fn(async () => 1)
    };

    const firstApp = render(<App identity={identity} accountBackupApi={accountBackupApi} />);
    expect(await screen.findByText(/Saved data is displayed read-only because of unresolved Strength workout links/)).toBeTruthy();
    await userWaitForTodayView();
    expect(screen.getByRole('button', { name: 'Start workout Recovery Workout Rhythm 1' })).toBeTruthy();

    await user.click(screen.getByRole('button', { name: 'Open settings menu' }));
    await user.click(await screen.findByRole('button', { name: 'Backup & recovery' }));
    await user.upload(
      screen.getByLabelText('Import backup'),
      new File([emptyBackupRaw], 'synthetic-empty-account.json', { type: 'application/json' })
    );
    const dialog = await screen.findByRole('dialog', { name: 'Replace data on this device?' });
    await user.click(within(dialog).getByRole('button', { name: 'Replace with backup' }));

    expect(await screen.findAllByText(/this recovery review is read-only\. No local data was changed/i)).toHaveLength(1);
    expect(storage.getItem(PREVIEW_STORAGE_KEY)).toBe(raw);
    expect(accountBackupApi.read).not.toHaveBeenCalled();
    expect(accountBackupApi.save).not.toHaveBeenCalled();

    await user.click(await screen.findByRole('button', { name: /Troubleshooting/ }));
    await user.click(await screen.findByRole('button', { name: /Download exact saved source/ }));
    const downloadedSource = createObjectURL.mock.calls[0]?.[0];
    if (!downloadedSource) throw new Error('The exact local source was not offered for download.');
    expect(await downloadedSource.text()).toBe(raw);
    expect(accountBackupApi.read).not.toHaveBeenCalled();
    expect(accountBackupApi.save).not.toHaveBeenCalled();

    firstApp.unmount();
    render(<App identity={identity} accountBackupApi={accountBackupApi} />);
    expect(await screen.findByText(/Saved data is displayed read-only because of unresolved Strength workout links/)).toBeTruthy();
    await userWaitForTodayView();
    expect(screen.getByRole('button', { name: 'Start workout Recovery Workout Rhythm 1' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Start workout Recovery Workout Rhythm 7' })).toBeTruthy();
    expect(storage.getItem(PREVIEW_STORAGE_KEY)).toBe(raw);
    expect(accountBackupApi.read).not.toHaveBeenCalled();
    expect(accountBackupApi.save).not.toHaveBeenCalled();
  });

  it('round-trips valid historical completions and linked workouts through load and save', () => {
    const identity = createAuthenticatedPreviewIdentity(accountId, 1);
    const storage = browserPreviewStorage(identity);
    if (!storage) throw new Error('Synthetic account storage scope is unavailable.');
    const data = completeHistoricalLinks(missingCompletionData());
    const original = JSON.stringify(createPreviewEnvelope(data));
    storage.setItem(PREVIEW_STORAGE_KEY, original);

    const loaded = loadPreview(storage, currentDate);
    expect(loaded.kind).toBe('loaded');
    if (loaded.kind !== 'loaded') throw new Error('Valid history should load normally.');
    expect(loaded.data.datedRhythmCompletions).toHaveLength(7);
    expect(loaded.data.strength.workouts.filter(workout => workout.completionId)).toHaveLength(7);

    const saved = writePreview(storage, loaded.data, original, { currentDate });
    expect(saved.kind).toBe('saved');
    if (saved.kind !== 'saved') throw new Error('Valid history should save normally.');
    const reloaded = loadPreview(storage, currentDate);
    expect(reloaded.kind).toBe('loaded');
    if (reloaded.kind !== 'loaded') throw new Error('Saved valid history should reload normally.');
    expect(reloaded.data.datedRhythmCompletions).toHaveLength(7);
    expect(reloaded.data.strength.workouts.filter(workout => workout.completionId)).toHaveLength(7);
    expect(reloaded.data.datedRhythmCompletions.map(completion => completion.id))
      .toEqual(data.datedRhythmCompletions.map(completion => completion.id));
  });
});

async function userWaitForTodayView() {
  await screen.findByRole('region', { name: "Today's plan" });
  await waitFor(() => {
    const fullDayButton = document.querySelector<HTMLButtonElement>('.home-today-plan__view-switch button:last-child');
    if (fullDayButton?.getAttribute('aria-pressed') !== 'true' && fullDayButton) fireEvent.click(fullDayButton);
    for (const button of document.querySelectorAll<HTMLButtonElement>('.home-today-plan__row:not(.home-today-plan__row--tended)')) {
      if (button.getAttribute('aria-expanded') === 'false') fireEvent.click(button);
    }
  });
}
