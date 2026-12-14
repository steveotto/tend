import { useEffect, useRef } from 'react';
import type { MouseEvent } from 'react';
import type { SurveyPeriodRhythm } from '../domain/survey-review.ts';
import { foundationRhythmIds } from '../domain/foundation-rhythm-associations.ts';
import { foundationCatalogue } from '../domain/preview-data.ts';
import { FoundationIcon } from './FoundationIcon.tsx';
import { CategoryHealthBadge } from './Cards.tsx';

export function SurveyRhythmPeriodSheet({
  item,
  periodLabel,
  onClose,
  onOpenFullDetails
}: {
  item: SurveyPeriodRhythm | null;
  periodLabel: string;
  onClose: () => void;
  onOpenFullDetails: (event: MouseEvent<HTMLButtonElement>) => void;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const openerRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog || !item) return;
    openerRef.current = document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null;
    if (typeof dialog.showModal === 'function') dialog.showModal();
    else dialog.setAttribute('open', '');
    return () => {
      if (dialog.open && typeof dialog.close === 'function') dialog.close();
      if (openerRef.current?.isConnected) openerRef.current.focus();
      openerRef.current = null;
    };
  }, [item]);

  if (!item) return null;

  const feeds = foundationRhythmIds(item.rhythm)
    .map(id => foundationCatalogue.find(foundation => foundation.id === id))
    .filter((foundation): foundation is (typeof foundationCatalogue)[number] => Boolean(foundation));

  return (
    <dialog
      ref={dialogRef}
      className="survey-period-sheet"
      aria-labelledby="survey-period-sheet-title"
      onCancel={event => {
        event.preventDefault();
        onClose();
      }}
      onClick={event => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <header className="survey-period-sheet__heading">
        <div>
          <p>{periodLabel}</p>
          <h2 id="survey-period-sheet-title">{item.rhythm.title}</h2>
        </div>
        <button type="button" className="btn mini ghost" onClick={onClose}>Close</button>
      </header>
      <div className="survey-period-sheet__score">
        <span>Period score</span>
        <CategoryHealthBadge
          score={item.score}
          displayScore={item.score}
          appearance="rounded"
          className="survey-period-sheet__score-badge"
          accessibleLabel={item.score === null ? 'Period score unavailable' : `Period score ${Math.round(item.score)} out of 100`}
        />
      </div>
      <section className="survey-period-sheet__occurrence-summary" aria-label="Occurrence summary">
        {([
          ['scheduled', 'Calendar', 'Scheduled', item.scheduledOccurrenceCount],
          ['tended', 'Circle-check', 'Tended', item.tendedCount],
          ['missed', 'Circle-X', 'Missed', item.missedCount],
          ['open', 'Clock', 'Open', item.openCount]
        ] as const).map(([kind, iconLabel, metricLabel, value]) => (
          <div
            className={`survey-period-sheet__metric is-${kind}`}
            key={kind}
            role="group"
            aria-label={`${iconLabel}: ${value}`}
          >
            <svg viewBox="0 0 20 20" aria-hidden="true" focusable="false">
              {kind === 'scheduled' && (
                <>
                  <rect x="2.5" y="4" width="15" height="13.5" rx="2" />
                  <path d="M6 2v4M14 2v4M2.5 8h15" />
                </>
              )}
              {kind === 'tended' && (
                <>
                  <circle cx="10" cy="10" r="7.5" />
                  <path d="m6.5 10 2.2 2.2 4.8-5" />
                </>
              )}
              {kind === 'missed' && (
                <>
                  <circle cx="10" cy="10" r="7.5" />
                  <path d="m7 7 6 6M13 7l-6 6" />
                </>
              )}
              {kind === 'open' && (
                <>
                  <circle cx="10" cy="10" r="7.5" />
                  <path d="M10 5.5V10l3 2" />
                </>
              )}
            </svg>
            <span className="survey-period-sheet__metric-value">
              <strong>{value}</strong>
              <span>{metricLabel}</span>
            </span>
          </div>
        ))}
      </section>
      <section className="survey-period-sheet__comparison" aria-labelledby="survey-period-comparison-heading">
        <h3 id="survey-period-comparison-heading">Compared with the prior period</h3>
        {item.previousScore === null || item.score === null
          ? <p className="survey-period-sheet__unavailable">Comparison unavailable</p>
          : (
            <p>
              <span>{Math.round(item.previousScore)}</span>
              <span aria-hidden="true"> → </span>
              <span>{Math.round(item.score)}</span>
              {item.delta !== null && (
                <span
                  className={`weekly-review__category-delta${item.delta > 0 ? ' is-up' : item.delta < 0 ? ' is-down' : ''}`}
                  aria-label={item.delta === 0
                    ? 'No change compared with the previous period'
                    : `${item.delta > 0 ? 'Up' : 'Down'} ${Math.abs(Math.round(item.delta))} compared with the previous period`}
                >
                  {item.delta > 0 ? '↑ ' : item.delta < 0 ? '↓ ' : ''}{item.delta > 0 ? '+' : item.delta < 0 ? '−' : ''}{item.delta === 0 ? '0' : Math.abs(Math.round(item.delta))}
                </span>
              )}
            </p>
          )}
      </section>
      <section className="survey-period-sheet__trend" aria-labelledby="survey-period-trend-heading">
        <h3 id="survey-period-trend-heading">Recent trend</h3>
        {item.previousScore === null && item.score === null
          ? <p className="survey-period-sheet__unavailable">Unavailable</p>
          : (
            <ol aria-label="Prior period and selected period trend">
              {item.previousScore !== null && <li><span>Prior</span><strong>{Math.round(item.previousScore)}</strong></li>}
              {item.score !== null && <li className="is-selected"><span>{periodLabel}</span><strong>{Math.round(item.score)}</strong></li>}
            </ol>
          )}
      </section>
      {item.unavailableReason && (
        <p className="survey-period-sheet__unavailable">{item.unavailableReason}</p>
      )}
      <section className="survey-period-sheet__feeds" aria-labelledby="survey-period-feeds-heading">
        <h3 id="survey-period-feeds-heading">What this Rhythm feeds</h3>
        {feeds.length > 0
          ? (
            <ul>
              {feeds.map(foundation => (
                <li key={foundation.id}>
                  <FoundationIcon id={foundation.iconId ?? foundation.id} />
                  <span>{foundation.name}</span>
                </li>
              ))}
            </ul>
          )
          : <p>No Foundation connections.</p>}
      </section>
      <footer>
        <button type="button" className="btn primary" onClick={onOpenFullDetails}>
          Rhythm Details
        </button>
      </footer>
    </dialog>
  );
}
