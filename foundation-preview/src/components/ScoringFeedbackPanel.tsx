import { useState } from 'react';
import { areas } from '../domain/preview-data.ts';
import type {
  FeedbackMetricPair,
  ScoringFeedbackEntry,
  ScoringFeedbackImpact
} from '../domain/scoring-feedback.ts';
import type { FoundationPreview } from '../domain/preview-data.ts';
import { formatScore } from '../domain/score-display.ts';
import { AreaIcon } from './AreaIcon.tsx';
import { FoundationIcon } from './FoundationIcon.tsx';
import { MoneyGoalDialog } from './MoneyGoalDialog.tsx';

function scoreLabel(value: number | null): string {
  return value === null ? 'Not scored' : formatScore(value);
}

function displayedDelta(entry: ScoringFeedbackEntry): number | null {
  if (entry.before === null || entry.after === null) return null;
  const before = Number(formatScore(entry.before));
  const after = Number(formatScore(entry.after));
  return Number.isFinite(before) && Number.isFinite(after) ? after - before : null;
}

function ScoreBadge({ entry }: { entry: ScoringFeedbackEntry }) {
  if (entry.change === 'became-scored') {
    return <span className="scoring-feedback__badge scoring-feedback__badge--status">Now scored</span>;
  }
  const delta = displayedDelta(entry);
  return entry.change === 'increased' && delta !== null && delta > 0
    ? <span className="scoring-feedback__badge">+{delta}</span>
    : null;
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
      <>
        <AreaIcon id={category.id} />
        <span className="scoring-feedback__entry-copy">
          <span className="scoring-feedback__type">Category</span>
          <strong>{category.label}</strong>
        </span>
      </>
    );
  }

  const foundation = foundations.find(item => item.id === entry.id);
  return (
    <>
      <FoundationIcon id={entry.id} />
      <span className="scoring-feedback__entry-copy">
        <span className="scoring-feedback__type">Foundation</span>
        <strong>{foundation?.name ?? entry.id}</strong>
      </span>
    </>
  );
}

function ScorePair({ before, after }: FeedbackMetricPair) {
  return (
    <span className="scoring-feedback__score-pair">
      {scoreLabel(before)} <span aria-hidden="true">→</span> {scoreLabel(after)}
    </span>
  );
}

function MetricDetail({
  label,
  pair
}: {
  label: string;
  pair: FeedbackMetricPair;
}) {
  if (pair.before === pair.after) return null;
  const displayedBefore = scoreLabel(pair.before);
  const displayedAfter = scoreLabel(pair.after);
  return (
    <div className="scoring-feedback__metric">
      <span>{label}</span>
      <span>{displayedBefore} <span aria-hidden="true">→</span> {displayedAfter}</span>
      {pair.before !== null && pair.after !== null && pair.after > pair.before
        && displayedBefore === displayedAfter && (
          <span className="scoring-feedback__precision-note">
            Improved below the displayed point.
          </span>
        )}
    </div>
  );
}

function ImpactEntry({
  entry,
  detailed = false,
  foundations
}: {
  entry: ScoringFeedbackEntry;
  detailed?: boolean;
  foundations: readonly Pick<FoundationPreview, 'id' | 'name'>[];
}) {
  const delta = displayedDelta(entry);
  const precisionOnly = entry.change === 'increased' && delta === 0;
  return (
    <li className="scoring-feedback__entry">
      <div className="scoring-feedback__entry-main">
        <ImpactName entry={entry} foundations={foundations} />
        <ScorePair before={entry.before} after={entry.after} />
        <ScoreBadge entry={entry} />
      </div>
      {detailed && precisionOnly && (
        <p className="scoring-feedback__precision-note">
          The underlying score improved without changing its displayed point.
        </p>
      )}
      {detailed && (
        <div className="scoring-feedback__metrics">
          <MetricDetail label="Consistency" pair={entry.consistency} />
          <MetricDetail label="On Track" pair={entry.onTrack} />
        </div>
      )}
    </li>
  );
}

function RhythmScoreDetail({ entry }: { entry: ScoringFeedbackEntry }) {
  const delta = displayedDelta(entry);
  const precisionOnly = entry.change === 'increased' && delta === 0;
  return (
    <section className="scoring-feedback__rhythm-detail" aria-labelledby="scoring-feedback-rhythm-title">
      <h3 id="scoring-feedback-rhythm-title">Rhythm Health</h3>
      <div className="scoring-feedback__rhythm-score">
        <span>{scoreLabel(entry.before)} <span aria-hidden="true">→</span> {scoreLabel(entry.after)}</span>
        <ScoreBadge entry={entry} />
      </div>
      {precisionOnly && (
        <p className="scoring-feedback__precision-note">
          The underlying score improved without changing its displayed point.
        </p>
      )}
      <div className="scoring-feedback__metrics">
        <MetricDetail label="Consistency" pair={entry.consistency} />
        <MetricDetail label="On Track" pair={entry.onTrack} />
      </div>
    </section>
  );
}

