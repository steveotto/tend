import { HomeTodayPlan } from './HomeTodayPlan.tsx';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { MouseEvent } from 'react';
import {
  type FoundationPreview,
  type PersonId,
  type PersonPickerGroup,
  type PersonPreview,
  type RhythmPreview
} from '../domain/preview-data.ts';
import type { FriendshipData } from '../domain/friendships.ts';
import type { PersonDetails } from '../domain/person-details.ts';
import type { PersonSpark, PersonSparkDraft } from '../domain/person-sparks.ts';
import { activePersonSparkCompletion } from '../domain/person-sparks.ts';
import {
  selectHomePersonSparks,
  selectPersonSparksByStatus,
  selectSparksVisibleToPeopleOrLinkedToPlans,
  selectSparkVisiblePeople
} from '../domain/home-sparks.ts';
import type { PrayerRequestPreview } from '../domain/prayer-session.ts';
import { isEditableRhythmId } from '../domain/rhythm-editor.ts';
import type { RhythmScoreResult } from '../domain/rhythm-scoring.ts';
import { isRhythmEligibleForToday } from '../domain/category-rhythms.ts';
import { AreaIcon } from './AreaIcon.tsx';
import { CategoryHealthBadge, OverallHealthValue, ScoreMeter } from './Cards.tsx';
import type { Destination } from './AppNavigation.tsx';
import { RhythmDetailsDialog } from './RhythmDetailsDialog.tsx';
import type { TodayViewId } from '../domain/today-plan.ts';
import { TodayWeather } from './TodayWeather.tsx';
import type { TodayWeatherController } from './useTodayWeather.ts';
import { useTimeBlockSettings } from './TimeBlocksContext.tsx';
import { selectTendedRhythmDisplayIds } from '../domain/category-rhythms.ts';
import { formatScore } from '../domain/score-display.ts';
import { aggregateCategoryHealthScores } from '../domain/category-scoring.ts';
import { TodayPrayerModule } from './TodayPrayerModule.tsx';
import type { PrayerDataStatus } from './TodayPrayerModule.tsx';
import type { CalendarSource } from '../domain/calendar-sources.ts';
import { CalendarAgendaSection } from './CalendarAgendaSection.tsx';
import {
  useAvailableCategories,
  useAvailablePersonGroups,
  useCategoryAvailability,
  usePrayerEnabled
} from './CategoryAvailabilityContext.tsx';
import { PersonSparkCard } from './PersonSparkCard.tsx';
import { PersonSparkEditorDialog } from './PersonSparkEditorDialog.tsx';
import { SparksDialog } from './SparksDialog.tsx';
import type { PlanningPlan } from '../domain/planning.ts';
import { formatPlanningDateRange, planningPlanForOccurrence } from '../domain/planning.ts';
import type { SurveyAheadSelection } from '../domain/survey-ahead.ts';

type TodayViewProps = {
  people?: readonly PersonPreview[];
  peopleGroups?: readonly PersonPickerGroup[];
  personDetails?: readonly PersonDetails[];
  personSparks?: readonly PersonSpark[];
  planningPlans?: readonly PlanningPlan[];
  planningSelection?: SurveyAheadSelection;
  friendships?: FriendshipData;
  greeting: string;
  evaluationInstant: Date;
  localDate: string;
  view: TodayViewId;
  onViewChange: (view: TodayViewId) => void;
  weatherController: TodayWeatherController;
  completedRhythms: ReadonlySet<string>;
  undoableRhythms: ReadonlySet<string>;
  satisfiedRhythmIds?: ReadonlySet<string>;
  tendedRhythmIds?: ReadonlySet<string>;
  initializing?: boolean;
  rhythms: readonly RhythmPreview[];
  rhythmScores: ReadonlyMap<string, RhythmScoreResult>;
  prayerDataStatus?: PrayerDataStatus;
  prayerDataError?: string;
  prayerRequests: readonly PrayerRequestPreview[];
  onPrayForRequest: (requestId: string, expectedUpdatedAt: string, actorId: PersonId) => string | null;
  categoryHealthScores: ReadonlyMap<string, number | null>;
  onNavigate: (destination: Destination) => void;
  onOpenSettings?: () => void;
  onOpenCalendarSetup?: () => void;
  onPersonSelect: (personId: PersonId) => void;
  onCreateSpark?: (ownerId: PersonId, draft: PersonSparkDraft) => string | null;
  onUpdateSpark?: (sparkId: string, draft: PersonSparkDraft) => string | null;
  onArchiveSpark?: (sparkId: string, archived: boolean) => string | null;
  onDeleteSpark?: (sparkId: string, viewerId: PersonId) => string | null;
  onUndoSpark?: (sparkId: string) => string | null;
  onDeletePlanningStep?: (planId: string) => string | null;
  onCompleteSpark?: (
    spark: PersonSpark,
    opener: HTMLButtonElement,
    returnFocus: HTMLElement | null
  ) => void;
  onCompletePlanningSpark?: (sparkId: string) => string | null;
  onViewPlanningPlan?: (planId: string) => void;
  requestedPlanningSparkId?: string | null;
  onRequestedPlanningSparkHandled?: () => void;
  onOpenSparkPerson?: (personId: PersonId, returnFocus: HTMLElement | null) => void;
  foundations: readonly FoundationPreview[];
  onOpenFoundation: (foundationId: string, openerId: string) => void;
  onHistory: (id: string, event: MouseEvent<HTMLButtonElement>) => void;
  onTend: (id: string, event: MouseEvent<HTMLButtonElement>) => void;
  onEditRhythm: (rhythm: RhythmPreview, event: MouseEvent<HTMLButtonElement>) => void;
  onUndo: (id: string) => void;
  calendarSources?: readonly CalendarSource[];
  localTimeZone?: string;
  calendarReaderEnabled?: boolean;
  showCalendarOnToday?: boolean;
  calendarContextKey?: string;
  onCalendarEventsChange?: (events: readonly import('../domain/calendar-events.ts').CalendarEvent[]) => void;
};

