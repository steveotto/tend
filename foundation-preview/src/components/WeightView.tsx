import { useEffect, useRef, useState } from 'react';
import type { FormEvent, MouseEvent } from 'react';
import { formatScore } from '../domain/score-display.ts';
import {
  deleteWeightMeasurement,
  formatWeight,
  formatWeightInput,
  isWeightMeasurement,
  parseWeightInput,
  saveWeightGoals,
  saveWeightMeasurement,
  selectWeightProgress,
  stepWeightInput,
  validateCanonicalWeightGoals,
  validWeightMeasurements,
  weightDataIssues,
  weightGoalSettings,
  weightRhythmOccurrenceError,
  weightUnit,
  weightValueInUnit
} from '../domain/weight.ts';
import type { WeightData, WeightMeasurement, WeightUnit } from '../domain/weight.ts';
import type { RhythmPreview } from '../domain/preview-data.ts';
import {
  foundationCatalogue,
  syntheticPeople
} from '../domain/preview-data.ts';
import type {
  FoundationPreview,
  PersonId,
  PersonPreview
} from '../domain/preview-data.ts';
import type { DatedRhythmCompletion } from '../domain/rhythm-completion.ts';
import type { RhythmScoreResult } from '../domain/rhythm-scoring.ts';
import { MoneyGoalDialog } from './MoneyGoalDialog.tsx';
import { NumericControl } from './NumericControl.tsx';
import { FitnessScoreSummary } from './FitnessScoreSummary.tsx';
import { SettingsGearButton } from './SettingsGearButton.tsx';
import { selectActiveWeightRhythms } from '../domain/category-scoring.ts';
import type { CategoryScoreSelection } from '../domain/category-scoring.ts';
import {
  foundationRhythmIds,
  type FoundationRhythmAssociationChange
} from '../domain/foundation-rhythm-associations.ts';
import type { Destination } from './AppNavigation.tsx';
import { FoundationSectionHeading } from './FoundationSectionHeading.tsx';
import { FoundationRhythmGroup } from './FoundationRhythmGroup.tsx';
import { FoundationRhythmAssociationDialog } from './FoundationRhythmAssociationDialog.tsx';
import { SegmentedTabs } from './SegmentedTabs.tsx';
import type { SegmentedTab } from './SegmentedTabs.tsx';
import type { HealthAggregateEvidence } from './HealthScoringDetailsCard.tsx';
import { ToolZone, ToolZoneTrendingUpIcon } from './ToolZone.tsx';

export type WeightViewProps = {
  data: WeightData;
  today: string;
  healthScore?: CategoryScoreSelection;
  overallHealthScore?: number | null;
  categoryHealthScore?: number | null;
  rhythms: readonly RhythmPreview[];
  archivedRhythmIds: ReadonlySet<string>;
  datedRhythmCompletions: readonly DatedRhythmCompletion[];
  onChange: (data: WeightData) => string | null;
  pendingLogRequest?: {
    requestId: number;
    opener: HTMLButtonElement;
    rhythm?: RhythmPreview;
    initialDate?: string;
  } | null;
  onLogRequestOpened?: (requestId: number) => void;
  onLogRequestClosed?: () => void;
  onQuickLog?: (event: MouseEvent<HTMLButtonElement>) => void;
  foundationNavigation?: boolean;
  foundationActive?: boolean;
  people?: readonly PersonPreview[];
  archivedRhythms?: readonly RhythmPreview[];
  foundations?: readonly FoundationPreview[];
  rhythmScores?: ReadonlyMap<string, RhythmScoreResult>;
  completedRhythms?: ReadonlySet<string>;
  undoableRhythms?: ReadonlySet<string>;
  onAddLinkedRhythm?: (foundationId: string, event: MouseEvent<HTMLButtonElement>) => void;
  onSaveFoundationAssociations?: (
    foundationId: string,
    changes: readonly FoundationRhythmAssociationChange[]
  ) => string | null;
  onRhythmHistory?: (id: string, event: MouseEvent<HTMLButtonElement>) => void;
  onEditRhythm?: (rhythm: RhythmPreview, event: MouseEvent<HTMLButtonElement>) => void;
  onTend?: (id: string, event: MouseEvent<HTMLButtonElement>) => void;
  onUndo?: (id: string) => void;
  onPersonSelect?: (personId: PersonId) => void;
  onOpenFoundation?: (foundationId: string, openerId: string) => void;
  onOpenCategory?: (categoryId: Destination, openerId: string) => void;
  healthScoringEvidence?: HealthAggregateEvidence;
};

type DialogState = { kind: 'goals' } | {
  kind: 'weigh-in';
  measurement?: WeightMeasurement;
  rhythm?: RhythmPreview;
  initialDate?: string;
};
type WeightTab = 'progress' | 'measurements' | 'rhythms';

