import { useEffect, useRef, useState } from 'react';
import type { AnimationEvent } from 'react';
import type { FeedbackMetricPair, ScoringFeedbackImpact } from '../domain/scoring-feedback.ts';
import { formatScore } from '../domain/score-display.ts';
import { CategoryHealthBadge } from './Cards.tsx';

const ENTRANCE_DURATION_MS = 180;
const DISPLAY_DURATION_MS = 2000;
const EXIT_DURATION_MS = 160;

type BubblePhase = 'entering' | 'visible' | 'exiting';

function scoreLabel(value: number | null): string {
  return value === null ? 'Not scored' : formatScore(value);
}

function displayedDelta({ before, after }: FeedbackMetricPair): number | null {
  const formattedBefore = formatScore(before);
  const formattedAfter = formatScore(after);
  if (formattedBefore === '—' || formattedAfter === '—') return null;
  const displayedBefore = Number(formattedBefore);
  const displayedAfter = Number(formattedAfter);
  return Number.isFinite(displayedBefore) && Number.isFinite(displayedAfter)
    ? displayedAfter - displayedBefore
    : null;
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

export function ScoringFeedbackBubble({
  impact,
  onDismiss
}: {
  impact: ScoringFeedbackImpact;
  onDismiss: () => void;
}) {
  const [phase, setPhase] = useState<BubblePhase>('entering');
  const [reducedMotion, setReducedMotion] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const remainingDisplayMs = useRef(DISPLAY_DURATION_MS);
  const onDismissRef = useRef(onDismiss);
  const delta = displayedDelta(impact.rhythm);
  const accessibleChange = delta === null || delta === 0
    ? ''
    : ` Health change ${delta > 0 ? '+' : ''}${delta}.`;
  const announcement = `Scoring feedback for ${impact.rhythmTitle}. Rhythm Health ${scoreLabel(impact.rhythm.before)} to ${scoreLabel(impact.rhythm.after)}.${accessibleChange}`;

  useEffect(() => {
    onDismissRef.current = onDismiss;
  }, [onDismiss]);

  useEffect(() => {
    const mediaQuery = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    if (!mediaQuery) return;
    const updatePreference = () => setReducedMotion(mediaQuery.matches);
    updatePreference();
    mediaQuery.addEventListener?.('change', updatePreference);
    return () => mediaQuery.removeEventListener?.('change', updatePreference);
  }, []);

  useEffect(() => {
    if (phase !== 'entering') return;
    const timer = window.setTimeout(
      () => setPhase('visible'),
      reducedMotion ? 0 : ENTRANCE_DURATION_MS
    );
    return () => window.clearTimeout(timer);
  }, [phase, reducedMotion]);

  useEffect(() => {
    if (phase !== 'visible' || hovered || focused) return;
    const startedAt = Date.now();
    const timer = window.setTimeout(
      () => setPhase('exiting'),
      remainingDisplayMs.current
    );
    return () => {
      window.clearTimeout(timer);
      remainingDisplayMs.current = Math.max(
        0,
        remainingDisplayMs.current - (Date.now() - startedAt)
      );
    };
  }, [phase, hovered, focused]);

  useEffect(() => {
    if (phase !== 'exiting') return;
    const timer = window.setTimeout(
      () => onDismissRef.current(),
      reducedMotion ? 0 : EXIT_DURATION_MS
    );
    return () => window.clearTimeout(timer);
  }, [phase, reducedMotion]);

  function finishEntrance(event: AnimationEvent<HTMLButtonElement>) {
    if (event.currentTarget !== event.target
      || event.animationName !== 'scoring-feedback-bubble-enter') return;
    setPhase('visible');
  }

  return (
    <div className="scoring-feedback-bubble-anchor">
      <span className="visually-hidden" role="status" aria-live="polite" aria-atomic="true">
        {announcement}
      </span>
      <button
        type="button"
        className="scoring-feedback-bubble"
        data-phase={phase}
        data-reduced-motion={reducedMotion}
        aria-label={`Dismiss scoring feedback for ${impact.rhythmTitle}`}
        onClick={() => setPhase(current => current === 'exiting' ? current : 'exiting')}
        onAnimationEnd={finishEntrance}
        onPointerEnter={() => setHovered(true)}
        onPointerLeave={() => setHovered(false)}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
      >
        <span className="scoring-feedback-bubble__title-row">
          <span className="scoring-feedback-bubble__title">{impact.rhythmTitle}</span>
          <ScoreChangeBadge before={impact.rhythm.before} after={impact.rhythm.after} />
        </span>
        <span className="scoring-feedback-bubble__score-row">
          <CategoryHealthBadge
            score={impact.rhythm.before}
            accessibleLabel={`Rhythm Health before: ${scoreLabel(impact.rhythm.before)}`}
            appearance="rounded"
            className="scoring-feedback__scorebox"
          />
          <span className="scoring-feedback__arrow" aria-hidden="true">→</span>
          <CategoryHealthBadge
            score={impact.rhythm.after}
            accessibleLabel={`Rhythm Health after: ${scoreLabel(impact.rhythm.after)}`}
            appearance="rounded"
            className="scoring-feedback__scorebox"
          />
        </span>
      </button>
    </div>
  );
}