export function ScoringFeedbackPanel({
  impact,
  foundations,
  canUndo,
  onUndo,
  onClose
}: {
  impact: ScoringFeedbackImpact;
  foundations: readonly Pick<FoundationPreview, 'id' | 'name'>[];
  canUndo: boolean;
  onUndo?: () => void;
  onClose: () => void;
}) {
  const [showImpact, setShowImpact] = useState(false);
  const increased = impact.affected.filter(entry => entry.change === 'increased');
  const initialEntries = increased.slice(0, 2);
  const relatedIncreaseCount = increased.length;
  const announcement = [
    `${impact.rhythmTitle} tended.`,
    `Rhythm Health ${scoreLabel(impact.rhythm.before)} to ${scoreLabel(impact.rhythm.after)}.`,
    relatedIncreaseCount > 0
      ? `${relatedIncreaseCount} linked ${relatedIncreaseCount === 1 ? 'score' : 'scores'} increased.`
      : impact.hasScoreIncrease
        ? 'A score improved.'
        : 'Your progress is recorded.'
  ].join(' ');

  return (
    <>
      <aside className="scoring-feedback" aria-label="Scoring feedback">
        <p className="sr-only" role="status" aria-live="polite" aria-atomic="true">
          {announcement}
        </p>
        <div className="scoring-feedback__header">
          <span className="scoring-feedback__check" aria-hidden="true">✓</span>
          <h2>{impact.rhythmTitle} tended</h2>
          <button type="button" className="scoring-feedback__close" aria-label="Close scoring feedback" onClick={onClose}>
            Close
          </button>
        </div>
        <div className="scoring-feedback__rhythm-result">
          <span>Rhythm Health</span>
          {impact.rhythm.before === null && impact.rhythm.after === null
            ? <strong>Not scored</strong>
            : (
              <strong>
                {scoreLabel(impact.rhythm.before)}
                <span aria-hidden="true"> → </span>
                {scoreLabel(impact.rhythm.after)}
              </strong>
            )}
          <ScoreBadge entry={impact.rhythm} />
        </div>
        {initialEntries.length > 0 && (
          <div className="scoring-feedback__related">
            <section aria-label="Also strengthened">
              <h3>Also strengthened</h3>
              <ul>
                {initialEntries.map(entry => (
                  <ImpactEntry key={`${entry.type}:${entry.id}`} entry={entry} foundations={foundations} />
                ))}
              </ul>
            </section>
          </div>
        )}
        {!impact.hasScoreIncrease && (
          <p className="scoring-feedback__recorded">
            Tended · Your progress is recorded.
          </p>
        )}
        <div className="scoring-feedback__actions">
          <button type="button" className="scoring-feedback__details-button" onClick={() => setShowImpact(true)}>
            View impact
          </button>
          {canUndo && onUndo && (
            <button type="button" className="scoring-feedback__undo" onClick={onUndo}>
              Undo
            </button>
          )}
        </div>
      </aside>
      {showImpact && (
        <MoneyGoalDialog
          title="Your scoring impact"
          labelledBy="scoring-feedback-details-title"
          initialFocusId="scoring-feedback-details-title"
          closeLabel="Close scoring impact"
          dialogClassName="scoring-feedback-dialog"
          bodyClassName="scoring-feedback-dialog__body"
          scrollableBody
          portalToBody
          closeOnEscape
          trapFocus
          onClose={() => setShowImpact(false)}
        >
          <h2 id="scoring-feedback-details-title">{impact.rhythmTitle} scoring impact</h2>
          <RhythmScoreDetail entry={impact.rhythm} />
          {impact.affected.length > 0 ? (
            <section className="scoring-feedback__full-list" aria-labelledby="scoring-feedback-related-title">
              <h3 id="scoring-feedback-related-title">Linked score changes</h3>
              <ul>
                {impact.affected.map(entry => (
                  <ImpactEntry
                    key={`${entry.type}:${entry.id}`}
                    entry={entry}
                    detailed
                    foundations={foundations}
                  />
                ))}
              </ul>
            </section>
          ) : (
            <p className="scoring-feedback__empty-detail">
              No linked Foundation or Category score changed.
            </p>
          )}
        </MoneyGoalDialog>
      )}
    </>
  );
}