const weightTabs = [
  { id: 'progress', label: 'Insights', tabId: 'weight-tab-progress', panelId: 'weight-panel-progress' },
  { id: 'measurements', label: 'Weigh-Ins', tabId: 'weight-tab-measurements', panelId: 'weight-panel-measurements' },
  { id: 'rhythms', label: 'Rhythms', tabId: 'weight-tab-rhythms', panelId: 'weight-panel-rhythms' }
] as const satisfies readonly SegmentedTab<WeightTab>[];

export function WeightView({
  data,
  today,
  healthScore,
  overallHealthScore = null,
  categoryHealthScore = null,
  rhythms,
  archivedRhythmIds,
  datedRhythmCompletions,
  onChange,
  pendingLogRequest = null,
  onLogRequestOpened,
  onLogRequestClosed,
  foundationNavigation = false,
  foundationActive = false,
  people = syntheticPeople,
  archivedRhythms = [],
  foundations = foundationCatalogue,
  rhythmScores = new Map(),
  completedRhythms = new Set(),
  undoableRhythms = new Set(),
  onAddLinkedRhythm,
  onSaveFoundationAssociations,
  onRhythmHistory,
  onEditRhythm,
  onTend,
  onUndo,
  onPersonSelect,
  onOpenFoundation,
  onOpenCategory,
  healthScoringEvidence
}: WeightViewProps) {
  const [dialog, setDialog] = useState<DialogState | null>(null);
  const [actionError, setActionError] = useState('');
  const [selectedTab, setSelectedTab] = useState<WeightTab>('progress');
  const [associationDialogOpen, setAssociationDialogOpen] = useState(false);
  const openerRef = useRef<HTMLButtonElement | null>(null);
  const handledLogRequestRef = useRef<number | null>(null);
  const activeLogRequestRef = useRef<number | null>(null);
  const wasFoundationActiveRef = useRef(false);
  const progress = selectWeightProgress(data, today);
  const measurements = validWeightMeasurements(data, today);
  const trackingSetupRequired = !weightGoalSettings(data.goals) && measurements.records.length === 0;
  const activeWeightRhythms = rhythms.filter(rhythm => foundationRhythmIds(rhythm).includes('health-weight'));
  const archivedWeightRhythms = archivedRhythms.filter(rhythm => foundationRhythmIds(rhythm).includes('health-weight'));
  const weightFoundation = foundations.find(foundation => foundation.id === 'health-weight');
  const issues = [
    ...weightDataIssues(data, today),
    ...weightLinkIssues(data, rhythms, archivedRhythmIds, today, datedRhythmCompletions)
  ];
  useEffect(() => {
    if (!dialog && openerRef.current?.isConnected) openerRef.current.focus({ preventScroll: true });
  }, [dialog]);

  useEffect(() => {
    if (!foundationNavigation) {
      wasFoundationActiveRef.current = false;
      return;
    }
    if (foundationActive && !wasFoundationActiveRef.current) setSelectedTab('progress');
    wasFoundationActiveRef.current = foundationActive;
  }, [foundationActive, foundationNavigation]);

  useEffect(() => {
    if (!pendingLogRequest || handledLogRequestRef.current === pendingLogRequest.requestId) return;
    handledLogRequestRef.current = pendingLogRequest.requestId;
    activeLogRequestRef.current = pendingLogRequest.requestId;
    openerRef.current = pendingLogRequest.opener;
    setSelectedTab('measurements');
    setDialog({
      kind: 'weigh-in',
      ...(pendingLogRequest.rhythm ? { rhythm: pendingLogRequest.rhythm } : {}),
      ...(pendingLogRequest.initialDate ? { initialDate: pendingLogRequest.initialDate } : {})
    });
    onLogRequestOpened?.(pendingLogRequest.requestId);
  }, [pendingLogRequest?.requestId]);

  function openDialog(next: DialogState, event: MouseEvent<HTMLButtonElement>) {
    openerRef.current = event.currentTarget;
    setDialog(next);
  }

  function closeDialog() {
    setDialog(null);
    if (activeLogRequestRef.current !== null) {
      activeLogRequestRef.current = null;
      onLogRequestClosed?.();
    }
  }

  function removeMeasurement(measurement: WeightMeasurement) {
    const result = deleteWeightMeasurement(data, measurement.id);
    if (!result.deleted) return;
    const error = onChange(result.data);
    if (error) {
      setActionError(error);
      return;
    }
    setActionError('');
  }

  return (
    <section
      className="category-page weight-page"
      {...(!foundationNavigation && { 'aria-labelledby': 'weight-title' })}
    >
      {!foundationNavigation && (
        <header className="category-page-heading">
          <div>
            <h1 id="weight-title">Weight</h1>
            <p>Recorded weigh-ins and a separate estimate along your goal path.</p>
          </div>
        </header>
      )}
      {foundationNavigation && (
        <FitnessScoreSummary
          category="Weight"
          healthTitle="Weight Health"
          cardTitle="Health"
          className={`rhythm-history-view__score-card${foundationNavigation ? ' foundation-health-card' : ''}`}
          consistency={healthScore?.consistency ?? null}
          onTrack={healthScore?.onTrack ?? null}
          health={healthScore?.health ?? null}
          showMeasures={false}
          statusBelowCard
          overallHealthScore={overallHealthScore}
          categoryHealthScore={categoryHealthScore}
          linkedRhythmCount={selectActiveWeightRhythms(rhythms, archivedRhythmIds).length}
          {...(healthScoringEvidence ? { scoringEvidence: healthScoringEvidence } : {})}
          summaryExplanation="Weight Health reflects scheduled weigh-in Rhythms. Recorded weight, distance from the goal path, and the separate Goal Progress score do not affect it."
        />
      )}
      {foundationNavigation && (
        <SegmentedTabs
          tabs={weightTabs}
          selectedTabId={selectedTab}
          ariaLabel="Weight Foundation sections"
          onChange={setSelectedTab}
        />
      )}
      <section
        className={foundationNavigation ? 'strength-section-panels' : 'weight-progress'}
        aria-label="Weight progress and weigh-in history"
      >
        <section
          id="weight-panel-progress"
          className="strength-section-panel"
          {...(foundationNavigation && {
            role: 'tabpanel' as const,
            'aria-labelledby': 'weight-tab-progress'
          })}
          hidden={foundationNavigation && selectedTab !== 'progress'}
        >
          <ToolZone
            className="weight-progress-tools"
            headingId="weight-progress-tools-title"
            icon={<ToolZoneTrendingUpIcon />}
            purposeLabel="Weight insights"
            subtitle="Explore your weight and progress toward your goal."
            scoringFootnote="Weight Health reflects scheduled weigh-in Rhythms. Recorded weight, distance from the goal path, and the separate Goal Progress score do not affect it."
            headerAction={
              <SettingsGearButton
                label="Weight tracking settings"
                onClick={event => openDialog({ kind: 'goals' }, event)}
              />
            }
          >
            <section className="weight-latest-section" aria-labelledby="weight-latest-heading">
              <h2 id="weight-latest-heading">Latest weigh-in</h2>
              {progress.latest ? (
                <div className="weight-latest-record" aria-label="Latest weigh-in">
                  <strong>{formatWeight(progress.latest.weightKg, weightUnit(data.displayUnit))} {weightUnit(data.displayUnit)}</strong>
                  <time dateTime={progress.latest.date}>{formatDate(progress.latest.date)}</time>
                </div>
              ) : (
                <p className="weight-empty" role="status">No valid weigh-in recorded yet.</p>
              )}
              {progress.latest && (progress.latestAge ?? 0) > 0 && (
                <p className="weight-stale-notice">
                  The estimate is based on the latest weigh-in, not today’s weight.
                </p>
              )}
            </section>
            <section className="weight-summary-section" aria-label="Weight summary">
              <dl className="weight-metrics">
                <div><dt>Expected today</dt>
                  <dd><strong>{progress.expectedWeightKg === null ? '—' : `${formatWeight(progress.expectedWeightKg, weightUnit(data.displayUnit))} ${weightUnit(data.displayUnit)}`}</strong>
                    <small>{progress.latest ? 'Goal-path estimate' : progress.status}</small></dd>
                </div>
                <div><dt>Goal-path progress</dt>
                  <dd><strong>{progress.score === null ? '—' : `${formatScore(progress.score)} / 100`}</strong>
                    <small>{progress.goalStatus ?? progress.status}</small></dd>
                </div>
                <div><dt>Goal weight</dt>
                  <dd><strong>{weightGoalSettings(data.goals)
                    ? `${formatWeight(weightGoalSettings(data.goals)!.targetWeightKg, weightUnit(data.displayUnit))} ${weightUnit(data.displayUnit)}`
                    : '—'}</strong>
                    <small>{weightGoalSettings(data.goals)?.goalDate
                      ? `By ${formatDate(weightGoalSettings(data.goals)!.goalDate)}`
                      : 'Set a complete goal'}</small></dd>
                </div>
              </dl>
            </section>
            <section className="weight-chart-section" aria-labelledby="weight-chart-heading">
              <h2 id="weight-chart-heading">Weight chart</h2>
              {trackingSetupRequired ? (
                <p className="weight-chart-empty" role="status">
                  Use Weight tracking settings (gear) to set a goal, or add a weigh-in to begin tracking progress.
                </p>
              ) : (
                <WeightChart
                  data={data}
                  today={today}
                  measurements={measurements.records}
                  expectedWeightKg={progress.expectedWeightKg}
                />
              )}
              <details className="weight-calculation-info">
                <summary>How the estimate is calculated</summary>
                <p>The estimate follows a straight goal path between the dates you set. Progress compares that estimate with your latest valid recorded measurement. The score is unavailable without a complete goal and a valid measurement, and is reduced by five points per day behind, down to zero.</p>
              </details>
            </section>
          </ToolZone>
        </section>

        <section
          id="weight-panel-measurements"
          className={foundationNavigation
            ? 'strength-section-panel strength-workout-section'
            : 'strength-section-panel'}
          {...(foundationNavigation && {
            role: 'tabpanel' as const,
            'aria-labelledby': 'weight-tab-measurements'
          })}
          hidden={foundationNavigation && selectedTab !== 'measurements'}
        >
          {foundationNavigation && (
            <FoundationSectionHeading
              title="Weigh-Ins"
              headingId="weight-measurements-heading"
              subtitle="Your recorded weigh-ins."
              actions={
                <button type="button" className="btn mini ghost"
                  onClick={event => openDialog({ kind: 'weigh-in' }, event)}>
                  <span aria-hidden="true">+</span> Add weigh-in
                </button>
              }
            />
          )}
          <section className="card weight-history-card" aria-labelledby="weight-history-heading">
            {!foundationNavigation && (
              <header className="weight-card-heading">
                <div><h2 id="weight-history-heading">Weigh-in history</h2>
                  <p>Weigh-ins are stored independently from workout templates.</p>
                </div>
                <button type="button" className="btn mini"
                  onClick={event => openDialog({ kind: 'weigh-in' }, event)}>Add weigh-in</button>
              </header>
            )}
            {foundationNavigation && <h2 id="weight-history-heading" className="visually-hidden">Weigh-in history</h2>}
            {measurements.records.length === 0
              ? <p className="weight-empty">No valid weigh-ins to show.</p>
              : <ol className="weight-history-list">
                {[...measurements.records].sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id)).map(measurement => (
                  <li key={measurement.id}>
                    <div><strong>{formatWeight(measurement.weightKg, weightUnit(data.displayUnit))} {weightUnit(data.displayUnit)}</strong>
                      <time dateTime={measurement.date}>{formatDate(measurement.date)}</time>
                      {measurement.notes && <p>{measurement.notes}</p>}
                      {measurement.rhythmId && <small>Linked to {rhythms.find(item => item.id === measurement.rhythmId)?.title ?? 'an unresolved Rhythm'}</small>}
                    </div>
                    <div className="weight-history-actions">
                      <button type="button" className="btn mini ghost" aria-label={`Edit weigh-in from ${formatDate(measurement.date)}`}
                        onClick={event => openDialog({ kind: 'weigh-in', measurement }, event)}>Edit</button>
                      <button type="button" className="btn mini ghost" aria-label={`Delete weigh-in from ${formatDate(measurement.date)}`}
                        onClick={() => removeMeasurement(measurement)}>Delete</button>
                    </div>
                  </li>
                ))}
              </ol>}
            {actionError && <p className="goal-field-error" role="alert">{actionError}</p>}
          </section>
        </section>

        {foundationNavigation && (
          <section
            id="weight-panel-rhythms"
            className="strength-section-panel"
            role="tabpanel"
            aria-labelledby="weight-tab-rhythms"
            hidden={selectedTab !== 'rhythms'}
          >
            <section className="marriage-foundation-support strength-rhythms-panel" aria-labelledby="weight-linked-rhythms-title">
              <FoundationSectionHeading
                title="Linked Rhythms"
                headingId="weight-linked-rhythms-title"
                accessibleName={`Linked Rhythms · ${activeWeightRhythms.length}`}
                secondary={<span className="strength-linked-rhythms-count" aria-hidden="true">{activeWeightRhythms.length}</span>}
                subtitle="Your routines for supporting weight tracking."
                actions={
                  <>
                    {onSaveFoundationAssociations && (
                      <button type="button" className="btn mini ghost" aria-haspopup="dialog"
                        onClick={() => setAssociationDialogOpen(true)}>Manage links</button>
                    )}
                    {onAddLinkedRhythm && (
                      <button type="button" className="btn mini"
                        onClick={event => onAddLinkedRhythm('health-weight', event)}>Add Rhythm</button>
                    )}
                  </>
                }
              />
              {activeWeightRhythms.length > 0 ? (
                <FoundationRhythmGroup
                  people={people}
                  rhythms={activeWeightRhythms}
                  archivedRhythmIds={archivedWeightRhythms.map(rhythm => rhythm.id)}
                  headingId="weight-linked-rhythms-title"
                  rhythmScores={rhythmScores}
                  completedRhythms={completedRhythms}
                  undoableRhythms={undoableRhythms}
                  foundations={foundations}
                  categoryToken="weight"
                  {...(onTend ? { onTend } : {})}
                  {...(onUndo ? { onUndo } : {})}
                  {...(onEditRhythm ? { onEditRhythm } : {})}
                  {...(onRhythmHistory ? { onRhythmHistory } : {})}
                  {...(onPersonSelect ? { onPersonSelect } : {})}
                  {...(onOpenFoundation ? { onOpenFoundation } : {})}
                  {...(onOpenCategory ? { onOpenCategory } : {})}
                  completionActionLabelFor={() => 'Log'}
                  completionActionAccessibleLabelFor={rhythm =>
                    rhythm.healthLogCapability === 'cardio' ? 'Log run'
                      : rhythm.healthLogCapability === 'flexibility' ? 'Start stretch routine' : 'Log weigh-in'}
                  completedActionLabelFor={rhythm =>
                    rhythm.healthLogCapability === 'cardio' ? 'Logged'
                      : rhythm.healthLogCapability === 'flexibility' ? 'Stretched' : 'Weighed in'}
                />
              ) : (
                <div className="strength-rhythms-empty">
                  <p>No Rhythms are linked to Weight yet.</p>
                </div>
              )}
            </section>
          </section>
        )}
      </section>
      {associationDialogOpen && weightFoundation && onSaveFoundationAssociations && (
        <FoundationRhythmAssociationDialog
          key={weightFoundation.id}
          foundation={weightFoundation}
          rhythms={[
            ...rhythms.map(rhythm => ({ rhythm, archived: false })),
            ...archivedRhythms.map(rhythm => ({ rhythm, archived: true }))
          ]}
          onSave={changes => onSaveFoundationAssociations(weightFoundation.id, changes)}
          onClose={() => setAssociationDialogOpen(false)}
        />
      )}
      {issues.length > 0 && (
        <section className="weight-data-issues" role="status" aria-label="Weight data quality">
          <h2>Some Weight data needs review</h2>
          <ul>{issues.map((issue, index) => <li key={`${issue}-${index}`}>{issue}</li>)}</ul>
        </section>
      )}
      {dialog?.kind === 'goals' && (
        <WeightGoalsDialog
          key="weight-goals"
          data={data}
          onSave={onChange}
          onClose={closeDialog}
        />
      )}
      {dialog?.kind === 'weigh-in' && (
        <WeightLogDialog
          key={dialog.measurement?.id ?? dialog.rhythm?.id ?? 'new-weigh-in'}
          data={data}
          today={today}
          rhythms={rhythms}
          archivedRhythmIds={archivedRhythmIds}
          {...(dialog.measurement ? { measurement: dialog.measurement } : {})}
          {...(dialog.rhythm ? { initialRhythm: dialog.rhythm } : {})}
          {...(dialog.initialDate ? { initialDate: dialog.initialDate } : {})}
          onSave={onChange}
          onClose={closeDialog}
        />
      )}
    </section>
  );
}

