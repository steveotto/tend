import { useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import type { RhythmPreview } from '../domain/preview-data.ts';
import type { TimeBlockSettings } from '../domain/time-blocks.ts';
import { selectTendedRhythmDisplayItems } from '../domain/category-rhythms.ts';
import { HomeTendedRow } from './HomeTendedRow.tsx';
import { isRhythmPriorityActiveOnDate } from '../domain/rhythm-priority.ts';
import { localDateInTimeZone } from '../domain/rhythm-occurrences.ts';
import { selectHomeTodayPresentation } from '../domain/home-today-presentation.ts';

export function HomeTodayPlan({ rhythms, tendedIds, instant, localDate, settings, weather, renderCard }: {
  rhythms: readonly RhythmPreview[];
  tendedIds: ReadonlySet<string>;
  instant: Date;
  localDate: string;
  settings: TimeBlockSettings;
  weather?: ReactNode;
  renderCard: (rhythm: RhythmPreview) => ReactNode;
}) {
  const presentation = selectHomeTodayPresentation(rhythms, tendedIds, instant, settings);
  const [scheduleView, setScheduleView] = useState<'now' | 'full'>('now');
  const [expandedIds, setExpandedIds] = useState<ReadonlySet<string>>(() => new Set());
  const previousTended = useRef(tendedIds);
  const root = useRef<HTMLElement>(null);
  const id = useId();
  const displayItems = useMemo(() => new Map(selectTendedRhythmDisplayItems(rhythms, tendedIds, localDate)
    .map(item => [item.rhythm.id, item])), [rhythms, tendedIds, localDate]);
  useLayoutEffect(() => {
    const newlyTended = [...tendedIds].filter(value => !previousTended.current.has(value));
    const newlyUntended = [...previousTended.current].filter(value => !tendedIds.has(value));
    previousTended.current = tendedIds;
    if (newlyUntended.length > 0) {
      const tendButton = [...(root.current?.querySelectorAll<HTMLButtonElement>('[data-rhythm-tend-button]') ?? [])]
        .find(element => newlyUntended.includes(element.dataset.rhythmTendButton ?? ''));
      tendButton?.focus({ preventScroll: true });
    }
    if (newlyTended.length === 0) return;
    setExpandedIds(current => new Set([...current].filter(value => !newlyTended.includes(value))));
    const button = [...(root.current?.querySelectorAll<HTMLButtonElement>('[data-tended-rhythm-done-button]') ?? [])]
      .find(element => newlyTended.includes(element.dataset.tendedRhythmDoneButton ?? ''));
    button?.focus({ preventScroll: true });
  }, [tendedIds]);
  function toggle(rhythmId: string) {
    setExpandedIds(current => { const next = new Set(current); if (!next.delete(rhythmId)) next.add(rhythmId); return next; });
  }
  const tendedCount = rhythms.filter(rhythm => tendedIds.has(rhythm.id)).length;
  const untendedCount = rhythms.length - tendedCount;
  const allTended = rhythms.length > 0 && untendedCount === 0;
  const emptySchedule = rhythms.length === 0;
  const nothingElseScheduled = !emptySchedule && !allTended && presentation.featured.length === 0 && untendedCount > 0;
  const upcomingFeatured = presentation.featuredKind === 'next' && presentation.featured.length > 0;

  function renderGroups(groups: typeof presentation.groups) {
    return groups.map(group => (
      <section className="home-today-plan__group" key={group.id} aria-label={group.title}>
        <h3><span className="home-today-plan__group-name">{group.title.toUpperCase()}</span> {group.category === 'scheduled' && <span className="home-today-plan__group-counter">{group.tended} of {group.total}</span>}</h3>
        <div className="home-today-plan__rows">
          {group.rhythms.map(rhythm => {
            const completed = tendedIds.has(rhythm.id);
            const expanded = expandedIds.has(rhythm.id);
            const item = displayItems.get(rhythm.id);
            const completion = [...(rhythm.completionHistory ?? [])].filter(record => record.effectiveDate === localDate)
              .sort((a, b) => (a.completedAt ?? '').localeCompare(b.completedAt ?? '')).at(-1);
            const block = settings.blocks.find(candidate => candidate.id === group.id);
            const early = Boolean(completed && block && completion?.localTime && completion.localTime < block.start);
            const priorityDate = localDateInTimeZone(item?.dateTime ? new Date(item.dateTime) : instant,
              rhythm.scoring?.timeZone ?? rhythm.createdTimeZone ?? Intl.DateTimeFormat().resolvedOptions().timeZone);
            const prioritized = completed && isRhythmPriorityActiveOnDate(rhythm.priority, priorityDate);
            const label = completed ? item?.timeLabel ?? 'Tended today' : group.range;
            const panelId = id + '-' + rhythm.id;
            return <div className="home-today-plan__item" key={rhythm.id} data-tended-rhythm-item={rhythm.id}>
              {completed ? <HomeTendedRow rhythmId={rhythm.id} title={rhythm.title} prioritized={prioritized}
                early={early} timeLabel={label ?? 'Tended today'} dateTime={item?.dateTime}
                expanded={expanded} panelId={panelId} onToggle={() => toggle(rhythm.id)} /> : (
                <button type="button" className="home-today-plan__row"
                  aria-label={rhythm.title + (group.category === 'scheduled' ? '' : ', Flexible')}
                  aria-expanded={expanded} aria-controls={panelId} onClick={() => toggle(rhythm.id)}>
                  <span className="home-today-plan__status" aria-hidden="true" />
                  <span className="home-today-plan__title">{rhythm.title}</span>
                  {group.category !== 'scheduled' && (
                    <span className="home-today-plan__flexible">FLEXIBLE</span>
                  )}
                  <span className="home-today-plan__chevron" aria-hidden="true">{expanded ? '⌃' : '›'}</span>
                </button>
              )}
              {expanded && <div className="home-today-plan__expanded" id={panelId}>{renderCard(rhythm)}</div>}
            </div>;
          })}
        </div>
      </section>
    ));
  }
  return <section className="home-today-plan" aria-label="Today's plan" ref={root}>
    <header className="home-today-plan__heading today-plan__title-row">
      <div className="today-plan__title-main"><h2 className="today-plan__heading">Today</h2>{weather}</div>
      {rhythms.length > 0 && <span className="home-today-plan__progress today-plan__title-progress">{tendedCount} of {rhythms.length} tended</span>}
    </header>
    <div className="home-today-plan__view-switch" role="group" aria-label="Today schedule view">
      <button type="button" aria-pressed={scheduleView === 'now'} onClick={() => setScheduleView('now')}>Now</button>
      <button type="button" aria-pressed={scheduleView === 'full'} onClick={() => setScheduleView('full')}>Full day</button>
    </div>
    {emptySchedule ? (
      <p className="home-today-plan__empty" role="status">No Rhythms scheduled today.</p>
    ) : allTended ? (
      <p className="home-today-plan__empty" role="status">You’re all set for today.</p>
    ) : upcomingFeatured ? (
      <>
        <p className="home-today-plan__empty" role="status">Nothing due now</p>
        {presentation.featured.map(rhythm => <div className="home-today-plan__featured" key={rhythm.id} data-tended-rhythm-item={rhythm.id}>
          <span className="home-today-plan__tag">UP NEXT · {presentation.featuredGroup?.title.toUpperCase()}</span>
          {renderCard(rhythm)}
        </div>)}
      </>
    ) : presentation.featured.length > 0 ? (
      presentation.featured.map(rhythm => <div className="home-today-plan__featured" key={rhythm.id} data-tended-rhythm-item={rhythm.id}>
        <span className="home-today-plan__tag">NOW · {presentation.featuredGroup?.title.toUpperCase()}</span>
        {renderCard(rhythm)}
      </div>)
    ) : nothingElseScheduled ? (
      <div className="home-today-plan__empty-action">
        <p className="home-today-plan__empty" role="status">Nothing else scheduled</p>
        <button type="button" className="btn mini ghost" onClick={() => setScheduleView('full')}>View full day</button>
      </div>
    ) : null}
    {scheduleView === 'full' && renderGroups(presentation.groups)}
  </section>;
}
