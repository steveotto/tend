import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { RhythmPreview } from '../src/domain/preview-data.ts';
import { todayRhythms } from '../src/domain/preview-data.ts';
import { createDefaultTimeBlockSettings } from '../src/domain/time-blocks.ts';
import { HomeTodayPlan } from '../src/components/HomeTodayPlan.tsx';
import { RhythmDetailsDialog } from '../src/components/RhythmDetailsDialog.tsx';
import '../src/styles.css';

const query = new URLSearchParams(location.search);
const size = query.get('size') ?? 'small';
const state = query.get('state') ?? 'current';
const palette = query.get('palette') ?? 'soft';
document.documentElement.dataset.mobileTextSize = size === 'small' ? 'normal' : size === 'medium' ? 'large' : 'larger';
document.documentElement.dataset.mobileTextSizeLevel = size === 'large' ? 'larger' : size;
document.documentElement.dataset.scorePalette = palette;

const rhythms: RhythmPreview[] = [
  { ...todayRhythms[0]!, id: 'review-lunch', title: 'Lunch reflection with a deliberately long title to exercise wrapping', timeOfDay: 'lunch' },
  { ...todayRhythms[1]!, id: 'review-afternoon', title: 'Afternoon check-in', timeOfDay: 'afternoon' },
  { ...todayRhythms[2]!, id: 'review-evening', title: 'Evening connection', timeOfDay: 'evening' }
];

function ReviewFixture() {
  const [instant, setInstant] = useState(new Date(2026, 11, 11, state === 'unfinished' ? 23 : 12, 0));
  const [prioritizedIds, setPrioritizedIds] = useState<ReadonlySet<string>>(
    () => new Set(state === 'priority' ? ['review-lunch', 'review-afternoon'] : [])
  );
  const [tendedIds, setTendedIds] = useState<ReadonlySet<string>>(() => {
    if (state === 'empty') return new Set();
    if (state === 'completed') return new Set(rhythms.map(rhythm => rhythm.id));
    if (state === 'upcoming') return new Set(['review-lunch']);
    if (state === 'unfinished') return new Set();
    return new Set();
  });
  const visibleRhythms = state === 'empty'
    ? []
    : state === 'unfinished'
      ? rhythms.slice(0, 2)
      : rhythms;
  const settings = createDefaultTimeBlockSettings();
  const localDate = '2026-12-11';
  const fixtureRhythms = visibleRhythms.map(rhythm => {
    const title = state === 'priority'
      ? rhythm.id === 'review-lunch' ? 'Date Night' : rhythm.id === 'review-afternoon' ? 'Bible Reading' : rhythm.title
      : rhythm.title;
    const localTime = `${String(instant.getHours()).padStart(2, '0')}:${String(instant.getMinutes()).padStart(2, '0')}`;
    const completionHistory = [
      ...(rhythm.completionHistory ?? []).filter(record => record.effectiveDate !== localDate),
      ...(tendedIds.has(rhythm.id) ? [{
        id: `review-${rhythm.id}-completion`,
        effectiveDate: localDate,
        localTime,
        completedAt: instant.toISOString()
      }] : [])
    ];
    const record = { ...rhythm, title, completionHistory };
    delete record.priority;
    return prioritizedIds.has(rhythm.id)
      ? { ...record, priority: { startDate: '2026-12-01', endDateExclusive: '2027-01-01' } }
      : record;
  });

  function toggleTended(id: string) {
    setTendedIds(current => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  return <main className="wrap tend-app-preview" data-text-size={size}>
    <div className="home-dashboard">
      <HomeTodayPlan
        rhythms={fixtureRhythms}
        tendedIds={tendedIds}
        instant={instant}
        localDate={localDate}
        settings={settings}
        renderCard={rhythm => state === 'priority'
          ? <RhythmDetailsDialog
              rhythm={rhythm}
              inline
              presentation="full-card"
              undoPlacement="actions"
              completed={tendedIds.has(rhythm.id)}
              onTend={() => toggleTended(rhythm.id)}
              onUndo={() => toggleTended(rhythm.id)}
              onClose={() => undefined}
            />
          : <article aria-label={rhythm.title} className="today-review-card">
              <h3>{rhythm.title}</h3>
              {tendedIds.has(rhythm.id)
                ? <button type="button" onClick={() => toggleTended(rhythm.id)}>Undo completion for {rhythm.title}</button>
                : <button type="button" onClick={() => toggleTended(rhythm.id)}>Tend {rhythm.title}</button>}
            </article>}
      />
      {state === 'priority' && <button
        type="button"
        style={{
          display: 'block',
          minHeight: 44,
          margin: '16px auto',
          padding: '8px 12px',
          border: '1px solid #dfe7e1',
          borderRadius: 12,
          background: '#ffffff',
          color: '#1c5844',
          font: 'inherit'
        }}
        onClick={() => setPrioritizedIds(current => {
          const next = new Set(current);
          if (!next.delete('review-afternoon')) next.add('review-afternoon');
          return next;
        })}
      >
        Toggle Bible Reading priority
      </button>}
      {state === 'current' && <button type="button" onClick={() => setInstant(new Date(2026, 11, 11, 18, 30))}>
        Advance time to evening
      </button>}
    </div>
  </main>;
}

createRoot(document.getElementById('root')!).render(<ReviewFixture />);