function WeightGoalsDialog({
  data,
  onSave,
  onClose
}: {
  data: WeightData;
  onSave: (data: WeightData) => string | null;
  onClose: () => void;
}) {
  const current = weightGoalSettings(data.goals);
  const initialUnit = weightUnit(data.displayUnit);
  const [unit, setUnit] = useState<WeightUnit>(initialUnit);
  const [startKg, setStartKg] = useState<number | null>(current?.startWeightKg ?? null);
  const [startText, setStartText] = useState(formatWeightInput(current?.startWeightKg ?? null, initialUnit));
  const [startDate, setStartDate] = useState(current?.startDate ?? '');
  const [targetKg, setTargetKg] = useState<number | null>(current?.targetWeightKg ?? null);
  const [targetText, setTargetText] = useState(formatWeightInput(current?.targetWeightKg ?? null, initialUnit));
  const [goalDate, setGoalDate] = useState(current?.goalDate ?? '');
  const [error, setError] = useState('');
  const malformed = weightDataIssues(data, '9999-12-31').some(issue => issue.includes('goal settings'));

  function changeUnit(next: WeightUnit) {
    setUnit(next);
    setStartText(formatWeightInput(startKg, next));
    setTargetText(formatWeightInput(targetKg, next));
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const goalError = validateCanonicalWeightGoals({ startWeightKg: startKg, startDate, targetWeightKg: targetKg, goalDate });
    if (goalError) {
      setError(goalError);
      return;
    }
    const anyValue = startKg !== null || targetKg !== null || startDate !== '' || goalDate !== '';
    if (anyValue && (weightValueInUnit(startKg!, unit) > 2000 || weightValueInUnit(targetKg!, unit) > 2000)) {
      setError('Weights must be 2,000 or less in the selected unit.');
      return;
    }
    const goals = anyValue
      ? { startWeightKg: startKg, startDate, targetWeightKg: targetKg, goalDate }
      : { startWeightKg: null, startDate: '', targetWeightKg: null, goalDate: '' };
    const writeError = onSave(saveWeightGoals(data, goals, unit));
    if (writeError) setError(writeError);
    else onClose();
  }

  return (
    <MoneyGoalDialog title="Weight goals" labelledBy="weight-goals-title" titleId="weight-goals-title"
      onClose={onClose} closeLabel="Close Weight goals"
      bodyClassName="fitness-goals-dialog-body" dialogClassName="money-goal-dialog--fitness-goals" phoneFullScreen>
      <form className="weight-form fitness-goals-form" noValidate onSubmit={submit}>
        <div className="fitness-goals-scroll">
          {malformed && (
            <p className="weight-form__notice" role="status">
              Saved goal values are invalid and remain preserved until you replace or clear them.
            </p>
          )}
          <label>Weight unit
            <select value={unit} onChange={event => changeUnit(event.currentTarget.value as WeightUnit)}>
              <option value="lb">Pounds (lb)</option>
              <option value="kg">Kilograms (kg)</option>
            </select>
          </label>
          <div className="weight-form__grid">
            <NumericControl
              id="weight-goal-start"
              label={`Starting weight (${unit})`}
              groupLabel="Starting weight"
              value={startText}
              min={0.1}
              max={2000}
              step="any"
              invalid={Boolean(error)}
              {...(error ? { describedBy: 'weight-goals-error' } : {})}
              decreaseLabel={`Decrease starting weight by 1 ${unit}`}
              increaseLabel={`Increase starting weight by 1 ${unit}`}
              onChange={value => {
                setStartText(value);
                setStartKg(parseWeightInput(value, unit));
              }}
              onStep={direction => {
                const next = stepWeightInput(startKg, unit, direction);
                setStartKg(next);
                setStartText(formatWeightInput(next, unit));
              }}
            />
            <label>Starting date
              <input type="date" value={startDate} onChange={event => setStartDate(event.currentTarget.value)} />
            </label>
            <NumericControl
              id="weight-goal-target"
              label={`Target weight (${unit})`}
              groupLabel="Target weight"
              value={targetText}
              min={0.1}
              max={2000}
              step="any"
              invalid={Boolean(error)}
              {...(error ? { describedBy: 'weight-goals-error' } : {})}
              decreaseLabel={`Decrease target weight by 1 ${unit}`}
              increaseLabel={`Increase target weight by 1 ${unit}`}
              onChange={value => {
                setTargetText(value);
                setTargetKg(parseWeightInput(value, unit));
              }}
              onStep={direction => {
                const next = stepWeightInput(targetKg, unit, direction);
                setTargetKg(next);
                setTargetText(formatWeightInput(next, unit));
              }}
            />
            <label>Goal date
              <input type="date" value={goalDate} onChange={event => setGoalDate(event.currentTarget.value)} />
            </label>
          </div>
          {malformed && (
            <button type="button" className="btn mini ghost" onClick={() => {
              setStartKg(null); setStartText(''); setStartDate('');
              setTargetKg(null); setTargetText(''); setGoalDate('');
              setError('Invalid saved goal values will be cleared when you save.');
            }}>Clear invalid saved goals</button>
          )}
          {error && <p id="weight-goals-error" className="goal-field-error" role="alert">{error}</p>}
        </div>
        <div className="profile-editor-actions fitness-goals-actions">
          <button type="submit" className="btn mini">Save goals</button>
          <button type="button" className="btn mini ghost" onClick={onClose}>Cancel</button>
        </div>
      </form>
    </MoneyGoalDialog>
  );
}

