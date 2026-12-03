import { describe, expect, it } from 'vitest';
import { selectScoringFeedbackImpact } from '../src/domain/scoring-feedback.ts';
import { createRhythmSeason } from '../src/domain/rhythm-seasons.ts';
import { DEFAULT_TIME_BLOCK_SETTINGS } from '../src/domain/time-blocks.ts';
import {
  foundationCatalogue,
  marriageRhythms,
  type RhythmPreview
} from '../src/domain/preview-data.ts';
import type { RhythmCompletionRecord } from '../src/domain/rhythm-completion.ts';

const rhythmId = 'scoring-feedback-daily';
const evaluationInstant = new Date('2026-10-27T18:00:00.000Z');
const trackingStartDate = '2026-10-22';
const schedule = { frequency: 'daily' } as const;
const foundation = foundationCatalogue.find(item => item.id === 'connection');

function rhythm(overrides: Partial<RhythmPreview> = {}): RhythmPreview {
  return {
    ...marriageRhythms[0]!,
    id: rhythmId,
    title: 'Share a daily check-in',
    cadence: 'Daily',
    schedule,
    categoryIds: ['marriage', 'dating', 'marriage'],
    primaryFoundationId: 'connection',
    secondaryFoundationIds: ['connection', 'communication', 'dating-connection'],
    createdLocalDate: trackingStartDate,
    createdTimeZone: 'UTC',
    scoring: {
      trackingStartDate,
      timeZone: 'UTC',
      scheduleHistory: [
        createRhythmSeason(rhythmId, trackingStartDate, schedule)
      ]
    },
    completionHistory: [
      { id: 'first-completion', effectiveDate: trackingStartDate }
    ],
    ...overrides
  };
}

function selectImpact(
  selectedRhythm: RhythmPreview,
  completion: RhythmCompletionRecord
) {
  if (!foundation) throw new Error('Connection Foundation fixture is missing.');
  const linkedFoundations = foundationCatalogue.filter(item =>
    ['connection', 'communication', 'dating-connection'].includes(item.id)
  );
  return selectScoringFeedbackImpact({
    rhythms: [selectedRhythm],
    completion,
    archivedRhythmIds: [],
    historyAvailableRhythmIds: new Set([selectedRhythm.id]),
    evaluationInstant,
    localTimeZone: 'UTC',
    timeBlockSettings: DEFAULT_TIME_BLOCK_SETTINGS,
    availableFoundations: linkedFoundations,
    availableFoundationIds: new Set(linkedFoundations.map(item => item.id)),
    availableCategoryIds: new Set(['marriage', 'dating']),
    categoryRhythms: {
      faith: [],
      marriage: [selectedRhythm],
      dating: [selectedRhythm],
      parenting: [],
      friendships: []
    },
    healthRhythms: []
  });
}

describe('scoring feedback impact selection', () => {
  it('uses the same scoring instant and reports unique linked Foundation and Category increases', () => {
    const impact = selectImpact(rhythm(), {
      id: 'today-completion',
      rhythmId,
      effectiveDate: '2026-10-27'
    });

    expect(impact?.rhythm.change).toBe('increased');
    expect(impact?.rhythm.after).toBeGreaterThan(impact?.rhythm.before ?? 0);
    expect(impact?.affected.map(entry => `${entry.type}:${entry.id}`)).toEqual([
      'foundation:connection',
      'foundation:communication',
      'foundation:dating-connection',
      'category:marriage',
      'category:dating'
    ]);
    expect(new Set(impact?.affected.map(entry => `${entry.type}:${entry.id}`)).size)
      .toBe(impact?.affected.length);
    expect(impact?.hasScoreIncrease).toBe(true);

    expect(selectImpact(rhythm(), {
      id: 'first-completion',
      rhythmId,
      effectiveDate: trackingStartDate
    })).toBeNull();
  });

  it('distinguishes an unavailable score becoming scored from a numeric increase', () => {
    const untracked = rhythm({ completionHistory: undefined });
    const impact = selectScoringFeedbackImpact({
      rhythms: [untracked],
      completion: {
        id: 'first-tend',
        rhythmId,
        effectiveDate: '2026-10-27'
      },
      archivedRhythmIds: [],
      historyAvailableRhythmIds: new Set(),
      evaluationInstant,
      localTimeZone: 'UTC',
      timeBlockSettings: DEFAULT_TIME_BLOCK_SETTINGS,
      availableFoundations: foundation ? [foundation] : [],
      availableFoundationIds: new Set(foundation ? [foundation.id] : []),
      availableCategoryIds: new Set(['marriage']),
      categoryRhythms: {
        faith: [],
        marriage: [untracked],
        dating: [],
        parenting: [],
        friendships: []
      },
      healthRhythms: []
    });

    expect(impact?.rhythm.before).toBeNull();
    expect(impact?.rhythm.after).not.toBeNull();
    expect(impact?.rhythm.change).toBe('became-scored');
    expect(impact?.hasScoreIncrease).toBe(false);
  });
});
