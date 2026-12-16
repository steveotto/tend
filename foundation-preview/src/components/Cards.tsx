import type { ScoreTone } from '../domain/score-tone.ts';
import type {
  FoundationCapabilities,
  FoundationLifecycle
} from '../../../src/domain/capabilities.ts';
import { useRef, useState } from 'react';
import type { CSSProperties, MouseEvent, ReactNode } from 'react';
import {
  formatMoney,
  goalProgressPercentage,
  goalTimeline,
  latestCheckIn,
  remainingAmount,
  type GoalCheckIn,
  type MoneyGoal
} from '../domain/money-goals.ts';
import {
  foundationTerminologyForCategory,
  rhythmLastTendedLabel,
  type FoundationPreview,
  type PersonId,
  type PersonPreview,
  type RhythmPreview
} from '../domain/preview-data.ts';
import { localDateInTimeZone } from '../domain/rhythm-occurrences.ts';
import { isRhythmPriorityActiveOnDate } from '../domain/rhythm-priority.ts';
import { activeRhythmSnooze } from '../domain/rhythm-snooze.ts';
import type { RhythmSnoozePeriod } from '../domain/rhythm-snooze.ts';
import { RhythmAssociationRows } from './RhythmAssociationRows.tsx';
import { RhythmArchivedBadge } from './RhythmArchivedBadge.tsx';
import { RhythmPersonalBadge } from './RhythmPersonalBadge.tsx';
import { RhythmMetadata } from './RhythmMetadata.tsx';
import { RhythmMetadataIcon } from './RhythmMetadataIcon.tsx';
import { RhythmCompletionActions } from './RhythmCompletionActions.tsx';
import { RecordCardFrame } from './RecordCardFrame.tsx';
import { TimelineChart } from './TimelineChart.tsx';
import { useScoreTone } from './ScoreColorSettings.tsx';
import type { ScorePresentation } from './HealthScoreBreakdown.tsx';
import { RhythmPriorityIndicator } from './RhythmPriorityStar.tsx';
import { RhythmSnoozeIndicator } from './RhythmSnoozeIndicator.tsx';
import { RhythmDetailsDialog } from './RhythmDetailsDialog.tsx';
import { formatScore } from '../domain/score-display.ts';
import type { Destination } from './AppNavigation.tsx';
import type { RhythmSchedule } from '../domain/rhythm-schedule.ts';
import type { RhythmScoreResult } from '../domain/rhythm-scoring.ts';

type FoundationCardProps = {
  foundation: FoundationPreview;
  variant?: 'catalogue' | 'compact';
  icon?: ReactNode;
  lifecycle?: FoundationLifecycle;
  onComplete?: () => void;
  onReopen?: () => void;
  onSelect?: (event: MouseEvent<HTMLButtonElement>) => void;
  headingId?: string;
  selectButtonId?: string;
  score?: number | null;
  scoreLabel?: string;
  scoreEvidence?: string;
  scorePresentation?: ScorePresentation;
  illustrativeScore?: number | null;
  rhythmCoverage?: { scored: number; total: number };
  reserveDescriptionSpace?: boolean;
  children?: ReactNode;
};

function CompactCardBody({
  title,
  description,
  icon,
  headingId,
  interactive,
  reserveDescriptionSpace,
  showDescription = true,
  children
}: {
  title: string;
  description: string;
  icon?: ReactNode;
  headingId?: string;
  interactive: boolean;
  reserveDescriptionSpace: boolean;
  showDescription?: boolean;
  children?: ReactNode;
}) {
  return (
    <>
      {icon && <span className="foundation-card__icon" aria-hidden="true">{icon}</span>}
      <span className="foundation-card__content">
        {interactive
          ? <span className="foundation-card__title" id={headingId} role="heading" aria-level={3}>{title}</span>
          : <h3 className="foundation-card__title" id={headingId} tabIndex={-1}>{title}</h3>}
        {showDescription && (
          <span className={`foundation-card__description${interactive || reserveDescriptionSpace
            ? ' foundation-card__description--reserved'
            : ''}`}>
            {description}
          </span>
        )}
        {children}
      </span>
    </>
  );
}

export function DetailNavigationCard({
  title,
  description,
  icon,
  onSelect
}: {
  title: string;
  description: string;
  icon?: ReactNode;
  onSelect: (event: MouseEvent<HTMLButtonElement>) => void;
}) {
  return (
    <button
      className="foundation-card foundation-card--compact foundation-card--interactive"
      type="button"
      aria-label={`${title}: ${description}`}
      onClick={onSelect}
    >
      <CompactCardBody
        title={title}
        description={description}
        icon={icon}
        interactive
        reserveDescriptionSpace
      />
      <span className="foundation-card__chevron" aria-hidden="true">›</span>
    </button>
  );
}