export function TodayView({
  people = [],
  peopleGroups = [],
  personDetails = [],
  personSparks = [],
  planningPlans = [],
  planningSelection,
  friendships,
  greeting,
  evaluationInstant,
  localDate,
  weatherController,
  completedRhythms,
  undoableRhythms,
  satisfiedRhythmIds = new Set(),
  tendedRhythmIds: savedTendedRhythmIds,
  initializing = false,
  rhythms,
  rhythmScores,
  prayerDataStatus = 'ready',
  prayerDataError,
  prayerRequests,
  onPrayForRequest,
  categoryHealthScores,
  foundations,
  onOpenFoundation,
  onNavigate,
  onOpenSettings = () => onNavigate('more'),
  onOpenCalendarSetup,
  onPersonSelect,
  onCreateSpark,
  onUpdateSpark,
  onArchiveSpark,
  onDeleteSpark,
  onUndoSpark,
  onDeletePlanningStep,
  onCompleteSpark,
  onCompletePlanningSpark,
  onViewPlanningPlan,
  requestedPlanningSparkId,
  onRequestedPlanningSparkHandled,
  onOpenSparkPerson,
  onHistory,
  onTend,
  onEditRhythm,
  onUndo,
  calendarSources = [],
  localTimeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
  calendarReaderEnabled = false,
  showCalendarOnToday = true,
  calendarContextKey,
  onCalendarEventsChange,
}: TodayViewProps) {
  const tendedRhythmIds = savedTendedRhythmIds
    ?? selectTendedRhythmDisplayIds(completedRhythms, satisfiedRhythmIds);
  const availableCategories = useAvailableCategories();
  const categoryPreferences = useCategoryAvailability();
  const availablePeopleGroups = useAvailablePersonGroups(peopleGroups);
  const prayerEnabled = usePrayerEnabled();
  const timeBlocks = useTimeBlockSettings();
  const [sparksDialog, setSparksDialog] = useState<{
    key: number;
    initialSparkId?: string;
    startWithAdd?: boolean;
  } | null>(null);
  const [sparkEditor, setSparkEditor] = useState<{
    key: number;
    spark: PersonSpark | null;
  } | null>(null);
  const sparksDialogSequence = useRef(0);
  const sparkEditorSequence = useRef(0);
  const sparksDialogOpener = useRef<HTMLElement | null>(null);
  const sparkEditorOpener = useRef<HTMLElement | null>(null);
  const sparkPeople = useMemo(
    () => selectSparkVisiblePeople(people, availablePeopleGroups, categoryPreferences),
    [people, availablePeopleGroups, categoryPreferences]
  );
  const planningSparkPlans = useMemo(
    () => {
      const bySparkId = new Map<string, PlanningPlan>();
      for (const plan of planningPlans) {
        if (plan.linkedSparkId) bySparkId.set(plan.linkedSparkId, plan);
      }
      return bySparkId;
    },
    [planningPlans]
  );
  const planningSparks = useMemo(
    () => personSparks.filter(spark => planningSparkPlans.has(spark.id)),
    [personSparks, planningSparkPlans]
  );
  const planningSparkIds = useMemo(
    () => new Set(planningSparkPlans.keys()),
    [planningSparkPlans]
  );
  const sparkViewPeople = useMemo(() => {
    const visible = new Map(sparkPeople.map(person => [person.id, person]));
    for (const spark of planningSparks) {
      const owner = people.find(person => person.id === spark.ownerId);
      if (owner) visible.set(owner.id, owner);
    }
    return [...visible.values()];
  }, [people, planningSparks, sparkPeople]);
  const visibleSparks = useMemo(
    () => selectSparksVisibleToPeopleOrLinkedToPlans(
      personSparks,
      sparkPeople,
      planningSparkIds
    ),
    [personSparks, sparkPeople, planningSparkIds]
  );
  const homeSparks = useMemo(
    () => selectHomePersonSparks(visibleSparks, localDate),
    [visibleSparks, localDate]
  );
  const activeVisibleSparks = useMemo(
    () => selectPersonSparksByStatus(visibleSparks, 'active'),
    [visibleSparks]
  );
  const sparkActions = onCreateSpark && onUpdateSpark && onArchiveSpark
    && onDeleteSpark && onUndoSpark && onCompleteSpark
    ? {
        create: onCreateSpark,
        update: onUpdateSpark,
        archive: onArchiveSpark,
        delete: onDeleteSpark,
        undo: onUndoSpark,
        complete: onCompleteSpark
      }
    : null;

  useEffect(() => {
    if (!requestedPlanningSparkId) return;
    if (visibleSparks.some(spark => spark.id === requestedPlanningSparkId)) {
      sparksDialogOpener.current = null;
      setSparksDialog({
        key: ++sparksDialogSequence.current,
        initialSparkId: requestedPlanningSparkId
      });
    }
    onRequestedPlanningSparkHandled?.();
  }, [requestedPlanningSparkId, visibleSparks, onRequestedPlanningSparkHandled]);

  function openSparksDialog(
    opener: HTMLElement,
    request: { initialSparkId?: string; startWithAdd?: boolean } = {}
  ) {
    sparksDialogOpener.current = opener;
    setSparksDialog({ key: ++sparksDialogSequence.current, ...request });
  }
  function openSparkEditor(opener: HTMLElement, spark: PersonSpark | null = null) {
    sparkEditorOpener.current = opener;
    setSparkEditor({ key: ++sparkEditorSequence.current, spark });
  }
  const eligibleRhythms = useMemo(
    () => rhythms.filter(rhythm => isRhythmEligibleForToday(rhythm, localDate)),
    [rhythms, localDate]
  );
  const overallHealth = aggregateCategoryHealthScores(
    availableCategories.map(area => categoryHealthScores.get(area.id) ?? null)
  );
  const overallHealthLabel = availableCategories.length === 0
    ? 'Overall Health unavailable'
    : overallHealth.health === null
    ? 'Overall health: Not enough data'
    : `Overall health score ${formatScore(overallHealth.health)} out of 100`;
  return (
    <main className="home-dashboard" data-scoring-feedback-view="today">
      <div className="sectiontitle dashboard-greeting">
        <h2>{greeting}</h2>
      </div>

      <section className="card overall-card" aria-label="Overall health summary">
        <div className="dashboard-overall-heading">
          <h3>Overall health</h3>
          <OverallHealthValue score={overallHealth.health} presentation="plain" />
        </div>
        <ScoreMeter
          label={overallHealthLabel}
          score={overallHealth.health}
          markerPlacement="below"
        />
        <nav className="menu-grid today-category-menu" aria-label="Today categories">
          {availableCategories.length === 0
            ? (
              <div className="category-empty-state">
                <p>All categories are turned off. Your saved data is still here.</p>
                <button type="button" className="btn mini ghost" onClick={onOpenSettings}>
                  Open Settings
                </button>
              </div>
            )
            : availableCategories.map(area => {
              const score = categoryHealthScores.get(area.id) ?? null;
              return (
                <button
                  className="menu-area"
                  key={area.id}
                  type="button"
                  aria-description={score === null
                    ? `${area.label} health score unavailable`
                    : `${area.label} health score ${formatScore(score)} out of 100`}
                  onClick={() => onNavigate(area.id)}
                >
                  <span className="menu-area-icon" aria-hidden="true">
                    <AreaIcon id={area.id} variant="today-summary" />
                  </span>
                  <span className="ma-name">{area.label}</span>
                  <CategoryHealthBadge score={score} appearance="rounded" />
                </button>
              );
            })}
        </nav>
      </section>

      <HomeTodayPlan
        rhythms={eligibleRhythms}
        tendedIds={tendedRhythmIds}
        instant={evaluationInstant}
        localDate={localDate}
        settings={timeBlocks}
        weather={weatherController.city && weatherController.weather.status === 'ready' ? <TodayWeather
          report={weatherController.weather.report} localDate={localDate} time={null}
          containerClassName="today-plan__title-weather" compact /> : null}
        renderCard={(rhythm, options) => (
          <RhythmDetailsDialog
            rhythm={rhythm}
            evaluationInstant={evaluationInstant}
            inline
            suppressHeaderTitleStatus={options?.suppressHeaderTitleStatus ?? false}
            undoPlacement="actions"
            headingId={`today-rhythm-${rhythm.id}-title`}
            people={people}
            foundations={foundations}
            relatedRhythms={rhythms}
            onPersonSelect={onPersonSelect}
            onOpenFoundation={onOpenFoundation}
            onOpenCategory={categoryId => onNavigate(categoryId)}
            completed={tendedRhythmIds.has(rhythm.id)}
            rhythmScores={rhythmScores}
            onTend={event => onTend(rhythm.id, event)}
            {...(rhythm.categoryIds?.includes('health') && rhythm.healthLogCapability !== 'none'
              ? {
                  completionActionLabel: 'Log',
                  completionActionAccessibleLabel: rhythm.healthLogCapability === 'cardio'
                    ? 'Log run'
                    : rhythm.healthLogCapability === 'weight' ? 'Log weigh-in' : 'Log workout',
                  completedActionLabel: rhythm.healthLogCapability === 'weight' ? 'Weighed in' : 'Logged'
                }
              : {})}
            onHistory={event => onHistory(rhythm.id, event)}
            {...(isEditableRhythmId(rhythm.id)
              ? { onEdit: event => onEditRhythm(rhythm, event) }
              : {})}
            {...(undoableRhythms.has(rhythm.id)
              && (!rhythm.healthLogCapability || rhythm.healthLogCapability === 'none')
              ? { onUndo: () => onUndo(rhythm.id) }
              : {})}
            onClose={() => undefined}
          />
        )}
      />

      {sparkActions && friendships && (sparkViewPeople.length > 0 || planningSparks.length > 0) && (
        <section className="today-sparks-section" aria-labelledby="today-sparks-heading">
          <header className="today-sparks-section__heading">
            <div>
              <h2 id="today-sparks-heading">Sparks</h2>
            </div>
            {visibleSparks.length > 0 && (
              <button
                type="button"
                className="today-sparks-section__view-all"
                onClick={event => openSparksDialog(event.currentTarget)}
              >
                View all
              </button>
            )}
          </header>
          {homeSparks.length > 0 ? (
            <ul className="person-spark-list today-sparks-section__list">
              {homeSparks.map(spark => {
                const associatedPeople = [spark.ownerId, ...spark.sharedWith]
                  .map(id => sparkViewPeople.find(person => person.id === id))
                  .filter((person): person is PersonPreview => person !== undefined);
                const completion = activePersonSparkCompletion(spark);
                const linkedConnection = completion?.connectionId
                  ? friendships.connections.find(connection => connection.id === completion.connectionId)
                  : undefined;
                const plan = planningSparkPlans.get(spark.id);
                const sourceItem = plan && planningSelection
                  ? [
                      ...planningSelection.priorities,
                      ...planningSelection.thisWeek,
                      ...planningSelection.timeToPlan,
                      ...planningSelection.laterThisYear
                    ].find(item => planningPlanForOccurrence(item, planningPlans)?.id === plan.id)
                  : undefined;
                const sourceRhythm = plan?.sourceKind === 'rhythm'
                  ? rhythms.find(rhythm => rhythm.id === plan.sourceId)
                  : undefined;
                return (
                  <li
                    key={spark.id}
                    className="person-spark-list__item"
                    data-person-spark-id={spark.id}
                  >
                    <PersonSparkCard
                      spark={spark}
                      associatedPeople={associatedPeople}
                      {...(linkedConnection ? { linkedConnection } : {})}
                      today={localDate}
                      {...(plan ? {
                        planningStep: {
                          sourceName: sourceItem?.title ?? sourceRhythm?.title ?? 'Saved moment',
                          eventDateLabel: formatPlanningDateRange(
                            sourceItem?.date ?? plan.occurrenceDate,
                            sourceItem?.endDate
                          ),
                          onViewPlan: () => onViewPlanningPlan?.(plan.id),
                          ...(onDeletePlanningStep
                            ? { onDeleteStep: () => onDeletePlanningStep(plan.id) }
                            : {}),
                          ...(onUndoSpark
                            ? { onUndo: () => onUndoSpark(spark.id) }
                            : {})
                        }
                      } : {})}
                      onComplete={(item, opener) => plan
                        ? onCompletePlanningSpark?.(item.id) ?? 'This planning step could not be completed.'
                        : onCompleteSpark?.(item, opener, opener)}
                      onEdit={(item, opener) => openSparkEditor(opener, item)}
                      onPersonSelect={onPersonSelect}
                    />
                  </li>
                );
              })}
            </ul>
          ) : activeVisibleSparks.length > 0 ? (
            <div className="today-sparks-section__empty" role="status">
              <p>Your next Sparks are saved for later.</p>
            </div>
          ) : (
            <div className="today-sparks-section__empty" role="status">
              <p>Save an idea for connecting.</p>
              <button
                type="button"
                className="person-spark-panel__add"
                onClick={event => openSparkEditor(event.currentTarget)}
              >
                + Add Spark
              </button>
            </div>
          )}
        </section>
      )}

      {sparksDialog && sparkActions && friendships && sparkViewPeople.length > 0 && (
        <SparksDialog
          key={sparksDialog.key}
          people={sparkViewPeople}
          peopleGroups={peopleGroups}
          sparks={visibleSparks}
          friendships={friendships}
          today={localDate}
          {...(sparksDialog.initialSparkId ? { initialSparkId: sparksDialog.initialSparkId } : {})}
          {...(sparksDialog.startWithAdd ? { startWithAdd: true } : {})}
          onCreate={sparkActions.create}
          onUpdate={sparkActions.update}
          onArchive={sparkActions.archive}
          onDelete={sparkActions.delete}
          onUndo={sparkActions.undo}
          onComplete={(spark, opener) => {
            const returnFocus = sparksDialogOpener.current;
            setSparksDialog(null);
            sparkActions.complete(spark, opener, returnFocus);
          }}
          onPersonSelect={personId => {
            const returnFocus = sparksDialogOpener.current;
            setSparksDialog(null);
            if (onOpenSparkPerson) onOpenSparkPerson(personId, returnFocus);
            else onPersonSelect(personId);
          }}
          onClose={() => setSparksDialog(null)}
        />
      )}

      {sparkEditor && sparkActions && friendships && sparkViewPeople.length > 0 && (
        <PersonSparkEditorDialog
          key={sparkEditor.key}
          spark={sparkEditor.spark}
          {...(sparkEditor.spark ? { initialOwnerId: sparkEditor.spark.ownerId } : {})}
          viewerId={sparkEditor.spark?.ownerId ?? sparkViewPeople[0]!.id}
          people={sparkViewPeople}
          peopleGroups={peopleGroups}
          friendships={friendships}
          onCreate={sparkActions.create}
          onUpdate={sparkActions.update}
          onArchive={sparkActions.archive}
          onDelete={sparkActions.delete}
          onUndo={sparkActions.undo}
          onClose={() => {
            const returnFocus = sparkEditorOpener.current;
            setSparkEditor(null);
            window.requestAnimationFrame(() => {
              if (returnFocus?.isConnected) returnFocus.focus({ preventScroll: true });
            });
          }}
        />
      )}

      <TodayPrayerModule
        people={people}
        peopleGroups={peopleGroups}
        requests={prayerRequests}
        dataStatus={prayerDataStatus}
        {...(prayerDataError ? { dataError: prayerDataError } : {})}
        enabled={prayerEnabled}
        onPray={onPrayForRequest}
      />

      <CalendarAgendaSection
        key={calendarContextKey}
        sources={calendarSources}
        timeZone={localTimeZone}
        readerEnabled={calendarReaderEnabled}
        showCalendarEvents={showCalendarOnToday}
        sourcesLoading={initializing}
        people={people}
        personDetails={personDetails}
        peopleGroups={peopleGroups}
        onPersonSelect={onPersonSelect}
        {...(onOpenCalendarSetup ? { onOpenSetup: onOpenCalendarSetup } : {})}
        {...(onCalendarEventsChange ? { onEventsChange: onCalendarEventsChange } : {})}
      />
    </main>
  );
}
