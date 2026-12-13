import { useLayoutEffect, useRef, useState } from 'react';
import { formatSnoozeSummary } from '../domain/rhythm-snooze.ts';
import type { RhythmSnoozePeriod } from '../domain/rhythm-snooze.ts';
import { RhythmPriorityStar } from './RhythmPriorityStar.tsx';
import { RhythmSnoozeIndicator } from './RhythmSnoozeIndicator.tsx';

/** Presentation-only: preserve the full accessible title while fitting its visible copy. */
export function HomeTendedRow({ rhythmId, title, prioritized, early, timeLabel, dateTime, expanded, panelId, onToggle, snoozePeriod }: {
  rhythmId: string;
  title: string;
  prioritized: boolean;
  early: boolean;
  timeLabel: string;
  dateTime?: string | undefined;
  expanded: boolean;
  panelId: string;
  onToggle: () => void;
  snoozePeriod?: RhythmSnoozePeriod;
}) {
  const row = useRef<HTMLButtonElement>(null);
  const copy = useRef<HTMLSpanElement>(null);
  const titleElement = useRef<HTMLSpanElement>(null);
  const meta = useRef<HTMLSpanElement>(null);
  const [twoLines, setTwoLines] = useState(false);
  useLayoutEffect(() => {
    function measure() {
      if (!copy.current || !titleElement.current || !meta.current) return;
      const gap = Number.parseFloat(getComputedStyle(copy.current).columnGap) || 0;
      // Always measure the one-row budget, including when the meta is currently below.
      // This avoids oscillating between layouts after the wider title gains room.
      const available = Math.max(0, copy.current.clientWidth - meta.current.offsetWidth - gap);
      const probe = titleElement.current.cloneNode(true) as HTMLSpanElement;
      probe.setAttribute('aria-hidden', 'true');
      Object.assign(probe.style, { position: 'fixed', visibility: 'hidden', width: 'max-content', maxWidth: 'none', minWidth: '0', flex: 'none', overflow: 'visible' });
      copy.current.append(probe);
      const fullTitleWidth = probe.getBoundingClientRect().width;
      probe.remove();
      setTwoLines(fullTitleWidth > 0 && available < fullTitleWidth * .6);
    }
    measure();
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
    if (row.current) observer?.observe(row.current);
    if (meta.current) observer?.observe(meta.current);
    window.addEventListener('resize', measure);
    return () => { observer?.disconnect(); window.removeEventListener('resize', measure); };
  }, [title, timeLabel, early, prioritized]);
  const time = timeLabel.replace(/^Tended\s+/i, '');
  const snoozeLabel = snoozePeriod ? formatSnoozeSummary(snoozePeriod) : undefined;
  return <button ref={row} type="button"
    className={'home-today-plan__row home-today-plan__row--tended' + (twoLines ? ' home-today-plan__row--two-lines' : '') + (snoozePeriod ? ' home-today-plan__row--snoozed' : '')}
    data-tended-rhythm-done-button={rhythmId}
    aria-label={`${title}${prioritized ? ', prioritized' : ''}${snoozeLabel ? `, ${snoozeLabel}` : ''}, ${timeLabel}${early ? ', early' : ''}`}
    aria-expanded={expanded} aria-controls={panelId} onClick={onToggle}>
    <span className="home-today-plan__status" aria-hidden="true">✓</span>
    <span className="home-today-plan__row-copy" ref={copy}>
      <span className="home-today-plan__title" ref={titleElement}>
        {prioritized && <RhythmPriorityStar filled className="home-today-plan__priority" />}{title}
        {snoozePeriod && (
          <RhythmSnoozeIndicator
            period={snoozePeriod}
            className="home-today-plan__snooze-label"
            decorative
          />
        )}
      </span>
      <span className="home-today-plan__meta" ref={meta}>
        {early && <span className="home-today-plan__early">EARLY</span>}
        <time className="home-today-plan__time" dateTime={dateTime}>{time}</time>
      </span>
    </span>
  </button>;
}
