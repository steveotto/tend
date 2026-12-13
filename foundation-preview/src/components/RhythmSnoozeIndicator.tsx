import { formatSnoozeSummary } from '../domain/rhythm-snooze.ts';
import type { RhythmSnoozePeriod } from '../domain/rhythm-snooze.ts';

export function RhythmSnoozeIndicator({ period }: { period: RhythmSnoozePeriod }) {
  const label = formatSnoozeSummary(period);
  return (
    <span className="rhythm-snooze-indicator" aria-label={label} title={label}>
      <span className="rhythm-snooze-indicator__icon" aria-hidden="true">Zzz</span>
      <span>{label}</span>
    </span>
  );
}
