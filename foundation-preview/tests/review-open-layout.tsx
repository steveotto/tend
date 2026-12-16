import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { foundationCatalogue, todayRhythms } from '../src/domain/preview-data.ts';
import type {
  PersonPreview,
  RhythmPreview
} from '../src/domain/preview-data.ts';
import { createDefaultTimeBlockSettings } from '../src/domain/time-blocks.ts';
import type { SurveyPeriodRhythm } from '../src/domain/survey-review.ts';
import type {
  SurveyReviewOccurrenceSelection,
  WeeklyReviewOccurrence
} from '../src/domain/weekly-review.ts';
import { HomeTodayPlan } from '../src/components/HomeTodayPlan.tsx';
import { RhythmDetailsDialog } from '../src/components/RhythmDetailsDialog.tsx';
import { WeeklyReviewView } from '../src/components/WeeklyReviewView.tsx';
import '../src/styles.css';

const query = new URLSearchParams(location.search);
const size = query.get('size') ?? 'small';
const palette = query.get('palette') ?? 'soft';
const view = query.get('view') ?? 'review';
const longTitle = query.get('longTitle') === 'true';
const hasPeople = query.get('people') !== 'none';
const hasDescription = query.get('description') !== 'none';
document.documentElement.dataset.mobileTextSize = size === 'small' ? 'normal' : size === 'medium' ? 'large' : 'larger';
document.documentElement.dataset.mobileTextSizeLevel = size === 'large' ? 'larger' : size;
document.documentElement.dataset.scorePalette = palette;

const people: PersonPreview[] = [
  { id: 'review-person-amy', displayName: 'Amy Chen' },
  { id: 'review-person-jordan', displayName: 'Jordan Lee' }
];
const rhythm: RhythmPreview = {
  ...todayRhythms[1]!,
  id: 'review-open-fixture',
  title: longTitle
    ? 'Morning reflection with a deliberately long title to check wrapping at narrow widths'
    : 'Morning reflection',
  ...(hasDescription
    ? { description: 'Take a few minutes to reflect before the day begins.' }
    : { description: '' }),
  categoryIds: ['faith'],
  personIds: hasPeople ? people.map(person => person.id) : [],
  secondaryFoundationIds: []
};
const occurrences: WeeklyReviewOccurrence[] = ['2026-03-02', '2026-03-08'].map(date => ({
  rhythmId: rhythm.id,
  rhythmTitle: rhythm.title,
  date,
  completionDate: null,
  status: 'open',
  recordIds: [],
  timeOfDay: 'morning',
  timeLabel: 'Morning',
  personNames: hasPeople ? people.map(person => person.displayName) : [],
  unresolvedPersonCount: 0
}));
const periodRhythm: SurveyPeriodRhythm = {
  rhythm,
  firstDate: '2026-03-02',
  lastDate: '2026-03-08',
  occurrenceDates: occurrences.map(occurrence => occurrence.date),
  scheduledOccurrenceCount: occurrences.length,
  tendedCount: 0,
  eligibleCount: occurrences.length,
  missedCount: 0,
  openCount: occurrences.length,
  score: null,
  previousScore: null,
  delta: null
};
const selection: SurveyReviewOccurrenceSelection = {
  firstDate: periodRhythm.firstDate,
  lastDate: periodRhythm.lastDate,
  tended: [],
  missed: [],
  open: occurrences,
  historyWarnings: [],
  followThroughPercent: null
};
const todayRhythmSet = [
  { ...todayRhythms[0]!, id: 'today-fixture-other-0', title: 'Morning prayer' },
  rhythm,
  { ...todayRhythms[2]!, id: 'today-fixture-other-2', title: 'Evening connection' }
];

function ReviewOpenLayoutFixture() {
  const [tendedTarget, setTendedTarget] = useState('');
  const [selectedPerson, setSelectedPerson] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('');
  const [instant] = useState(() => new Date('2026-03-08T12:00:00.000Z'));
  const settings = createDefaultTimeBlockSettings();
  const todayInstant = new Date('2026-12-11T12:00:00.000Z');

  return (
    <main className="wrap tend-app-preview" data-text-size={size}>
      <output data-review-fixture-tended-target>{tendedTarget}</output>
      <output data-review-fixture-selected-person>{selectedPerson}</output>
      <output data-review-fixture-selected-category>{selectedCategory}</output>
      {view === 'today' ? (
        <div className="home-dashboard">
          <HomeTodayPlan
            rhythms={todayRhythmSet}
            tendedIds={new Set()}
            instant={todayInstant}
            localDate="2026-12-11"
            settings={settings}
            renderCard={(item, options) => (
              <RhythmDetailsDialog
                rhythm={item}
                evaluationInstant={todayInstant}
                inline
                presentation="full-card"
                suppressHeaderTitleStatus={options?.suppressHeaderTitleStatus ?? false}
                people={people}
                foundations={foundationCatalogue}
                relatedRhythms={todayRhythmSet}
                completed={false}
                onPersonSelect={() => undefined}
                onOpenCategory={() => undefined}
                onOpenFoundation={() => undefined}
                onTend={() => undefined}
                onClose={() => undefined}
              />
            )}
          />
        </div>
      ) : (
        <WeeklyReviewView
          selection={selection}
          currentWeekStartDate="2026-03-02"
          currentDate="2026-03-08"
          categoryScores={[]}
          categoryIds={[]}
          trend={[]}
          periodRhythms={[periodRhythm]}
          people={people}
          evaluationInstant={instant}
          relatedRhythms={[rhythm]}
          comparisonDate="2026-03-01"
          scope="week"
          monthAnchorDate="2026-03-01"
          onScopeChange={() => undefined}
          onDayChange={() => undefined}
          onWeekChange={() => undefined}
          onMonthChange={() => undefined}
          onOpenDetails={() => undefined}
          onPersonSelect={personId => setSelectedPerson(personId)}
          onOpenCategory={categoryId => setSelectedCategory(categoryId)}
          onTendOccurrence={occurrence => setTendedTarget(`${occurrence.rhythmId}:${occurrence.date}`)}
          occurrenceTab="open"
        />
      )}
    </main>
  );
}

createRoot(document.getElementById('root')!).render(<ReviewOpenLayoutFixture />);