function WeightLogDialog({
  data,
  today,
  rhythms,
  archivedRhythmIds,
  measurement,
  initialRhythm,
  initialDate,
  onSave,
  onClose
}: {
  data: WeightData;
  today: string;
  rhythms: readonly RhythmPreview[];
  archivedRhythmIds: ReadonlySet<string>;
  measurement?: WeightMeasurement;
  initialRhythm?: RhythmPreview;
  initialDate?: string;
  onSave: (data: WeightData) => string | null;
  onClose: () => void;
}) {
  const initialUnit = weightUnit(data.displayUnit);
  const [unit, setUnit] = useState<WeightUnit>(initialUnit);
  const [weightKg, setWeightKg] = useState<number | null>(measurement?.weightKg ?? null);
  const [weightText, setWeightText] = useState(formatWeightInput(measurement?.weightKg ?? null, initialUnit));
  const [date, setDate] = useState(measurement?.date ?? initialDate ?? today);
  const [notes, setNotes] = useState(measurement?.notes ?? '');
  const [rhythmId, setRhythmId] = useState(measurement?.rhythmId ?? initialRhythm?.id ?? '');
  const [error, setError] = useState('');
  const eligibleRhythms = rhythms.filter(rhythm => rhythm.healthLogCapability === 'weight');
  const selectedRhythm = rhythms.find(rhythm => rhythm.id === rhythmId);
  const associationError = rhythmId
    ? weightRhythmOccurrenceError(selectedRhythm, date, today, archivedRhythmIds)
    : null;

  function changeUnit(next: WeightUnit) {
    setUnit(next);
    setWeightText(formatWeightInput(weightKg, next));
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (weightKg === null || !Number.isFinite(weightKg) || weightKg <= 0 || weightValueInUnit(weightKg, unit) > 2000) {
      setError('Enter a positive weight within the listed limit.');
      return;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date > today) {
      setError('Choose a valid date that is not in the future.');
      return;
    }
    if (notes.length > 1000) {
      setError('Notes must be 1,000 characters or fewer.');
      return;
    }
    if (rhythmId && associationError) {
      setError(associationError);
      return;
    }
    const id = measurement?.id ?? `weight-${globalThis.crypto.randomUUID()}`;
    const previous = data.weighIns.find((item): item is WeightMeasurement =>
      isWeightMeasurement(item) && item.id === id
    );
    const sameLink = previous !== undefined && previous.rhythmId === rhythmId;
    const record: WeightMeasurement = {
      id, date, weightKg, ...(notes.trim() ? { notes: notes.trim() } : {}),
      ...(rhythmId ? {
        rhythmId,
        rhythmOccurrence: date,
        completionId: sameLink && previous.completionId
          ? previous.completionId
          : `weight-completion-${globalThis.crypto.randomUUID()}`
      } : {})
    };
    const saved = saveWeightMeasurement({ ...data, displayUnit: unit }, record, today);
    if (!saved.valid) {
      setError(saved.error);
      return;
    }
    const saveError = onSave(saved.data);
    if (saveError) setError(saveError);
    else onClose();
  }

  return (
    <MoneyGoalDialog title={measurement ? 'Edit weigh-in' : 'Add weigh-in'}
      labelledBy="weight-entry-title" titleId="weight-entry-title"
      onClose={onClose} closeLabel="Close weigh-in" phoneFullScreen>
      <form className="weight-form" noValidate onSubmit={submit}>
        <label>Date
          <input id="weight-entry-date" type="date" max={today} value={date}
            onChange={event => setDate(event.currentTarget.value)} required />
        </label>
        <label>Weight unit
          <select value={unit} onChange={event => changeUnit(event.currentTarget.value as WeightUnit)}>
            <option value="lb">Pounds (lb)</option>
            <option value="kg">Kilograms (kg)</option>
          </select>
        </label>
        <NumericControl
          id="weight-entry-weight"
          label={`Weight (${unit})`}
          groupLabel="Weigh-in weight"
          value={weightText}
          min={0.1}
          max={2000}
          step="any"
          required
          invalid={Boolean(error)}
          {...(error ? { describedBy: 'weight-entry-error' } : {})}
          decreaseLabel={`Decrease weight by 1 ${unit}`}
          increaseLabel={`Increase weight by 1 ${unit}`}
          onChange={value => {
            setWeightText(value);
            setWeightKg(parseWeightInput(value, unit));
          }}
          onStep={direction => {
            const next = stepWeightInput(weightKg, unit, direction);
            setWeightKg(next);
            setWeightText(formatWeightInput(next, unit));
          }}
        />
        <label>Notes (optional)
          <textarea rows={3} maxLength={1000} value={notes} onChange={event => setNotes(event.currentTarget.value)} />
        </label>
        <label>Weight Rhythm (optional)
          <select value={rhythmId} onChange={event => setRhythmId(event.currentTarget.value)}>
            <option value="">No linked Rhythm</option>
            {eligibleRhythms.map(rhythm => <option key={rhythm.id} value={rhythm.id}>{rhythm.title}</option>)}
            {rhythmId && !eligibleRhythms.some(rhythm => rhythm.id === rhythmId)
              && <option value={rhythmId}>Unresolved linked Rhythm</option>}
          </select>
        </label>
        {associationError && <p className="weight-form__notice" role="status">{associationError}</p>}
        {error && <p id="weight-entry-error" className="goal-field-error" role="alert">{error}</p>}
        <div className="profile-editor-actions">
          <button type="submit" className="btn mini">{measurement ? 'Save changes' : 'Save weigh-in'}</button>
          <button type="button" className="btn mini ghost" onClick={onClose}>Cancel</button>
        </div>
      </form>
    </MoneyGoalDialog>
  );
}