export function FoundationCard({
  foundation,
  variant = 'catalogue',
  icon,
  lifecycle = foundation.lifecycle,
  onComplete,
  onReopen,
  onSelect,
  headingId,
  selectButtonId,
  score,
  scoreLabel,
  scoreEvidence,
  scorePresentation = 'filled',
  illustrativeScore,
  rhythmCoverage,
  reserveDescriptionSpace = false,
  children
}: FoundationCardProps) {
  const scoreTone = useScoreTone();
  const completable = foundation.capabilities.completion !== 'ongoing';
  const isCompleted = lifecycle === 'completed';
  const resolvedHeadingId = headingId ?? `foundation-${foundation.id}`;
  const foundationTerm = foundationTerminologyForCategory(foundation.categoryId);
  const displayScore = score === undefined ? illustrativeScore : score;
  const displayScoreTone = scoreTone(displayScore ?? null);
  const displayScoreLabel = scoreLabel ?? `${foundation.name} illustrative score`;
  const coverageText = scoreEvidence ?? (rhythmCoverage
    ? rhythmCoverage.total === 0
      ? 'No linked sample Rhythms'
      : `${rhythmCoverage.scored} of ${rhythmCoverage.total} linked Rhythms have sample values`
    : undefined);

  if (variant === 'compact') {
    const content = (
      <>
        <CompactCardBody
          title={foundation.name}
          description={foundation.description}
          icon={icon}
          {...(onSelect
            ? headingId ? { headingId } : {}
            : { headingId: resolvedHeadingId })}
          interactive={Boolean(onSelect)}
          reserveDescriptionSpace={reserveDescriptionSpace}
          showDescription={!onSelect}
        >
          {displayScore !== undefined && (
            <>
              {coverageText && <span className="foundation-card__coverage">{coverageText}</span>}
              <FoundationProgress
                label={displayScoreLabel}
                score={displayScore}
                tone={displayScoreTone}
                decorative={Boolean(onSelect)}
              />
            </>
          )}
        </CompactCardBody>
        <span className={`foundation-card__score ${displayScoreTone} score-presentation--${scorePresentation}${displayScore !== undefined && displayScore !== null && Number.isFinite(displayScore) && scorePresentation === 'filled' ? ' score-number-badge' : ''}`} aria-hidden="true">
          {displayScore === undefined ? '—' : formatScore(displayScore)}
        </span>
        {onSelect && <span className="foundation-card__chevron" aria-hidden="true">›</span>}
        {children}
      </>
    );

    if (onSelect) {
      const scoreName = displayScore === undefined || displayScore === null
        ? `${scoreLabel ?? 'score'} unavailable`
        : scoreLabel
          ? `${scoreLabel} ${formatScore(displayScore)} out of 100`
          : `illustrative score ${formatScore(displayScore)} out of 100`;
      const coverageName = coverageText ? `, ${coverageText}` : '';
      return (
        <button
          id={selectButtonId}
          data-foundation-select={selectButtonId ? foundation.id : undefined}
          className="foundation-card foundation-card--compact foundation-card--interactive"
          type="button"
          onClick={onSelect}
          aria-label={`Open ${foundation.name} ${foundationTerm.singular.toLowerCase()} details, ${scoreName}${coverageName}`}
        >
          {content}
        </button>
      );
    }

    return (
      <article
        className="foundation-card foundation-card--compact"
        aria-labelledby={resolvedHeadingId}
      >
        {content}
      </article>
    );
  }

  return (
    <article className="foundation-card" aria-labelledby={headingId ?? `foundation-${foundation.id}`}>
      <div className="card-heading">
        <div>
          <p className="eyebrow">{foundation.category} {foundationTerm.singular.toLowerCase()}</p>
          <h3 id={headingId ?? `foundation-${foundation.id}`} tabIndex={onSelect || headingId ? -1 : undefined}>{foundation.name}</h3>
        </div>
        <span className={`lifecycle-badge${isCompleted ? ' is-complete' : ''}`} aria-live="polite">
          {isCompleted ? 'Completed' : completable ? 'In progress' : 'Ongoing'}
        </span>
      </div>
      <p className="card-copy">{foundation.description}</p>
      <CapabilityList
        capabilities={foundation.capabilities}
        label={`${foundationTerm.singular} capabilities`}
      />
      {children}
      {onSelect && (
        <button
          id={selectButtonId}
          data-foundation-select={selectButtonId ? foundation.id : undefined}
          className="button button-secondary"
          type="button"
          onClick={onSelect}
          aria-label={`Details for ${foundation.name}`}
        >
          Details
        </button>
      )}
      {completable && (
        <button
          className="button button-secondary"
          type="button"
          onClick={isCompleted ? onReopen : onComplete}
          disabled={isCompleted ? !onReopen : !onComplete}
        >
          {isCompleted ? 'Reopen milestone' : 'Mark milestone complete'}
        </button>
      )}
    </article>
  );
}

export function FoundationProgress({
  label,
  score,
  tone,
  decorative = false
}: {
  label: string;
  score: number | null;
  tone?: ScoreTone;
  decorative?: boolean;
}) {
  const scoreTone = useScoreTone();
  const clampedScore = score !== null && Number.isFinite(score)
    ? Math.max(0, Math.min(100, score))
    : null;
  return (
    <span
      className="foundation-progress"
      role={decorative ? undefined : 'meter'}
      aria-hidden={decorative || undefined}
      aria-label={decorative ? undefined : label}
      aria-valuemin={decorative ? undefined : 0}
      aria-valuemax={decorative ? undefined : 100}
      {...(!decorative && clampedScore !== null
        ? { 'aria-valuenow': clampedScore, 'aria-valuetext': `${formatScore(clampedScore)} out of 100` }
        : {})}
      {...(!decorative && clampedScore === null ? { 'aria-valuetext': 'Score unavailable' } : {})}
    >
      <span
        className={`foundation-progress__fill ${tone ?? scoreTone(score)}`}
        style={{ width: `${clampedScore ?? 0}%` }}
        aria-hidden="true"
      />
    </span>
  );
}

