import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { RhythmPreview } from '../src/domain/preview-data.ts';
import { todayRhythms } from '../src/domain/preview-data.ts';
import { createDefaultTimeBlockSettings } from '../src/domain/time-blocks.ts';
import { HomeTodayPlan } from '../src/components/HomeTodayPlan.tsx';
import '../src/styles.css';

const query = new URLSearchParams(location.search);
const size = query.get('size') ?? 'small';
const state = query.get('state') ?? 'current';
document.documentElement.dataset.mobileTextSize = size === 'small' ? 'normal' : size === 'medium' ? 'large' : 'larger';
document.documentElement.dataset.mobileTextSizeLevel = size === 'large' ? 'larger' : size;

const rhythms: RhythmPreview[] = [
  { ...todayRhythms[0]!, id: 'review-lunch', title: 'Lunch reflection with a deliberately long title to exercise wrapping', timeOfDay: 'lunch' },
  { ...todayRhythms[1]!, id: 'review-afternoon', title: 'Afternoon check-in', timeOfDay: 'afternoon' },
  { ...todayRhythms[2]!, id: 'review-evening', title: 'Evening connection', timeOfDay: 'evening' }
];

function ReviewFixture() {
  const [instant, setInstant] = useState(new Date(2026, 11, 11, state === 'unfinished' ? 23 : 12, 0));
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
        rhythms={visibleRhythms}
        tendedIds={tendedIds}
        instant={instant}
        localDate={localDate}
        settings={settings}
        renderCard={rhythm => <article aria-label={rhythm.title} className="today-review-card">
          <h3>{rhythm.title}</h3>
          {tendedIds.has(rhythm.id)
            ? <button type="button" onClick={() => toggleTended(rhythm.id)}>Undo completion for {rhythm.title}</button>
            : <button type="button" onClick={() => toggleTended(rhythm.id)}>Tend {rhythm.title}</button>}
        </article>}
      />
      {state === 'current' && <button type="button" onClick={() => setInstant(new Date(2026, 11, 11, 18, 30))}>
        Advance time to evening
      </button>}
    </div>
  </main>;
}

createRoot(document.getElementById('root')!).render(<ReviewFixture />);
