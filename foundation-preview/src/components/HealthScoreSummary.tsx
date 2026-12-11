import { useId, useRef } from 'react';
import type { KeyboardEvent, ReactNode } from 'react';
import {
  HealthScoreDisclosureButton,
  HealthScoreDisclosurePanel,
  HealthScoreInfoButton,
  HealthScoreMeasures,
  HealthScoreMeter
} from './HealthScoreBreakdown.tsx';
import { formatScore } from '../domain/score-display.ts';
import { HealthScoreDetailsDialog } from './HealthScoreDetailsDialog.tsx';
import { HealthScoreDetailsContent } from './HealthScoreDetailsContent.tsx';
import { useScoreTone } from './ScoreColorSettings.tsx';
import type { ScorePresentation } from './HealthScoreBreakdown.tsx';

type HealthScoreSummaryProps = {
  title: string;
  score: number | null;
  consistency: number | null;
  onTrack: number | null;
  coverage: string;
  expanded: boolean;
  onExpandedChange: (expanded: boolean) => void;
  summaryDisclosure?: {
    label: string;
    expanded: boolean;
    onExpandedChange: (expanded: boolean) => void;
  };
  children: ReactNode;
  summaryContent?: ReactNode;
  detailsContent?: ReactNode;
  detailsDialogTitle?: string;
  className?: string;
  ariaLabel?: string;
  infoLabel?: string;
  detailsLabel?: string;
  scoreLabel?: string;
  progressLabel?: string;
  showMeasures?: boolean;
  showMeasureCaptions?: boolean;
  showHealthMeter?: boolean;
  consistencyDescription?: string;
  onTrackDescription?: string;
  headerStyle?: 'summary' | 'category';
  scorePresentation?: ScorePresentation;
};