/** Render the supplied Overall health result without substituting a placeholder for zero. */
export function OverallHealthValue({
  score,
  presentation = 'filled'
}: {
  score: number | null;
  presentation?: ScorePresentation;
}) {
  const scoreTone = useScoreTone();
  const formattedScore = formatScore(score);
  const hasScore = score !== null && Number.isFinite(score) && formattedScore !== '—';
  return <span className={`ov-score ${score === null ? 'neutral' : `is-scored ${scoreTone(score)}`}${hasScore ? ` score-presentation--${presentation}${presentation === 'filled' ? ' score-number-badge' : ''}` : ''}`} aria-hidden="true">{formattedScore}</span>;
}

export function CategoryHealthBadge({
  score,
  accessibleLabel,
  className,
  displayScore = score,
  variant = 'default',
  appearance = 'standard'
}: {
  score: number | null;
  accessibleLabel?: string;
  className?: string;
  displayScore?: number | null;
  variant?: 'default' | 'neutral-labeled';
  appearance?: 'standard' | 'rounded';
}) {
  const scoreTone = useScoreTone();
  const formattedScore = formatScore(displayScore);
  const unavailable = formattedScore === '—';
  const valueClassName = `ma-score__value${unavailable ? '' : ' score-number-badge'}`;
  return (
    <span
      className={`ma-score${appearance === 'rounded' ? ' category-health-badge' : ''} ${scoreTone(score)}${unavailable ? ' ma-score--unavailable' : ''}${className ? ` ${className}` : ''}`}
      {...(accessibleLabel
        ? { role: 'img', 'aria-label': accessibleLabel }
        : { 'aria-hidden': true })}
    >
      {variant === 'neutral-labeled'
        ? (
          <>
            <span className="ma-score__label">Health</span>
            <span className={valueClassName}>{formattedScore}</span>
          </>
        )
        : <span className={valueClassName}>{formattedScore}</span>}
    </span>
  );
}

type GoalCardProps = {
  goal: MoneyGoal;
  presentation?: 'summary' | 'details';
  onEdit?: () => void;
  onCheckIn?: () => void;
  onCorrectCheckIn?: (checkIn: GoalCheckIn) => void;
  onDetails?: () => void;
};

