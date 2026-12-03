import { areas } from '../domain/preview-data.ts';
import type {
  FeedbackMetricPair,
  ScoringFeedbackEntry,
  ScoringFeedbackImpact
} from '../domain/scoring-feedback.ts';
import type { FoundationPreview } from '../domain/preview-data.ts';
import { formatScore } from '../domain/score-display.ts';
import { AreaIcon } from './AreaIcon.tsx';
import { CategoryHealthBadge } from './Cards.tsx';
import { FoundationIcon } from './FoundationIcon.tsx';
import { MoneyGoalDialog } from './MoneyGoalDialog.tsx';

function scoreLabel(value: number | null): string {
  return value === null ? 'Not scored' : formatScore(value);
}

function displayedScore(value: number | null): number | null {
  const formatted = formatScore(value);
  if (formatted === '—') return null;
  const parsed = Number(formatted);
  return Number.isFinite(parsed) ? parsed : null;
}

function displayedDelta({ before, after }: FeedbackMetricPair): number | null {
  const displayedBefore = displayedScore(before);
  const displayedAfter = displayedScore(after);
  if (displayedBefore === null || displayedAfter === null) return null;
  return displayedAfter - displayedBefore;
}

function ScoreChangeBadge({ before, after }: FeedbackMetricPair) {
  if (before === null && after !== null) {
    return <span className="scoring-feedback__badge scoring-feedback__badge--status">Now scored</span>;
  }
  if (before !== null && after === null) {
    return <span className="scoring-feedback__badge scoring-feedback__badge--status">Unavailable</span>;
  }
  const delta = displayedDelta({ before, after });
  if (delta === null || delta === 0) return null;
  return (
    <span className={`scoring-feedback__badge${delta < 0 ? ' scoring-feedback__badge--negative' : ''}`}>
      {delta > 0 ? '+' : ''}{delta}
    </span>
  );
}

function ScoreComparison({
  label,
  before,
  after
}: FeedbackMetricPair & { label: string }) {
  return (
    <div className="scoring-feedback__score-comparison" aria-label={`${label} score change`}>
      <CategoryHealthBadge
        score={before}
        accessibleLabel={`${label} before: ${scoreLabel(before)}`}
        appearance="rounded"
        className="scoring-feedback__scorebox"
      />
      <span className="scoring-feedback__arrow" aria-hidden="true">→</span>
      <CategoryHealthBadge
        score={after}
        accessibleLabel={`${label} after: ${scoreLabel(after)}`}
        appearance="rounded"
        className="scoring-feedback__scorebox"
      />
      <span className="scoring-feedback__change-slot">
        <ScoreChangeBadge before={before} after={after} />
      </span>
    </div>
  );
}

function MetricDetail({
  label,
  pair
}: {
  label: string;
  pair: FeedbackMetricPair;
}) {
  const delta = displayedDelta(pair);
  const stateLabel = pair.before === null && pair.after === null
    ? 'unavailable'
    : pair.before === null
      ? 'now available'
      : pair.after === null
        ? 'unavailable'
        : 'unchanged';
  return (
    <div className="scoring-feedback__metric">
      <span>{label}</span>
      {delta !== null && delta !== 0
        ? <ScoreChangeBadge before={pair.before} after={pair.after} />
        : (
          <span
            className="scoring-feedback__metric-state"
            aria-label={`${label} ${stateLabel}`}
          >
            —
          </span>
        )}
    </div>
  );
}

function ComponentChanges({ entry }: { entry: ScoringFeedbackEntry }) {
  return (
    <div className="scoring-feedback__metrics">
      <MetricDetail label="On Track" pair={entry.onTrack} />
      <MetricDetail label="Consistency" pair={entry.consistency} />
    </div>
  );
}

function ImpactName({
  entry,
  foundations
}: {
  entry: ScoringFeedbackEntry;
  foundations: readonly Pick<FoundationPreview, 'id' | 'name'>[];
}) {
  if (entry.type === 'category') {
    const category = areas.find(item => item.id === entry.id);
    if (!category) return <>{entry.id}</>;
    return (
      <div className="scoring-feedback__entry-name">
        <span className="scoring-feedback__entry-copy">
          <span className="scoring-feedback__type">Category</span>
          <span className="scoring-feedback__entry-label">
            <AreaIcon id={category.id} />
            <strong>{category.label}</strong>
          </span>
        </span>
      </div>
    );
  }

  const foundation = foundations.find(item => item.id === entry.id);
  return (
    <div className="scoring-feedback__entry-name">
      <span className="scoring-feedback__entry-copy">
        <span className="scoring-feedback__type">Foundation</span>
        <span className="scoring-feedback__entry-label">
          <FoundationIcon id={entry.id} />
          <strong>{foundation?.name ?? entry.id}</strong>
        </span>
      </span>
    </div>
  );
}

