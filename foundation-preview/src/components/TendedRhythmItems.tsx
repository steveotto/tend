import type { FocusEvent, ReactNode } from 'react';
import type { RhythmPreview } from '../domain/preview-data.ts';
import { localDateInTimeZone } from '../domain/rhythm-occurrences.ts';
import { isRhythmPriorityActiveOnDate } from '../domain/rhythm-priority.ts';
import { activeRhythmSnooze, formatSnoozeSummary } from '../domain/rhythm-snooze.ts';
import { RhythmPriorityStar } from './RhythmPriorityStar.tsx';
import { RhythmSnoozeIndicator } from './RhythmSnoozeIndicator.tsx';
import {
  selectTendedRhythmSectionOrder,
  type TendedRhythmDisplayItem
} from '../domain/category-rhythms.ts';

type Props = {
  rhythms: readonly RhythmPreview[];
  tendedRhythmIds: ReadonlySet<string>;
  displayItems: readonly TendedRhythmDisplayItem[];
  expandedRhythmIds: ReadonlySet<string>;
  statusInstant?: Date;
  onToggleRhythm: (rhythmId: string) => void;
  itemProps: (rhythmId: string) => {
    className: string;
    'data-tended-rhythm-item': string;
    inert: boolean;
    onFocusCapture: (event: FocusEvent<HTMLDivElement>) => void;
    onBlurCapture: (event: FocusEvent<HTMLDivElement>) => void;
  };
  className: string;
  renderRhythmCard: (rhythm: RhythmPreview) => ReactNode;
  renderExpandedRhythm: (item: TendedRhythmDisplayItem) => ReactNode;
};

export function TendedRhythmItems({
  rhythms,
  tendedRhythmIds,
  displayItems,
  expandedRhythmIds,
  statusInstant = new Date(),
  onToggleRhythm,
  itemProps,
  className,
  renderRhythmCard,
  renderExpandedRhythm
}: Props) {
  if (rhythms.length === 0) return null;
  const displayItemsByRhythmId = new Map(displayItems.map(item => [item.rhythm.id, item]));
  const orderedRhythms = selectTendedRhythmSectionOrder(
    rhythms,
    tendedRhythmIds,
    displayItems
  );

  return (
    <div className={className}>
      {orderedRhythms.map(rhythm => {
        const props = itemProps(rhythm.id);
        const item = displayItemsByRhythmId.get(rhythm.id);
        if (!tendedRhythmIds.has(rhythm.id)) {
          return (
            <div key={rhythm.id} {...props}>
              {renderRhythmCard(rhythm)}
            </div>
          );
        }
        if (!item) throw new Error(`Missing tended display item for Rhythm ${rhythm.id}.`);
        const expanded = expandedRhythmIds.has(rhythm.id);
        const timeZone = rhythm.scoring?.timeZone
          ?? rhythm.createdTimeZone
          ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
        const priorityDate = item.dateTime
          ? localDateInTimeZone(new Date(item.dateTime), timeZone)
          : localDateInTimeZone(statusInstant, timeZone);
        const prioritized = isRhythmPriorityActiveOnDate(rhythm.priority, priorityDate);
        const snooze = activeRhythmSnooze(rhythm.snoozePeriods, statusInstant);
        const snoozeLabel = snooze ? formatSnoozeSummary(snooze) : null;
        return (
          <div key={rhythm.id} {...props}>
            <div className="tended-rhythm-done-row__item">
              <button
                type="button"
                className={`tended-rhythm-done-row${item.carriesOver
                  ? ' tended-rhythm-done-row--carry-over'
                  : ''}${prioritized ? ' tended-rhythm-done-row--prioritized' : ''}${snooze ? ' tended-rhythm-done-row--snoozed' : ''}`}
                data-tended-rhythm-done-button={item.rhythm.id}
                aria-expanded={expanded}
                aria-label={`${item.rhythm.title}${prioritized ? ', prioritized' : ''}${snoozeLabel ? `, ${snoozeLabel}` : ''}, ${item.timeLabel}`}
                onClick={() => onToggleRhythm(item.rhythm.id)}
              >
                <span className="tended-rhythm-done-row__check" aria-hidden="true">✓</span>
                <span className="tended-rhythm-done-row__title">{item.rhythm.title}</span>
                {prioritized && <RhythmPriorityStar filled className="tended-rhythm-done-row__priority" />}
                {snooze && (
                  <RhythmSnoozeIndicator
                    period={snooze}
                    className="home-today-plan__snooze-label"
                    decorative
                  />
                )}
                {item.dateTime
                  ? <time className="tended-rhythm-done-row__time" dateTime={item.dateTime}>{item.timeLabel}</time>
                  : <span className="tended-rhythm-done-row__time">{item.timeLabel}</span>}
              </button>
              {expanded && (
                <div className="tended-rhythm-done-row__expanded">
                  {renderExpandedRhythm(item)}
                </div>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}