export function GoalCard({
  goal,
  presentation = 'details',
  onEdit,
  onCheckIn,
  onCorrectCheckIn,
  onDetails
}: GoalCardProps) {
  const latest = latestCheckIn(goal);
  const remaining = latest ? remainingAmount(goal, latest.balanceMinor) : null;
  const progress = latest ? goalProgressPercentage(goal, latest.balanceMinor) : null;
  return (
    <article
      className={`goal-card${presentation === 'summary' ? ' goal-card--summary' : ''}`}
      aria-labelledby={`goal-${goal.id}`}
    >
      <div className="card-heading">
        <div>
          <p className="eyebrow">{goal.direction === 'increase' ? 'Savings goal' : 'Debt goal'} · {goal.currency}</p>
          <h3 id={`goal-${goal.id}`}>{goal.title}</h3>
        </div>
        {presentation === 'summary'
          ? <span className="goal-card__type">{goal.direction === 'increase' ? 'Savings increase' : 'Debt reduction'}</span>
          : <span className="goal-kind">Money</span>}
      </div>
      {presentation === 'summary' ? (
        <>
          <GoalBalanceValues goal={goal} latest={latest} remaining={remaining} compact />
          <GoalProgress goal={goal} progress={progress} />
          {(onDetails || onCheckIn) && (
            <footer className="goal-footer">
              {onCheckIn && <button type="button" className="btn mini" onClick={onCheckIn}>Check in</button>}
              {onDetails && (
                <button
                  type="button"
                  className="btn mini ghost"
                  aria-label={`View details for ${goal.title}`}
                  onClick={onDetails}
                >
                  Details
                </button>
              )}
            </footer>
          )}
        </>
      ) : (
        <>
          <GoalBalanceValues goal={goal} latest={latest} remaining={remaining} />
          <GoalProgress goal={goal} progress={progress} />
          <TimelineChart
            timeline={goalTimeline(goal)}
            valueLabel="balance"
            formatValue={value => formatMoney(value, goal.currency)}
          />
          <section className="goal-check-ins" aria-label={`Balance check-ins for ${goal.title}`}>
            <h4>Recorded check-ins</h4>
            {goal.checkIns.length
              ? (
                <ul>
                  {[...goal.checkIns].sort((a, b) => b.effectiveDate.localeCompare(a.effectiveDate)).map(checkIn => (
                    <li key={checkIn.id}>
                      <span>
                        <strong>{formatDate(checkIn.effectiveDate)} · {formatMoney(checkIn.balanceMinor, goal.currency)}</strong>
                        {checkIn.note && <small>{checkIn.note}</small>}
                      </span>
                      {onCorrectCheckIn && (
                        <button type="button" className="goal-text-button" onClick={() => onCorrectCheckIn(checkIn)}>
                          Correct
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              )
              : <p className="goal-empty-state">No sample check-ins yet. Record an observed balance to begin.</p>}
          </section>
          {goal.correctionHistory.length > 0 && (
            <section className="goal-correction-history" aria-label={`Correction history for ${goal.title}`}>
              <h4>Correction history</h4>
              <ul>
                {goal.correctionHistory.map((correction, index) => (
                  <li key={`${correction.effectiveDate}-${index}`}>
                    {formatDate(correction.effectiveDate)}: previous value {formatMoney(correction.previousBalanceMinor, goal.currency)}
                    {correction.previousNote && <small>{correction.previousNote}</small>}
                  </li>
                ))}
              </ul>
            </section>
          )}
          {(onEdit || onCheckIn) && (
            <footer className="goal-footer">
              {onEdit && <button type="button" className="btn mini ghost" onClick={onEdit}>Edit goal</button>}
              {onCheckIn && <button type="button" className="btn mini" onClick={onCheckIn}>Record check-in</button>}
            </footer>
          )}
        </>
      )}
    </article>
  );
}

function GoalBalanceValues({
  goal,
  latest,
  remaining,
  compact = false
}: {
  goal: MoneyGoal;
  latest: ReturnType<typeof latestCheckIn>;
  remaining: number | null;
  compact?: boolean;
}) {
  return (
    <dl className={`goal-values${compact ? ' goal-values--summary' : ''}`}>
      <div>
        <dt>{compact ? 'Current balance' : 'Latest recorded balance'}</dt>
        <dd>{latest ? formatMoney(latest.balanceMinor, goal.currency) : compact ? 'Unavailable' : 'No check-ins yet'}</dd>
        {latest && <dd className="goal-date-detail">Recorded {formatDate(latest.effectiveDate)}</dd>}
      </div>
      <div>
        <dt>{compact ? 'Target balance' : `Target balance · ${formatDate(goal.targetDate)}`}</dt>
        <dd>{formatMoney(goal.targetBalanceMinor, goal.currency)}</dd>
        <dd className="goal-date-detail">
          {remaining === null
            ? compact
              ? 'Remaining amount unavailable until a check-in.'
              : 'Record a balance to calculate the amount remaining.'
            : remaining < 0
              ? `${formatMoney(Math.abs(remaining), goal.currency)} beyond target`
              : `${formatMoney(remaining, goal.currency)} remaining`}
        </dd>
      </div>
    </dl>
  );
}

function GoalProgress({ goal, progress }: { goal: MoneyGoal; progress: number | null }) {
  return (
    <div className="goal-progress">
      <div className="goal-progress__label">
        <span>Progress</span>
        <span>{progress === null ? 'Unavailable until a check-in' : `${progress}%`}</span>
      </div>
      <div
        className="goal-progress__track"
        {...(progress === null
          ? { 'aria-hidden': true }
          : {
              role: 'progressbar',
              'aria-label': `Progress toward ${goal.title}`,
              'aria-valuemin': 0,
              'aria-valuemax': 100,
              'aria-valuenow': progress
            })}
      >
        {progress !== null && <span style={{ width: `${progress}%` }} />}
      </div>
    </div>
  );
}

export function IllustrativeScore({
  label,
  score,
  compact = false
}: {
  label: string;
  score: number | null;
  compact?: boolean;
}) {
  return (
    <div className={`illustrative-score${compact ? ' illustrative-score--compact' : ''}`}>
      <span>{score === null ? `${label} unavailable` : `${label} · ${formatScore(score)} (not calculated)`}</span>
      <ScoreMeter label={`${label}, ${score === null ? 'unavailable' : `${formatScore(score)} out of 100, illustrative only`}`} score={score} compact={compact} />
    </div>
  );
}

type RhythmCardBaseProps = {
  rhythm: RhythmPreview;
  priorityDate?: string;
  statusInstant?: Date;
  headingId?: string;
  people?: readonly PersonPreview[];
  onPersonSelect?: (personId: PersonId) => void;
  onOpenCategory?: (categoryId: Destination, openerId: string) => void;
};

type RhythmCardProps = RhythmCardBaseProps & (
  | { variant?: 'catalogue'; icon?: ReactNode | undefined; onDetails?: (event: MouseEvent<HTMLButtonElement>) => void }
  | {
      variant: 'simple';
      completed?: boolean;
      archived?: boolean;
      completionActionLabel?: string;
      completedActionLabel?: string;
      onDetails: (event: MouseEvent<HTMLButtonElement>) => void;
      onTend?: (event: MouseEvent<HTMLButtonElement>) => void;
      onUndo?: () => void;
    }
  | {
      variant: 'details-summary';
      archived?: boolean;
      completed?: boolean;
      statusLabel?: string;
      cadence?: string;
      schedule?: RhythmSchedule;
      timeLabel?: string;
      lastTended: string;
      activityContext?: {
        label: 'Workout' | 'Run' | 'Weigh-in';
        badge?: 'Recommended';
        detail?: string;
      };
      foundations?: readonly FoundationPreview[];
      onOpenFoundation?: (foundationId: string, openerId: string) => void;
      onEdit?: (event: MouseEvent<HTMLButtonElement>) => void;
      completionActionLabel?: string;
      completedActionLabel?: string;
      onTend?: (event: MouseEvent<HTMLButtonElement>) => void;
      onUndo?: () => void;
    }
  | { variant: 'suggestion'; icon?: ReactNode | undefined; onDetails: (event: MouseEvent<HTMLButtonElement>) => void }
  | {
      variant: 'planning';
      onDetails: (event: MouseEvent<HTMLButtonElement>) => void;
      rhythmScores?: ReadonlyMap<string, RhythmScoreResult>;
      planningHeaderAction?: ReactNode;
      planningExpandedHeaderAction?: ReactNode;
      planningHeaderMeta?: ReactNode;
      planningStatus?: ReactNode;
      planningSummary?: ReactNode;
      planningActions?: ReactNode;
      planningFooter?: ReactNode;
    }
);

export function ScoreMeter({
  label,
  score,
  compact = false,
  markerPlacement = 'above'
}: {
  label: string;
  score: number | null;
  compact?: boolean;
  markerPlacement?: 'above' | 'below';
}) {
  const scoreTone = useScoreTone();
  const clampedScore = score !== null && Number.isFinite(score)
    ? Math.max(0, Math.min(100, score))
    : null;
  return (
    <div
      className={`category-health-meter preview-score-meter ${scoreTone(clampedScore)}${compact ? ' preview-score-meter--compact' : ''}${markerPlacement === 'below' ? ' preview-score-meter--marker-below' : ''}`}
      style={{ '--score': `${clampedScore ?? 0}%` } as CSSProperties}
      role="meter"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      {...(clampedScore === null
        ? { 'aria-valuetext': 'Score unavailable' }
        : { 'aria-valuenow': clampedScore, 'aria-valuetext': `${formatScore(clampedScore)} out of 100` })}
    >
      <span className={`category-health-spectrum${clampedScore === null ? ' is-empty' : ''}`} aria-hidden="true" />
      {clampedScore !== null && (
        <span
          className="preview-score-marker"
          style={{ '--score': `${clampedScore}%` } as CSSProperties}
          aria-hidden="true"
        />
      )}
    </div>
  );
}

export function RhythmCard(props: RhythmCardProps) {
  const { rhythm, headingId, people, onPersonSelect, onOpenCategory } = props;
  const externallyAutomated = rhythm.automation === 'external';
  const priorityTimeZone = rhythm.scoring?.timeZone
    ?? rhythm.createdTimeZone
    ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
  const priorityDate = props.priorityDate ?? localDateInTimeZone(new Date(), priorityTimeZone);
  const prioritized = isRhythmPriorityActiveOnDate(rhythm.priority, priorityDate);
  const snoozePeriod = activeRhythmSnooze(rhythm.snoozePeriods, props.statusInstant ?? new Date());

  if (props.variant === 'planning') {
    return (
      <PlanningRhythmCard
        rhythm={rhythm}
        headingId={headingId ?? `rhythm-${rhythm.id}`}
        {...(props.statusInstant ? { evaluationInstant: props.statusInstant } : {})}
        {...(props.rhythmScores ? { rhythmScores: props.rhythmScores } : {})}
        {...(people ? { people } : {})}
        {...(onPersonSelect ? { onPersonSelect } : {})}
        {...(onOpenCategory ? { onOpenCategory } : {})}
        onDetails={props.onDetails}
        {...(props.planningHeaderAction ? { headerAction: props.planningHeaderAction } : {})}
        {...(props.planningExpandedHeaderAction
          ? { expandedHeaderAction: props.planningExpandedHeaderAction }
          : {})}
        {...(props.planningHeaderMeta ? { headerMeta: props.planningHeaderMeta } : {})}
        {...(props.planningStatus ? { status: props.planningStatus } : {})}
        {...(props.planningSummary ? { summary: props.planningSummary } : {})}
        {...(props.planningActions ? { actions: props.planningActions } : {})}
        {...(props.planningFooter ? { footer: props.planningFooter } : {})}
        prioritized={prioritized}
        snoozed={Boolean(snoozePeriod)}
      />
    );
  }

  if (props.variant === 'simple') {
    return (
      <SimpleRhythmCard
        rhythm={rhythm}
        headingId={headingId ?? `rhythm-${rhythm.id}`}
        externallyAutomated={externallyAutomated}
        people={people}
        onPersonSelect={onPersonSelect}
        onOpenCategory={onOpenCategory}
        completed={props.completed === true}
        archived={props.archived === true}
        completionActionLabel={props.completionActionLabel}
        completedActionLabel={props.completedActionLabel}
        onDetails={props.onDetails}
        onTend={props.onTend}
        onUndo={props.onUndo}
        prioritized={prioritized}
        {...(snoozePeriod ? { snoozePeriod } : {})}
        snoozed={Boolean(snoozePeriod)}
        {...(snoozePeriod ? { snoozePeriod } : {})}
      />
    );
  }
  if (props.variant === 'suggestion') {
    return (
      <SimpleRhythmCard
        rhythm={rhythm}
        headingId={headingId ?? `rhythm-${rhythm.id}`}
        externallyAutomated={externallyAutomated}
        people={people}
        onPersonSelect={onPersonSelect}
        onOpenCategory={onOpenCategory}
        suggestion
        icon={props.icon}
        onDetails={props.onDetails}
        prioritized={false}
      />
    );
  }
  if (props.variant === 'details-summary') {
    return (
      <RhythmDetailsSummaryCard
        rhythm={rhythm}
        headingId={headingId ?? `rhythm-details-summary-${rhythm.id}`}
        externallyAutomated={externallyAutomated}
        people={people}
        foundations={props.foundations}
        onPersonSelect={onPersonSelect}
        onOpenCategory={onOpenCategory}
        onOpenFoundation={props.onOpenFoundation}
        archived={props.archived === true}
        completed={props.completed === true}
        statusLabel={props.statusLabel}
        cadence={props.cadence}
        schedule={props.schedule}
        timeLabel={props.timeLabel}
        lastTended={props.lastTended}
        activityContext={props.activityContext}
        onEdit={props.onEdit}
        completionActionLabel={props.completionActionLabel}
        completedActionLabel={props.completedActionLabel}
        onTend={props.onTend}
        onUndo={props.onUndo}
        prioritized={prioritized}
        snoozed={Boolean(snoozePeriod)}
        {...(snoozePeriod ? { snoozePeriod } : {})}
      />
    );
  }

  return (
    <article
      className={`rhythm-card${prioritized ? ' rhythm-card--prioritized' : ''}${snoozePeriod ? ' rhythm-card--snoozed' : ''}`}
      aria-labelledby={headingId ?? `rhythm-${rhythm.id}`}
    >
      <div className="rhythm-icon" aria-hidden="true">{props.icon ?? '↻'}</div>
      <div className="rhythm-content">
        <RhythmCardSummary
          rhythm={rhythm}
          externallyAutomated={externallyAutomated}
          headingId={headingId ?? `rhythm-${rhythm.id}`}
          prioritized={prioritized}
          {...(snoozePeriod ? { snoozePeriod } : {})}
        />
        <p className="rhythm-cadence">{rhythm.cadence} · {rhythm.status}</p>
        <RhythmCardAssociations
          rhythm={rhythm}
          people={people}
          onPersonSelect={onPersonSelect}
          onOpenCategory={onOpenCategory}
        />
        {props.onDetails && <RhythmDetailsButton rhythm={rhythm} onDetails={props.onDetails} />}
      </div>
    </article>
  );
}

function PlanningRhythmCard({
  rhythm,
  headingId,
  evaluationInstant,
  rhythmScores,
  people,
  onPersonSelect,
  onOpenCategory,
  onDetails,
  headerAction,
  expandedHeaderAction,
  headerMeta,
  status,
  summary,
  actions,
  footer,
  prioritized,
  snoozed
}: {
  rhythm: RhythmPreview;
  headingId: string;
  evaluationInstant?: Date;
  rhythmScores?: ReadonlyMap<string, RhythmScoreResult>;
  people?: readonly PersonPreview[];
  onPersonSelect?: (personId: PersonId) => void;
  onOpenCategory?: (categoryId: Destination, openerId: string) => void;
  onDetails: (event: MouseEvent<HTMLButtonElement>) => void;
  headerAction?: ReactNode;
  expandedHeaderAction?: ReactNode;
  headerMeta?: ReactNode;
  status?: ReactNode;
  summary?: ReactNode;
  actions?: ReactNode;
  footer?: ReactNode;
  prioritized: boolean;
  snoozed: boolean;
}) {
  const [expanded, setExpanded] = useState(false);
  const detailsId = `${headingId}-planning-details`;

  return (
    <RecordCardFrame
      className={`rhythm-card--simple rhythm-card--planning${expanded ? ' is-expanded' : ''}`}
      prioritized={prioritized}
      snoozed={snoozed}
      headingId={headingId}
    >
      <div className="rhythm-card__planning-header">
        <div className="rhythm-card__planning-header-main">
          <button
            type="button"
            className="rhythm-card__planning-details"
            aria-label={`${expanded ? 'Collapse' : 'Expand'} ${rhythm.title}`}
            aria-expanded={expanded}
            {...(expanded ? { 'aria-controls': detailsId } : {})}
            onClick={() => setExpanded(value => !value)}
          >
            <span id={headingId} role="heading" aria-level={3}>{rhythm.title}</span>
            <svg className="rhythm-card__planning-chevron" viewBox="0 0 20 20" fill="none" aria-hidden="true">
              <path d="m7.5 4.5 5 5.5-5 5.5" />
            </svg>
          </button>
        </div>
        <div className="rhythm-card__planning-controls">
          {headerAction && <span className="rhythm-card__planning-star">{headerAction}</span>}
          {expanded && expandedHeaderAction && (
            <span className="rhythm-card__planning-history">{expandedHeaderAction}</span>
          )}
        </div>
        {expanded && headerMeta && (
          <div className="rhythm-card__planning-meta">{headerMeta}</div>
        )}
      </div>
      {expanded && (
        <div className="rhythm-card__planning-expanded" id={detailsId}>
          <RhythmDetailsDialog
            rhythm={rhythm}
            {...(evaluationInstant ? { evaluationInstant } : {})}
            inline
            presentation="full-card"
            headingId={`${headingId}-details-title`}
            suppressInlineTitle
            suppressInlineHistoryAction
            {...(rhythmScores ? { rhythmScores } : {})}
            {...(people ? { people } : {})}
            {...(onPersonSelect ? { onPersonSelect } : {})}
            {...(onOpenCategory ? { onOpenCategory } : {})}
            onHistory={onDetails}
            onClose={() => undefined}
          />
          {summary}
          {status}
        </div>
      )}
      {footer && <div className="rhythm-card__planning-footer">{footer}</div>}
      {actions && <div className="rhythm-card__planning-actions">{actions}</div>}
    </RecordCardFrame>
  );
}

function SimpleRhythmCard({
  rhythm,
  headingId,
  externallyAutomated,
  people,
  onPersonSelect,
  onOpenCategory,
  completed = false,
  archived = false,
  completionActionLabel,
  completedActionLabel,
  suggestion = false,
  icon,
  onDetails,
  onTend,
  onUndo,
  prioritized = false,
  snoozed = false,
  snoozePeriod
}: {
  rhythm: RhythmPreview;
  headingId: string;
  externallyAutomated: boolean;
  people?: readonly PersonPreview[] | undefined;
  onPersonSelect?: ((personId: PersonId) => void) | undefined;
  onOpenCategory?: ((categoryId: Destination, openerId: string) => void) | undefined;
  completed?: boolean;
  archived?: boolean;
  completionActionLabel?: string | undefined;
  completedActionLabel?: string | undefined;
  suggestion?: boolean;
  icon?: ReactNode | undefined;
  onDetails: (event: MouseEvent<HTMLButtonElement>) => void;
  onTend?: ((event: MouseEvent<HTMLButtonElement>) => void) | undefined;
  onUndo?: (() => void) | undefined;
  prioritized?: boolean;
  snoozed?: boolean;
  snoozePeriod?: RhythmSnoozePeriod;
}) {
  const tendButtonRef = useRef<HTMLButtonElement>(null);
  const timeZone = rhythm.scoring?.timeZone
    ?? rhythm.createdTimeZone
    ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
  const asOfDate = localDateInTimeZone(new Date(), timeZone);

  return (
    <RecordCardFrame
      className={`rhythm-card--simple${suggestion ? ' rhythm-card--suggestion' : ''}`}
      prioritized={prioritized && !suggestion}
      snoozed={snoozed && !suggestion}
      headingId={headingId}
    >
      {suggestion && icon && <span className="rhythm-icon rhythm-card__suggestion-icon" aria-hidden="true">{icon}</span>}
      <div className="rhythm-card__simple-content">
        <RhythmCardSummary
          rhythm={rhythm}
          externallyAutomated={externallyAutomated}
          headingId={headingId}
          showDescription={false}
          archived={archived}
          prioritized={prioritized && !suggestion}
          {...(snoozePeriod && !suggestion ? { snoozePeriod } : {})}
        />
        <RhythmCardAssociations
          rhythm={rhythm}
          people={people}
          onPersonSelect={onPersonSelect}
          onOpenCategory={onOpenCategory}
        />
      </div>
      <div className="rhythm-card__actions">
        <RhythmDetailsButton rhythm={rhythm} onDetails={onDetails} />
        {onTend && (
          <RhythmCompletionActions
            rhythmId={rhythm.id}
            rhythmTitle={rhythm.title}
            completed={completed}
            actionLabel={completionActionLabel}
            completedLabel={completedActionLabel}
            onTend={onTend}
            tendButtonRef={tendButtonRef}
          />
        )}
      </div>
      <RhythmMetadata
        variant="status"
        status={suggestion ? 'Suggested sample' : rhythmLastTendedLabel(rhythm, completed, asOfDate)}
        rhythmTitle={rhythm.title}
        completed={completed}
        onUndo={suggestion ? undefined : onUndo}
        tendButtonRef={tendButtonRef}
      />
    </RecordCardFrame>
  );
}

function RhythmDetailsSummaryCard({
  rhythm,
  headingId,
  externallyAutomated,
  people,
  foundations,
  onPersonSelect,
  onOpenCategory,
  onOpenFoundation,
  archived,
  completed,
  statusLabel,
  cadence,
  schedule,
  timeLabel,
  lastTended,
  activityContext,
  onEdit,
  completionActionLabel,
  completedActionLabel,
  onTend,
  onUndo,
  prioritized,
  snoozed,
  snoozePeriod
}: {
  rhythm: RhythmPreview;
  headingId: string;
  externallyAutomated: boolean;
  people?: readonly PersonPreview[] | undefined;
  foundations?: readonly FoundationPreview[] | undefined;
  onPersonSelect?: ((personId: PersonId) => void) | undefined;
  onOpenCategory?: ((categoryId: Destination, openerId: string) => void) | undefined;
  onOpenFoundation?: ((foundationId: string, openerId: string) => void) | undefined;
  archived: boolean;
  completed: boolean;
  statusLabel?: string | undefined;
  cadence?: string | undefined;
  schedule?: RhythmSchedule | undefined;
  timeLabel?: string | undefined;
  lastTended: string;
  activityContext?: {
    label: 'Workout' | 'Run' | 'Weigh-in';
    badge?: 'Recommended';
    detail?: string;
  } | undefined;
  onEdit?: ((event: MouseEvent<HTMLButtonElement>) => void) | undefined;
  completionActionLabel?: string | undefined;
  completedActionLabel?: string | undefined;
  onTend?: ((event: MouseEvent<HTMLButtonElement>) => void) | undefined;
  onUndo?: (() => void) | undefined;
  prioritized: boolean;
  snoozed: boolean;
  snoozePeriod?: RhythmSnoozePeriod;
}) {
  const tendButtonRef = useRef<HTMLButtonElement>(null);
  return (
    <article
      className={`rhythm-card rhythm-card--details-summary${prioritized ? ' rhythm-card--prioritized' : ''}${snoozed ? ' rhythm-card--snoozed' : ''}`}
      aria-labelledby={headingId}
    >
      <div className="rhythm-card__details-summary-header">
        <div className="rhythm-card__details-summary-copy">
          <RhythmCardSummary
            rhythm={rhythm}
            externallyAutomated={externallyAutomated}
            headingId={headingId}
            titleClassName="rhythm-card__details-summary-title"
            descriptionClassName="rhythm-card__details-summary-description"
            archived={archived}
            statusLabel={statusLabel}
            prioritized={prioritized}
            {...(snoozePeriod ? { snoozePeriod } : {})}
          />
        </div>
        {onEdit && (
          <button
            type="button"
            className="today-rhythm-details__edit-icon rhythm-card__details-summary-edit"
            aria-label={`Edit ${rhythm.title}`}
            title={`Edit ${rhythm.title}`}
            onClick={event => onEdit(event)}
          >
            <span className="today-rhythm-details__edit-visual" aria-hidden="true">
              <RhythmMetadataIcon kind="edit" />
            </span>
          </button>
        )}
      </div>
      {activityContext && (
        <div className="rhythm-card__details-summary-context">
          <span>{activityContext.label}</span>
          {activityContext.badge && (
            <span className="rhythm-card__details-summary-badge">{activityContext.badge}</span>
          )}
          {activityContext.detail && (
            <p className="rhythm-card__details-summary-note">{activityContext.detail}</p>
          )}
        </div>
      )}
      <div className="today-rhythm-details__association-row rhythm-card__details-summary-associations">
        <RhythmAssociationRows
          rhythm={rhythm}
          {...(people ? { people } : {})}
          {...(foundations ? { foundations } : {})}
          {...(onPersonSelect ? { onPersonSelect } : {})}
          {...(onOpenCategory ? { onOpenCategory } : {})}
          {...(onOpenFoundation ? { onOpenFoundation } : {})}
        />
      </div>
      <div className="rhythm-card__details-summary-actions">
        <RhythmMetadata
          variant="footer"
          className="rhythm-card__details-summary-footer"
          {...(!schedule && cadence ? { cadence } : {})}
          {...(schedule ? { schedule } : {})}
          {...(timeLabel ? { timeLabel } : {})}
          lastTended={lastTended}
          rhythmTitle={rhythm.title}
          completed={completed}
          {...(onUndo ? { onUndo } : {})}
        />
        {onTend && (
          <RhythmCompletionActions
            rhythmId={rhythm.id}
            rhythmTitle={rhythm.title}
            completed={completed}
            actionLabel={completionActionLabel}
            completedLabel={completedActionLabel}
            onTend={onTend}
            tendButtonRef={tendButtonRef}
          />
        )}
      </div>
    </article>
  );
}

function RhythmCardAssociations({
  rhythm,
  people,
  onPersonSelect,
  onOpenCategory
}: {
  rhythm: RhythmPreview;
  people?: readonly PersonPreview[] | undefined;
  onPersonSelect?: ((personId: PersonId) => void) | undefined;
  onOpenCategory?: ((categoryId: Destination, openerId: string) => void) | undefined;
}) {
  return (
    <RhythmAssociationRows
      rhythm={rhythm}
      {...(people ? { people } : {})}
      {...(onPersonSelect ? { onPersonSelect } : {})}
      {...(onOpenCategory ? { onOpenCategory } : {})}
      showFoundationLinks={false}
    />
  );
}

function RhythmDetailsButton({
  rhythm,
  onDetails,
  disabled = false
}: {
  rhythm: RhythmPreview;
  onDetails?: ((event: MouseEvent<HTMLButtonElement>) => void) | undefined;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      className="today-rhythm-card__details-toggle rhythm-info-button"
      aria-label={`Details for ${rhythm.title}`}
      onClick={onDetails ? event => onDetails(event) : undefined}
      disabled={disabled || !onDetails}
    >
      <svg className="rhythm-info-icon" viewBox="0 0 24 24" aria-hidden="true">
        <path d="M15.3 3.3c-1.6 0-2.9 1.2-2.9 2.8s1.1 2.7 2.7 2.7c1.7 0 3-1.2 3-2.8s-1.1-2.7-2.8-2.7Z" />
        <path d="M14.6 9.8c-1 0-2 .3-3 .8l-2.4 1.2.5 1.1 1.2-.5-1.8 6.8c-.4 1.5.3 2.4 1.8 2.4 1 0 2-.3 3-.9l2.2-1.3-.6-1-1.1.6 1.6-6.7c.4-1.6-.1-2.5-1.4-2.5Z" />
      </svg>
    </button>
  );
}

function RhythmCardSummary({
  rhythm,
  externallyAutomated,
  headingId,
  titleClassName,
  descriptionClassName,
  archived = false,
  statusLabel,
  showDescription = true,
  prioritized = false,
  snoozePeriod
}: {
  rhythm: RhythmPreview;
  externallyAutomated: boolean;
  headingId: string;
  titleClassName?: string;
  descriptionClassName?: string;
  archived?: boolean;
  statusLabel?: string | undefined;
  showDescription?: boolean;
  prioritized?: boolean;
  snoozePeriod?: RhythmSnoozePeriod;
}) {
  return (
    <>
      <div className="rhythm-title-row">
        <h3 id={headingId} className={titleClassName}>{rhythm.title}</h3>
        {prioritized && <RhythmPriorityIndicator />}
        {snoozePeriod && <RhythmSnoozeIndicator period={snoozePeriod} />}
        {archived && <RhythmArchivedBadge />}
        {statusLabel && <span className="rhythm-card__details-summary-badge">{statusLabel}</span>}
        {rhythm.personal && <RhythmPersonalBadge />}
        {externallyAutomated && <span className="automation-badge">Automated at bank</span>}
      </div>
      {showDescription && rhythm.description?.trim() && (
        <p className={descriptionClassName ?? 'card-copy'}>{rhythm.description}</p>
      )}
    </>
  );
}

function CapabilityList({
  capabilities,
  label
}: {
  capabilities: FoundationCapabilities;
  label: string;
}) {
  const labels = [
    capabilities.rhythms ? 'Supports Rhythms' : null,
    capabilities.numericGoals ? 'Supports numeric goals' : null,
    capabilities.completion === 'ongoing' ? 'Ongoing' : 'Completable milestone'
  ].filter((label): label is string => label !== null);

  return (
    <ul className="capability-list" aria-label={label}>
      {labels.map(label => <li key={label}>{label}</li>)}
    </ul>
  );
}

function formatDate(value: string): string {
  return new Date(`${value}T12:00:00`).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric'
  });
}
