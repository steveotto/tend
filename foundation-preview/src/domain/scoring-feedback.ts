import type { CategoryId, FoundationPreview, RhythmPreview } from './preview-data.ts';
import type { DatedRhythmCompletion, RhythmCompletionRecord } from './rhythm-completion.ts';
import { foundationRhythmIds } from './foundation-rhythm-associations.ts';
import {
  selectFoundationRhythmScores,
  selectFoundationScore
} from './foundation-scoring.ts';
import type { TimeBlockSettings } from './time-blocks.ts';
import type { RhythmScoreResult } from './rhythm-scoring.ts';
import {
  selectTopLevelCategoryScores,
  type TopLevelCategoryRhythms
} from './category-scoring.ts';

export type FeedbackScoreChange =
  | 'increased'
  | 'became-scored'
  | 'decreased'
  | 'became-unavailable'
  | 'unchanged'
  | 'unscored';

export type FeedbackMetricPair = {
  before: number | null;
  after: number | null;
};

export type ScoringFeedbackEntry = {
  id: string;
  type: 'rhythm' | 'foundation' | 'category';
  before: number | null;
  after: number | null;
  change: FeedbackScoreChange;
  consistency: FeedbackMetricPair;
  onTrack: FeedbackMetricPair;
};

export type ScoringFeedbackImpact = {
  completionId: string;
  rhythmId: string;
  rhythmTitle: string;
  rhythm: ScoringFeedbackEntry;
  affected: readonly ScoringFeedbackEntry[];
  hasScoreIncrease: boolean;
};

function scoreChange(before: number | null, after: number | null): FeedbackScoreChange {
  if (before === null) return after === null ? 'unscored' : 'became-scored';
  if (after === null) return 'became-unavailable';
  if (after > before) return 'increased';
  if (after < before) return 'decreased';
  return 'unchanged';
}

function scoreMetricPair(
  before: RhythmScoreResult | undefined,
  after: RhythmScoreResult | undefined,
  metric: 'consistency' | 'onTrack'
): FeedbackMetricPair {
  const score = (result: RhythmScoreResult | undefined): number | null => {
    if (!result || result.kind !== 'rhythm-score') return null;
    const value = result[metric];
    return value.kind === 'scored' ? value.score : null;
  };
  return { before: score(before), after: score(after) };
}

function metricPairChanged(pair: FeedbackMetricPair): boolean {
  return pair.before !== pair.after;
}

function hasMeaningfulChange(entry: ScoringFeedbackEntry): boolean {
  return entry.change !== 'unchanged'
    && entry.change !== 'unscored'
    || metricPairChanged(entry.consistency)
    || metricPairChanged(entry.onTrack);
}

function hasIncrease(entry: ScoringFeedbackEntry): boolean {
  return entry.before !== null && entry.after !== null && entry.after > entry.before
    || entry.consistency.before !== null
      && entry.consistency.after !== null
      && entry.consistency.after > entry.consistency.before
    || entry.onTrack.before !== null
      && entry.onTrack.after !== null
      && entry.onTrack.after > entry.onTrack.before;
}

