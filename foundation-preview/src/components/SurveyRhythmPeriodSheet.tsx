import { useEffect, useRef } from 'react';
import type { MouseEvent } from 'react';
import type { SurveyPeriodRhythm } from '../domain/survey-review.ts';
import { foundationRhythmIds } from '../domain/foundation-rhythm-associations.ts';
import { foundationCatalogue } from '../domain/preview-data.ts';
import { FoundationIcon } from './FoundationIcon.tsx';

function signedDelta(value: number): string {
  const rounded = Math.round(value);
  return `${rounded > 0 ? '+' : rounded < 0 ? '−' : ''}${Math.abs(rounded)} points`;
}

export function SurveyRhythmPeriodSheet({
  item,
  periodLabel,
  onClose,
  onOpenFullDetails,
  onEditRhythm
}: {
  item: SurveyPeriodRhythm | null;
  periodLabel: string;
  onClose: () => void;
  onOpenFullDetails: (event: MouseEvent<HTMLButtonElement>) => void;
  onEditRhythm: (event: MouseEvent<HTMLButtonElement>) => void;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog || !item) return;
    if (typeof dialog.showModal === 'function') dialog.showModal();
    else dialog.setAttribute('open', '');
    return () => {
      if (dialog.open && typeof dialog.close === 'function') dialog.close();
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
        <strong>{item.score === null ? 'Unscored' : `${Math.round(item.score)}%`}</strong>
      </div>
      {item.eligibleCount > 0 && (
        <p className="survey-period-sheet__summary">
          Tended {item.tendedCount} of {item.eligibleCount} eligible {item.eligibleCount === 1 ? 'occurrence' : 'occurrences'}
        </p>
      )}
      {item.delta !== null && (
        <p className="survey-period-sheet__summary">
          Compared with the prior period: {signedDelta(item.delta)}
        </p>
      )}
      {item.previousScore !== null && item.score !== null && (
        <p className="survey-period-sheet__summary">
          Recent trend: {Math.round(item.previousScore)}% → {Math.round(item.score)}%
        </p>
      )}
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
        <button type="button" className="btn secondary" onClick={onClose}>Done</button>
        <button type="button" className="btn secondary" onClick={onEditRhythm}>Edit Rhythm</button>
        <button type="button" className="btn primary" onClick={onOpenFullDetails}>
          Open full Rhythm details
        </button>
      </footer>
    </dialog>
  );
}