function WeightChart({
  data,
  today,
  measurements,
  expectedWeightKg
}: {
  data: WeightData;
  today: string;
  measurements: readonly WeightMeasurement[];
  expectedWeightKg: number | null;
}) {
  const goals = weightGoalSettings(data.goals);
  const unit = weightUnit(data.displayUnit);
  const dates = [
    ...(goals ? [goals.startDate, goals.goalDate] : []),
    ...measurements.map(item => item.date),
    ...(expectedWeightKg !== null && goals ? [today] : [])
  ].sort();
  if (!dates.length) {
    return <p className="weight-chart-empty">Set a complete goal or add a valid weigh-in to see the chart.</p>;
  }
  const start = dates[0]!;
  const end = dates.at(-1)!;
  const startNumber = dayNumber(start);
  const endNumber = Math.max(startNumber + 1, dayNumber(end));
  const visibleValues = [
    ...measurements.map(item => weightValueInUnit(item.weightKg, unit)),
    ...(goals ? [weightValueInUnit(goals.startWeightKg, unit), weightValueInUnit(goals.targetWeightKg, unit)] : []),
    ...(expectedWeightKg === null ? [] : [weightValueInUnit(expectedWeightKg, unit)])
  ];
  const low = Math.min(...visibleValues);
  const high = Math.max(...visibleValues);
  const pad = Math.max((high - low) * 0.15, 1);
  const min = low - pad;
  const max = high + pad;
  const x = (date: string) => 56 + (dayNumber(date) - startNumber) / (endNumber - startNumber) * 344;
  const y = (kg: number) => 18 + (max - weightValueInUnit(kg, unit)) / (max - min) * 176;
  const goalPath = goals
    ? `M ${x(goals.startDate)} ${y(goals.startWeightKg)} L ${x(goals.goalDate)} ${y(goals.targetWeightKg)}`
    : null;
  const showExpected = goals && expectedWeightKg !== null;
  return (
    <div className="weight-chart-wrap">
      <svg className="weight-chart" viewBox="0 0 420 240" role="img"
        aria-label={`Weight chart in ${unit}. Dots are recorded weigh-ins. Dashed line is the goal path${showExpected ? ' with an expected-today marker' : ''}.`}>
        {[0, 1, 2, 3].map(index => {
          const value = max - (max - min) * index / 3;
          const py = 18 + 176 * index / 3;
          return <g key={index}><line x1="56" y1={py} x2="400" y2={py} className="weight-chart__grid" />
            <text x="49" y={py + 4} textAnchor="end">{value.toFixed(1)}</text></g>;
        })}
        {goalPath && <path className="weight-chart__goal" d={goalPath}><title>Planned goal path</title></path>}
        {measurements.map(item => (
          <circle key={item.id} className="weight-chart__record" cx={x(item.date)} cy={y(item.weightKg)} r="5">
            <title>{`${formatDate(item.date)}: ${formatWeight(item.weightKg, unit)} ${unit}, recorded`}</title>
          </circle>
        ))}
        {showExpected && <g className="weight-chart__expected">
          <circle cx={x(today)} cy={y(expectedWeightKg!)} r="7" />
          <title>{`${formatDate(today)} expected: ${formatWeight(expectedWeightKg!, unit)} ${unit}; based on the goal path`}</title>
        </g>}
        <text x="56" y="221">{formatAxisDate(start)}</text>
        <text x="400" y="221" textAnchor="end">{formatAxisDate(end)}</text>
      </svg>
      <div className="weight-chart-legend" aria-label="Chart legend">
        <span><i className="weight-chart-legend__record" />Recorded weigh-in</span>
        {goals && <span><i className="weight-chart-legend__goal" />Goal path</span>}
        {showExpected && <span><i className="weight-chart-legend__expected" />Expected today</span>}
        <span className="weight-chart-legend__unit">Values in {unit}</span>
      </div>
    </div>
  );
}