export function selectScoringFeedbackImpact({
  rhythms,
  completion,
  archivedRhythmIds,
  historyAvailableRhythmIds,
  evaluationInstant,
  localTimeZone,
  timeBlockSettings,
  availableFoundations,
  availableFoundationIds,
  availableCategoryIds,
  categoryRhythms,
  healthRhythms
}: {
  rhythms: readonly RhythmPreview[];
  completion: RhythmCompletionRecord | DatedRhythmCompletion;
  archivedRhythmIds: readonly string[];
  historyAvailableRhythmIds: ReadonlySet<string>;
  evaluationInstant: Date;
  localTimeZone: string;
  timeBlockSettings: TimeBlockSettings;
  availableFoundations: readonly Pick<FoundationPreview, 'id' | 'categoryId'>[];
  availableFoundationIds: ReadonlySet<string>;
  availableCategoryIds: ReadonlySet<CategoryId>;
  categoryRhythms: TopLevelCategoryRhythms;
  healthRhythms: readonly RhythmPreview[];
}): ScoringFeedbackImpact | null {
  const rhythm = rhythms.find(item => item.id === completion.rhythmId);
  if (!rhythm || rhythm.completionHistory?.some(record => record.id === completion.id)) return null;

  const rhythmsAfter = rhythms.map(item => item.id === rhythm.id
    ? {
        ...item,
        completionHistory: [
          ...(item.completionHistory ?? []),
          { ...completion, rhythmId: rhythm.id }
        ]
      }
    : item);
  const beforeRhythmScores = selectFoundationRhythmScores(
    rhythms,
    archivedRhythmIds,
    historyAvailableRhythmIds,
    evaluationInstant,
    localTimeZone,
    timeBlockSettings
  );
  const afterRhythmScores = selectFoundationRhythmScores(
    rhythmsAfter,
    archivedRhythmIds,
    historyAvailableRhythmIds,
    evaluationInstant,
    localTimeZone,
    timeBlockSettings
  );
  const beforeCategories = selectTopLevelCategoryScores({
    categoryRhythms,
    healthRhythms,
    availableFoundations,
    availableFoundationIds,
    rhythmScores: beforeRhythmScores,
    archivedRhythmIds
  });
  const afterCategories = selectTopLevelCategoryScores({
    categoryRhythms,
    healthRhythms,
    availableFoundations,
    availableFoundationIds,
    rhythmScores: afterRhythmScores,
    archivedRhythmIds
  });
  const rhythmBefore = beforeRhythmScores.get(rhythm.id);
  const rhythmAfter = afterRhythmScores.get(rhythm.id);
  const rhythmHealthBefore = rhythmBefore?.kind === 'rhythm-score' ? rhythmBefore.healthScore : null;
  const rhythmHealthAfter = rhythmAfter?.kind === 'rhythm-score' ? rhythmAfter.healthScore : null;
  const rhythmEntry: ScoringFeedbackEntry = {
    id: rhythm.id,
    type: 'rhythm',
    before: rhythmHealthBefore,
    after: rhythmHealthAfter,
    change: scoreChange(rhythmHealthBefore, rhythmHealthAfter),
    consistency: scoreMetricPair(rhythmBefore, rhythmAfter, 'consistency'),
    onTrack: scoreMetricPair(rhythmBefore, rhythmAfter, 'onTrack')
  };

  const affected: ScoringFeedbackEntry[] = [];
  const linkedFoundationIds = new Set(foundationRhythmIds(rhythm));
  for (const foundation of availableFoundations) {
    if (!linkedFoundationIds.has(foundation.id)) continue;
    const before = selectFoundationScore(
      foundation.id, rhythms, beforeRhythmScores, archivedRhythmIds
    );
    const after = selectFoundationScore(
      foundation.id, rhythmsAfter, afterRhythmScores, archivedRhythmIds
    );
    const entry: ScoringFeedbackEntry = {
      id: foundation.id,
      type: 'foundation',
      before: before.health,
      after: after.health,
      change: scoreChange(before.health, after.health),
      consistency: { before: before.consistency, after: after.consistency },
      onTrack: { before: before.onTrack, after: after.onTrack }
    };
    if (hasMeaningfulChange(entry)) affected.push(entry);
  }

  const linkedCategoryIds = [...new Set(rhythm.categoryIds ?? [])]
    .filter((id): id is CategoryId => availableCategoryIds.has(id as CategoryId));
  for (const categoryId of linkedCategoryIds) {
    const before = beforeCategories.categoryHealthScores.get(categoryId) ?? null;
    const after = afterCategories.categoryHealthScores.get(categoryId) ?? null;
    const entry: ScoringFeedbackEntry = {
      id: categoryId,
      type: 'category',
      before,
      after,
      change: scoreChange(before, after),
      consistency: { before: null, after: null },
      onTrack: { before: null, after: null }
    };
    if (hasMeaningfulChange(entry)) affected.push(entry);
  }

  return {
    completionId: completion.id,
    rhythmId: rhythm.id,
    rhythmTitle: rhythm.title,
    rhythm: rhythmEntry,
    affected,
    hasScoreIncrease: hasIncrease(rhythmEntry) || affected.some(hasIncrease)
  };
}