export function HealthScoreSummary({
  title,
  score,
  consistency,
  onTrack,
  coverage,
  expanded,
  onExpandedChange,
  summaryDisclosure,
  children,
  summaryContent,
  detailsContent,
  detailsDialogTitle = `${title} details`,
  className = '',
  ariaLabel,
  infoLabel = title,
  detailsLabel = `${title} scoring explanation`,
  scoreLabel,
  progressLabel,
  showMeasures = true,
  showMeasureCaptions = false,
  showHealthMeter = false,
  consistencyDescription,
  onTrackDescription,
  headerStyle = 'summary',
  scorePresentation = 'filled'
}: HealthScoreSummaryProps) {
  const id = useId();
  const headingId = `${id}-heading`;
  const detailsId = `${id}-details`;
  const summaryContentId = `${id}-summary-content`;
  const toggleRef = useRef<HTMLButtonElement>(null);

  function handleKeyDown(event: KeyboardEvent<HTMLElement>) {
    if (event.key !== 'Escape' || !expanded) return;
    event.stopPropagation();
  }

  function closeDetails() {
    onExpandedChange(false);
    requestAnimationFrame(() => toggleRef.current?.focus());
  }

  return (
    <section
      className={`${headerStyle === 'category'
        ? 'health-score-breakdown rhythm-history-view__score-card category-health-summary'
        : 'card category-health-card category-health-summary health-score-summary'}${scorePresentation === 'plain' ? ' score-presentation--plain' : ''} ${className}`.trim()}
      aria-label={ariaLabel}
      aria-labelledby={ariaLabel ? undefined : headingId}
      onKeyDown={handleKeyDown}
    >
      {headerStyle === 'category' ? (
        <header className="health-score-breakdown__header">
          <div className="health-score-breakdown__title">
            <h3 id={headingId}>
              {title}
              {summaryDisclosure && (
                <span className="health-score-breakdown__title-end">
                  <HealthScoreDisclosureButton
                    label={summaryDisclosure.label}
                    expanded={summaryDisclosure.expanded}
                    controls={summaryContentId}
                    onClick={() => summaryDisclosure.onExpandedChange(!summaryDisclosure.expanded)}
                  />
                </span>
              )}
            </h3>
          </div>
          <HealthSummaryValue
            label={scoreLabel ?? `${title} score`}
            score={score}
            className="person-profile-overall-score"
            decorative={expanded}
            presentation={scorePresentation}
          />
          <HealthScoreInfoButton
            ref={toggleRef}
            label={`Show ${infoLabel} scoring explanation`}
            expanded={expanded}
            controls={detailsId}
            onClick={() => onExpandedChange(!expanded)}
          />
        </header>
      ) : (
        <div className="category-health-heading">
          <div className="category-health-copy">
            <div className="category-health-summary__title-row">
              <h3 id={headingId}>{title}</h3>
              <HealthScoreInfoButton
                ref={toggleRef}
                label={`Show ${infoLabel} scoring explanation`}
                expanded={expanded}
                controls={detailsId}
                onClick={() => onExpandedChange(!expanded)}
              />
            </div>
          </div>
          <HealthSummaryValue
            label={scoreLabel ?? `${title} score`}
            score={score}
            className="category-health-score"
            decorative={expanded}
            presentation={scorePresentation}
          />
        </div>
      )}

      {showMeasures ? (
        <HealthScoreMeasures
          healthScore={score}
          healthLabel={title}
          consistency={{ score: consistency, state: consistency === null ? 'unavailable' : 'scored' }}
          onTrack={{ score: onTrack, state: onTrack === null ? 'unavailable' : 'scored' }}
          showHealthMeter={showHealthMeter}
          showCaptions={showMeasureCaptions}
        />
      ) : showHealthMeter ? (
        <HealthScoreMeter score={score} label={progressLabel ?? `${title} progress`} />
      ) : null}
      {summaryDisclosure ? (
        <HealthScoreDisclosurePanel
          id={summaryContentId}
          className="person-health-component-disclosure"
          expanded={summaryDisclosure.expanded}
        >
          {summaryContent}
        </HealthScoreDisclosurePanel>
      ) : summaryContent}
      {expanded && (
        <HealthScoreDetailsDialog title={detailsDialogTitle} onClose={closeDetails}>
          <div id={detailsId} className="category-health-summary__details" role="region" aria-label={detailsLabel}>
            {detailsContent ?? (
              <HealthScoreDetailsContent
                title={title}
                ariaLabel={detailsLabel}
                score={score}
                consistency={{ score: consistency }}
                onTrack={{ score: onTrack }}
                {...(consistencyDescription === undefined ? {} : { consistencyDescription })}
                {...(onTrackDescription === undefined ? {} : { onTrackDescription })}
              >
                <p>{coverage}</p>
                {children}
              </HealthScoreDetailsContent>
            )}
          </div>
        </HealthScoreDetailsDialog>
      )}
    </section>
  );
}

function HealthSummaryValue({
  label,
  score,
  className,
  decorative = false,
  presentation = 'filled'
}: {
  label: string;
  score: number | null;
  className: string;
  decorative?: boolean;
  presentation?: ScorePresentation;
}) {
  const scoreTone = useScoreTone();
  const usableScore = score !== null && Number.isFinite(score)
    ? Math.max(0, Math.min(100, score))
    : null;
  const tone = usableScore === null ? 'neutral' : scoreTone(usableScore);
  const scoreClassName = presentation === 'plain'
    ? `${className} ${tone} score-presentation--plain`
    : `${className}${usableScore === null ? ' neutral' : ' score-number-badge'}`;

  if (decorative) {
    return (
      <span className={scoreClassName} data-score-tone={tone} aria-hidden="true">
        {formatScore(usableScore)}
      </span>
    );
  }

  return (
    <span
      className={scoreClassName}
      data-score-tone={tone}
      role="meter"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      {...(usableScore === null
        ? { 'aria-valuetext': 'Score unavailable' }
        : { 'aria-valuenow': usableScore, 'aria-valuetext': `${formatScore(usableScore)} out of 100` })}
    >
      {formatScore(usableScore)}
    </span>
  );
}