function weightLinkIssues(
  data: WeightData,
  rhythms: readonly RhythmPreview[],
  archived: ReadonlySet<string>,
  today: string,
  completions: readonly DatedRhythmCompletion[]
): string[] {
  const issues: string[] = [];
  const seenCompletionIds = new Set<string>();
  data.weighIns.forEach((value, index) => {
    if (!isWeightMeasurement(value) || !value.rhythmId || !value.completionId) return;
    if (seenCompletionIds.has(value.completionId)) {
      issues.push(`Weigh-in ${index + 1} shares a completion reference; the records were preserved but may not both receive credit.`);
      return;
    }
    seenCompletionIds.add(value.completionId);
    const rhythm = rhythms.find(item => item.id === value.rhythmId);
    const error = weightRhythmOccurrenceError(rhythm, value.date, today, archived);
    if (error) issues.push(`Weigh-in ${value.id} has an unresolved Rhythm link: ${error}`);
    const completion = completions.find(item => item.id === value.completionId);
    if (!completion || completion.rhythmId !== value.rhythmId || completion.effectiveDate !== value.date) {
      issues.push(`Weigh-in ${value.id} has an unresolved completion reference; the record was preserved.`);
    }
  });
  return issues;
}

function formatDate(value: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  return new Intl.DateTimeFormat('en-US', { year: 'numeric', month: 'short', day: 'numeric', timeZone: 'UTC' })
    .format(new Date(`${value}T00:00:00Z`));
}

function formatAxisDate(value: string): string {
  return new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })
    .format(new Date(`${value}T00:00:00Z`));
}

function dayNumber(value: string): number {
  return Math.floor(Date.parse(`${value}T00:00:00Z`) / 86_400_000);
}
