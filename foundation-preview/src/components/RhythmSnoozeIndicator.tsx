import { formatSnoozeResumeLabel, formatSnoozeSummary } from '../domain/rhythm-snooze.ts';
import type { RhythmSnoozePeriod } from '../domain/rhythm-snooze.ts';
import { RhythmSnoozeMoon } from './RhythmSnoozeMoon.tsx';

export function RhythmSnoozeIndicator({
  period,
  className,
  decorative = false
}: {
  period: RhythmSnoozePeriod;
  className?: string;
  decorative?: boolean;
}) {
  const label = formatSnoozeSummary(period);
  return (
    <span
      className={`rhythm-snooze-indicator${className ? ` ${className}` : ''}`}
      {...(decorative
        ? { 'aria-hidden': true }
        : { role: 'status', 'aria-label': label, title: label })}
    >
      <RhythmSnoozeMoon filled />
      <span className="rhythm-snooze-indicator__copy">
        <strong>Snoozed</strong>
        <span>{formatSnoozeResumeLabel(period)}</span>
      </span>
    </span>
  );
}
