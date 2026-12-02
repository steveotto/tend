import { useId, useState } from 'react';
import type { RhythmPreview } from '../domain/preview-data.ts';
import type { RhythmCompletionRecord } from '../domain/rhythm-completion.ts';
import type { RhythmScheduleHistorySegment } from '../domain/rhythm-schedule.ts';
import { isValidDate } from '../domain/money-goals.ts';
import type { SelectRhythmScoreInput } from '../domain/rhythm-scoring.ts';
import { selectRhythmScore } from '../domain/rhythm-scoring.ts';
import { deleteRhythmSeason } from '../domain/rhythm-season-delete.ts';
import { formatRhythmSchedule } from '../domain/rhythm-schedule.ts';
import { rhythmSeasonInclusiveEndDate } from '../domain/rhythm-seasons.ts';
import { MoneyGoalDialog } from './MoneyGoalDialog.tsx';
import { RhythmSeasonImpact } from './RhythmSeasonImpact.tsx';

function formatDate(date: string): string {
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC'
  }).format(new Date(`${date}T12:00:00Z`));
}

export function RhythmSeasonDeleteDialog({
  rhythm,
  season,
  scoringInput,
  records,
  onDelete,
  onClose
}: {
  rhythm: RhythmPreview;
  season: RhythmScheduleHistorySegment;
  scoringInput: SelectRhythmScoreInput;
  records: readonly RhythmCompletionRecord[];
  onDelete: (rhythmId: string, seasonId: string) => string | null;
  onClose: () => void;
}) {
  const titleId = useId();
  const [error, setError] = useState('');
  const scoring = rhythm.scoring!;
  const index = scoring.scheduleHistory.findIndex(entry => entry.id === season.id);
  const previous = scoring.scheduleHistory[index - 1];
  const next = scoring.scheduleHistory[index + 1];
  const endDate = next
    ? rhythmSeasonInclusiveEndDate(scoring.scheduleHistory, index)
    : scoringInput.asOfDate;
  const before = selectRhythmScore(scoringInput);
  const result = rhythm.schedule
    ? deleteRhythmSeason(
      rhythm.id,
      rhythm.schedule,
      scoring,
      season.id,
      records,
      scoringInput.asOfDate
      )
    : undefined;
  const after = result?.valid
    ? selectRhythmScore({
        ...scoringInput,
        schedule: result.schedule,
        scoring: result.scoring
      })
    : undefined;
  const affectedEnd = endDate ?? season.startDate;
  const loggedActivityBeforeOrInSeason = records.filter(record => record.rhythmId === rhythm.id
    && (!isValidDate(record.effectiveDate)
      || record.effectiveDate <= affectedEnd));
  const previousEnd = index > 0
    ? rhythmSeasonInclusiveEndDate(scoring.scheduleHistory, index - 1)
    : undefined;
  const afterEnd = result?.valid && index > 0
    ? rhythmSeasonInclusiveEndDate(result.scoring.scheduleHistory, index - 1) ?? affectedEnd
    : affectedEnd;
  const deletingFirstSeason = index === 0;
  const firstRemainingKnownSeason = result?.valid
    ? result.scoring.scheduleHistory.find(
        (segment): segment is Extract<RhythmScheduleHistorySegment, { kind: 'scheduled' }> =>
          segment.kind === 'scheduled'
      )
    : undefined;

  function confirm() {
    if (!result?.valid) {
      setError(result?.error ?? 'This Season cannot be removed safely.');
      return;
    }
    const saveError = onDelete(rhythm.id, season.id);
    if (saveError) {
      setError(saveError);
      return;
    }
    onClose();
  }

  return (
    <MoneyGoalDialog
      labelledBy={titleId}
      closeLabel="Cancel Season deletion"
      initialFocusId="rhythm-season-delete-confirm"
      stopEscapePropagation
      onClose={onClose}
    >
      <section className="rhythm-season-correction rhythm-season-delete" aria-labelledby={titleId}>
        <h2 id={titleId}>Remove this season?</h2>
        <p className="rhythm-season-correction__range">
          {(season.kind === 'scheduled'
            ? season.name?.trim() || formatRhythmSchedule(season.schedule, 'compact')
            : 'Earlier schedule needs details')} · {formatDate(season.startDate)} – {formatDate(affectedEnd)}
        </p>
        <p className="rhythm-season-correction__warning">
          This removes only this Season. Its dates will no longer be treated as scheduled, later Seasons keep their dates, and all completion records stay saved.
        </p>
        <div className="rhythm-season-correction__transition">
          <p>
            <strong>Before</strong>
            <span>
              {deletingFirstSeason
                ? `${formatDate(season.startDate)} – ${formatDate(affectedEnd)}: ${season.kind === 'scheduled' ? formatRhythmSchedule(season.schedule, 'detailed') : 'Schedule details unavailable'}`
                : `${previous?.kind === 'scheduled' ? `${formatDate(previous.startDate)} – ${formatDate(previousEnd ?? previous.startDate)}: ${formatRhythmSchedule(previous.schedule, 'detailed')}` : 'Earlier schedule needs details'}; ${formatDate(season.startDate)} – ${formatDate(affectedEnd)}: ${season.kind === 'scheduled' ? formatRhythmSchedule(season.schedule, 'detailed') : 'Schedule details unavailable'}`}
            </span>
          </p>
          <p>
            <strong>After</strong>
            <span>
              {deletingFirstSeason
                ? `${firstRemainingKnownSeason
                    ? `${formatRhythmSchedule(firstRemainingKnownSeason.schedule, 'detailed')} starts ${formatDate(firstRemainingKnownSeason.startDate)}`
                    : 'No schedule is known yet'}; tracking starts ${formatDate(result?.valid ? result.scoring.trackingStartDate : scoring.trackingStartDate)}.`
                : `${previous?.kind === 'scheduled' ? formatRhythmSchedule(previous.schedule, 'detailed') : 'Earlier schedule needs details'} ends ${formatDate(afterEnd)}${next ? `; next Season starts ${formatDate(next.startDate)}` : ''}`}
            </span>
          </p>
        </div>
        <p className="rhythm-season-correction__preserved">
          {loggedActivityBeforeOrInSeason.length === 0
            ? 'No logged activity exists in or before this Season. Later logs stay saved.'
            : `${loggedActivityBeforeOrInSeason.length} logged ${loggedActivityBeforeOrInSeason.length === 1 ? 'moment exists' : 'moments exist'} in or before this Season; deletion is blocked.`}
        </p>
        <RhythmSeasonImpact before={before} after={after} />
        {result && !result.valid && <p className="goal-field-error" role="alert">{result.error}</p>}
        {error && <p className="goal-field-error" role="alert">{error}</p>}
        <div className="money-goal-dialog__actions">
          <button id="rhythm-season-delete-confirm" type="button" className="btn mini" onClick={confirm}>
            Delete season
          </button>
          <button type="button" className="btn mini ghost" onClick={onClose}>Cancel</button>
        </div>
      </section>
    </MoneyGoalDialog>
  );
}