function ImpactEntry({
  entry,
  foundations
}: {
  entry: ScoringFeedbackEntry;
  foundations: readonly Pick<FoundationPreview, 'id' | 'name'>[];
}) {
  return (
    <li className="scoring-feedback__entry">
      <div className="scoring-feedback__entry-main">
        <ImpactName entry={entry} foundations={foundations} />
        <ScoreComparison label={entry.type} before={entry.before} after={entry.after} />
        <ComponentChanges entry={entry} />
      </div>
    </li>
  );
}

function RhythmScoreDetail({ entry }: { entry: ScoringFeedbackEntry }) {
  return (
    <section className="scoring-feedback__rhythm-detail" aria-labelledby="scoring-feedback-rhythm-title">
      <div className="scoring-feedback__summary-row">
        <h3 id="scoring-feedback-rhythm-title">Rhythm Health</h3>
        <ScoreComparison label="Rhythm Health" before={entry.before} after={entry.after} />
      </div>
      <ComponentChanges entry={entry} />
    </section>
  );
}

function hasRawIncrease(pair: FeedbackMetricPair): boolean {
  return pair.before !== null && pair.after !== null && pair.after > pair.before;
}

function hasImproved(entry: ScoringFeedbackEntry): boolean {
  return entry.change === 'increased'
    || hasRawIncrease(entry.consistency)
    || hasRawIncrease(entry.onTrack);
}

export function ScoringFeedbackPanel({
  impact,
  foundations,
  canUndo,
  undoPending,
  undoError,
  onUndo,
  onClose
}: {
  impact: ScoringFeedbackImpact;
  foundations: readonly Pick<FoundationPreview, 'id' | 'name'>[];
  canUndo: boolean;
  undoPending: boolean;
  undoError: string | null;
  onUndo?: () => void;
  onClose: () => void;
}) {
  const improvedEntries = impact.affected
    .filter(hasImproved)
    .sort((left, right) => left.type === right.type
      ? 0
      : left.type === 'category' ? -1 : 1);
  const announcement = [
    `${impact.rhythmTitle} tended.`,
    `Rhythm Health ${scoreLabel(impact.rhythm.before)} to ${scoreLabel(impact.rhythm.after)}.`,
    improvedEntries.length > 0
      ? `${improvedEntries.length} linked ${improvedEntries.length === 1 ? 'score' : 'scores'} strengthened.`
      : impact.hasScoreIncrease
        ? 'A score improved.'
        : 'Your progress is recorded.'
  ].join(' ');

  return (
    <MoneyGoalDialog
      title={`${impact.rhythmTitle} tended`}
      titleId="scoring-feedback-title"
      labelledBy="scoring-feedback-title"
      titleLeadingAction={<span className="scoring-feedback__check" aria-hidden="true">✓</span>}
      initialFocusId="scoring-feedback-title"
      closeLabel="Close scoring feedback"
      dialogClassName="scoring-feedback-dialog"
      bodyClassName="scoring-feedback-dialog__body"
      scrollableBody
      portalToBody
      closeOnEscape
      trapFocus
      footer={canUndo && onUndo ? (
        <footer className="scoring-feedback__footer">
          <button
            type="button"
            className="scoring-feedback__undo"
            disabled={undoPending}
            onClick={onUndo}
          >
            Undo
          </button>
        </footer>
      ) : undefined}
      onClose={onClose}
    >
      <div className="scoring-feedback__content">
        <p className="sr-only" role="status" aria-live="polite" aria-atomic="true">
          {announcement}
        </p>
        <RhythmScoreDetail entry={impact.rhythm} />
        {improvedEntries.length > 0 ? (
          <section className="scoring-feedback__full-list" aria-labelledby="scoring-feedback-related-title">
            <h3 id="scoring-feedback-related-title">Also strengthened</h3>
            <ul>
              {improvedEntries.map(entry => (
                <ImpactEntry
                  key={`${entry.type}:${entry.id}`}
                  entry={entry}
                  foundations={foundations}
                />
              ))}
            </ul>
          </section>
        ) : !impact.hasScoreIncrease ? (
          <p className="scoring-feedback__recorded" role="status">
            Tended · Your progress is recorded.
          </p>
        ) : null}
        {undoError && (
          <p className="scoring-feedback__undo-error" role="alert">
            {undoError}
          </p>
        )}
      </div>
    </MoneyGoalDialog>
  );
}
