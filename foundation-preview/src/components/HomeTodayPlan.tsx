import { useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import type { RhythmPreview } from '../domain/preview-data.ts';
import type { TimeBlockSettings } from '../domain/time-blocks.ts';
import { selectTendedRhythmDisplayItems } from '../domain/category-rhythms.ts';
import { RhythmPriorityStar } from './RhythmPriorityStar.tsx';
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
  return <section className="home-today-plan" aria-label="Today's plan" ref={root}>
    <header className="home-today-plan__heading today-plan__title-row">
      <div className="today-plan__title-main"><h2 className="today-plan__heading">Today</h2>{weather}</div>
      {rhythms.length > 0 && <span className="home-today-plan__progress today-plan__title-progress">{tendedCount} of {rhythms.length} tended</span>}
    </header>
    {presentation.featured.map(rhythm => <div className="home-today-plan__featured" key={rhythm.id} data-tended-rhythm-item={rhythm.id}>
      <span className="home-today-plan__tag">{presentation.featuredKind === 'now' ? 'NOW' : 'UP NEXT'} · {presentation.featuredGroup?.title.toUpperCase()}</span>
      {renderCard(rhythm)}
    </div>)}
    {presentation.groups.map(group => <section className="home-today-plan__group" key={group.id} aria-label={group.title}>
      <h3>{group.title.toUpperCase()} {group.category === 'scheduled' && <span>{group.tended} of {group.total}</span>}</h3>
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
            <button type="button" className={'home-today-plan__row' + (completed ? ' home-today-plan__row--tended' : '') + (prioritized ? ' home-today-plan__row--prioritized' : '')}
              data-tended-rhythm-done-button={completed ? rhythm.id : undefined}
              aria-label={rhythm.title + (prioritized ? ', prioritized' : '') + (completed ? ', ' + label : ', ' + (group.range ?? 'Flexible'))}
              aria-expanded={expanded} aria-controls={panelId} onClick={() => toggle(rhythm.id)}>
              <span className="home-today-plan__status" aria-hidden="true">{completed ? '✓' : ''}</span>
              <span className="home-today-plan__title">{rhythm.title}</span>
              {prioritized && <RhythmPriorityStar filled className="home-today-plan__priority" />}
              {early && <span className="home-today-plan__early">EARLY</span>}
              {group.category !== 'scheduled' && !completed
                ? <span className="home-today-plan__flexible">FLEXIBLE</span>
                : <span className="home-today-plan__time">{label}</span>}
              {!completed && <span className="home-today-plan__chevron" aria-hidden="true">{expanded ? '⌃' : '›'}</span>}
            </button>
            {expanded && <div className="home-today-plan__expanded" id={panelId}>{renderCard(rhythm)}</div>}
          </div>;
        })}
      </div>
    </section>)}
  </section>;
}
