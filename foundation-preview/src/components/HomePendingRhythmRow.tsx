import type { ReactNode } from 'react';

export function HomePendingRhythmRow({
  title,
  ariaLabel,
  expanded,
  panelId,
  onToggle,
  meta,
  trailing,
  snoozed = false,
  className,
  status
}: {
  title: string;
  ariaLabel: string;
  expanded: boolean;
  panelId: string;
  onToggle: () => void;
  meta?: ReactNode;
  trailing?: ReactNode;
  snoozed?: boolean;
  className?: string;
  status?: 'tended' | 'missed' | 'open';
}) {
  return (
    <button
      type="button"
      className={`home-today-plan__row${snoozed ? ' home-today-plan__row--snoozed' : ''}${className ? ` ${className}` : ''}`}
      aria-label={ariaLabel}
      aria-expanded={expanded}
      aria-controls={panelId}
      onClick={onToggle}
    >
      <span
        className={`home-today-plan__status${status ? ` home-today-plan__status--${status}` : ''}`}
        aria-hidden="true"
      >
        {status === 'tended' ? '✓' : status === 'missed' ? '×' : ''}
      </span>
      <span className="home-today-plan__row-copy">
        <span className="home-today-plan__title">{title}</span>
        {meta && <span className="home-today-plan__row-meta">{meta}</span>}
      </span>
      <span className="home-today-plan__row-actions">
        {trailing}
        <span className="home-today-plan__chevron" aria-hidden="true">{expanded ? '⌃' : '›'}</span>
      </span>
    </button>
  );
}
