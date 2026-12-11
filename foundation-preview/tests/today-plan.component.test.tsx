import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { TodayTimeFilter } from '../src/components/TodayTimeFilter.tsx';
import { TimeBlocksProvider } from '../src/components/TimeBlocksContext.tsx';
import { TodayView } from '../src/components/TodayView.tsx';
import type { TodayWeatherController } from '../src/components/useTodayWeather.ts';
import { createDefaultTimeBlockSettings } from '../src/domain/time-blocks.ts';
import type { TimeBlockSettings } from '../src/domain/time-blocks.ts';
import { foundationCatalogue, todayRhythms } from '../src/domain/preview-data.ts';
import type { RhythmPreview } from '../src/domain/preview-data.ts';
import type { TodayFocusId, TodayViewId } from '../src/domain/today-plan.ts';
import { areas } from '../src/domain/preview-data.ts';
import type { CalendarSource } from '../src/domain/calendar-sources.ts';
import type { WeatherCity } from '../src/weather/open-meteo.ts';

afterEach(cleanup);

const unavailableWeather: TodayWeatherController = {
  city: null,
  weather: { status: 'idle', report: null, fetchedAt: null, message: null },
  search: { status: 'idle', results: [], message: null },
  searchCities: vi.fn(),
  selectCity: vi.fn(),
  clearCity: vi.fn(),
  retry: vi.fn()
};
const testWeatherCity: WeatherCity = {
  id: 1,
  name: 'Springfield',
  admin1: 'Oregon',
  country: 'United States',
  countryCode: 'US',
  latitude: 44.05,
  longitude: -123.02
};
const availableWeather: TodayWeatherController = {
  ...unavailableWeather,
  city: testWeatherCity,
  weather: {
    status: 'ready',
    report: {
      current: {
        date: '2026-10-31',
        time: '10:00',
        temperature: 42,
        code: 3,
        isDay: true
      },
      hourly: []
    },
    fetchedAt: 1,
    message: null
  }
};

const defaultTimeBlocks = createDefaultTimeBlockSettings();
const defaultInstant = new Date(2026, 9, 31, 10, 0);

function makeRhythm(id: string, title: string, timeOfDay: NonNullable<RhythmPreview['timeOfDay']>): RhythmPreview {
  return { ...todayRhythms[0]!, id, title, timeOfDay };
}

function TodayHarness({
  greeting = 'Good morning',
  satisfiedRhythmIds = new Set(['sample-pray-together']),
  timeBlockSettings = defaultTimeBlocks,
  categoryHealthScores = new Map(),
  rhythms = todayRhythms,
  evaluationInstant = defaultInstant,
  localDate = '2026-10-31',
  initialView = 'now',
  calendarSources = [],
  weatherController = unavailableWeather
}: {
  greeting?: string;
  satisfiedRhythmIds?: ReadonlySet<string>;
  timeBlockSettings?: TimeBlockSettings;
  categoryHealthScores?: ReadonlyMap<string, number | null>;
  rhythms?: readonly RhythmPreview[];
  evaluationInstant?: Date;
  localDate?: string;
  initialView?: TodayViewId;
  calendarSources?: CalendarSource[];
  weatherController?: TodayWeatherController;
}) {
  const [view, setView] = useState<TodayViewId>(initialView);
  const [completedRhythms, setCompletedRhythms] = useState<ReadonlySet<string>>(new Set());
  return (
    <TimeBlocksProvider settings={timeBlockSettings}>
      <TodayView
        greeting={greeting}
        evaluationInstant={evaluationInstant}
        localDate={localDate}
        view={view}
        onViewChange={setView}
        weatherController={weatherController}
        completedRhythms={completedRhythms}
        undoableRhythms={new Set(rhythms.map(rhythm => rhythm.id))}
        satisfiedRhythmIds={new Set([...satisfiedRhythmIds, ...completedRhythms])}
        rhythms={rhythms}
        rhythmScores={new Map()}
        prayerRequests={[]}
        onPrayForRequest={vi.fn(() => null)}
        categoryHealthScores={categoryHealthScores}
        onNavigate={vi.fn()}
        onPersonSelect={vi.fn()}
        foundations={foundationCatalogue}
        onOpenFoundation={vi.fn()}
        onHistory={vi.fn()}
        onTend={id => setCompletedRhythms(current => new Set(current).add(id))}
        onEditRhythm={vi.fn()}
        onUndo={id => setCompletedRhythms(current => {
          const next = new Set(current);
          next.delete(id);
          return next;
        })}
        calendarSources={calendarSources}
      />
    </TimeBlocksProvider>
  );
}

function renderToday(options: {
  greeting?: string;
  satisfiedRhythmIds?: ReadonlySet<string>;
  timeBlockSettings?: TimeBlockSettings;
  categoryHealthScores?: ReadonlyMap<string, number | null>;
  rhythms?: readonly RhythmPreview[];
  evaluationInstant?: Date;
  localDate?: string;
  initialView?: TodayViewId;
  calendarSources?: CalendarSource[];
  weatherController?: TodayWeatherController;
} = {}) {
  return render(<TodayHarness {...options} />);
}

function TimeFilterHarness({
  rhythms = todayRhythms,
  timeBlockSettings = defaultTimeBlocks
}: {
  rhythms?: readonly RhythmPreview[];
  timeBlockSettings?: TimeBlockSettings;
}) {
  const [focus, setFocus] = useState<TodayFocusId>('now');
  return (
    <TimeBlocksProvider settings={timeBlockSettings}>
      <TodayTimeFilter
        rhythms={rhythms}
        focus={focus}
        onFocusChange={setFocus}
        evaluationInstant={defaultInstant}
        timeBlocks={timeBlockSettings}
      />
    </TimeBlocksProvider>
  );
}

function renderTimeFilter(options: {
  rhythms?: readonly RhythmPreview[];
  timeBlockSettings?: TimeBlockSettings;
} = {}) {
  return render(<TimeFilterHarness {...options} />);
}

function todayPlan() {
  return screen.getByRole('region', { name: "Today's plan" });
}

function openFullDay() {
  fireEvent.click(within(todayPlan()).getByRole('button', { name: 'Full day' }));
}

describe('Today time-frame interaction', () => {
  it('keeps compact accessible weather beside Today in the unified plan', () => {
    renderToday({weatherController: availableWeather});
    const plan = todayPlan();
    expect(within(plan).getByRole('img', {name: 'Current conditions: Cloudy, 42 degrees'})).toBeTruthy();
    expect(plan.querySelectorAll('.today-plan__title-weather')).toHaveLength(1);
    expect(plan.querySelector('[role="tab"]')).toBeNull();
  });

  it('omits weather for loading, failed, or unconfigured conditions', () => {
    for (const status of ['loading', 'error'] as const) {
      const controller: TodayWeatherController = {
        ...availableWeather,
        weather: { status, report: null, fetchedAt: null, message: null }
      };
      const { unmount } = render(<TodayHarness weatherController={controller} />);
      expect(document.querySelector('.today-plan__title-weather')).toBeNull();
      unmount();
    }
    renderToday();
    expect(document.querySelector('.today-plan__title-weather')).toBeNull();
  });

  it('places the simple greeting directly above the existing Overall Health card', () => {
    renderToday();
    const dashboard = document.querySelector('.home-dashboard');
    const greeting = dashboard?.querySelector(':scope > .sectiontitle.dashboard-greeting');
    const overall = screen.getByRole('region', { name: 'Overall health summary' });
    expect(dashboard).toBeTruthy();
    expect(greeting?.tagName).toBe('DIV');
    expect(within(greeting as HTMLElement).getByRole('heading', { name: 'Good morning' })).toBeTruthy();
    expect(greeting?.querySelector('.dashboard-greeting__subline')).toBeNull();
    expect(greeting?.nextElementSibling).toBe(overall);
    expect(document.querySelector('.today-dawn-hero')).toBeNull();
    expect(within(overall).getByText('Overall health')).toBeTruthy();
    expect(overall.querySelector('[role="meter"]')).toBeTruthy();

    const categories = screen.getByRole('navigation', { name: 'Today categories' });
    const plan = screen.getByRole('region', { name: "Today's plan" });
    expect(overall.contains(categories)).toBe(true);
    expect(greeting && (greeting.compareDocumentPosition(categories) & Node.DOCUMENT_POSITION_FOLLOWING)).toBeTruthy();
    expect(categories.compareDocumentPosition(plan) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(within(categories).getAllByRole('button'))
      .toHaveLength(areas.filter(area => area.id !== 'dating').length);
    expect(within(categories).getAllByRole('button')
      .every(category => category.querySelector('.ma-score__value')?.textContent?.trim() === '—')).toBe(true);
  });

  it('preserves the existing time-based greeting without a supporting sentence', () => {
    for (const greeting of ['Good morning', 'Good afternoon', 'Good evening']) {
      const { unmount } = renderToday({ greeting });
      expect(screen.getByRole('heading', { name: greeting })).toBeTruthy();
      expect(document.querySelector('.dashboard-greeting__subline')).toBeNull();
      unmount();
    }
  });

  it('keeps Overall Health category labels intact and in order beside their icon and score', () => {
    renderToday();
    const categoryNavigation = screen.getByRole('navigation', { name: 'Today categories' });
    const categoryCards = within(categoryNavigation).getAllByRole('button');
    expect(categoryCards.map(card => card.querySelector('.ma-name')?.textContent))
      .toEqual(areas.filter(area => area.id !== 'dating').map(area => area.label));
    for (const card of categoryCards) {
      expect(card.querySelector('.menu-area-icon')?.getAttribute('aria-hidden')).toBe('true');
      expect(card.querySelector('.ma-score__value')).toBeTruthy();
    }
  });

  it('shows the equal-weight average of available category Health values without coverage text', () => {
    renderToday({
      categoryHealthScores: new Map([
        ['faith', 100],
        ['marriage', 13],
        ['parenting', 13]
      ])
    });
    const overall = screen.getByRole('region', { name: 'Overall health summary' });
    const categories = screen.getByRole('navigation', { name: 'Today categories' });
    expect(overall.contains(categories)).toBe(true);
    expect(within(categories).getAllByRole('button'))
      .toHaveLength(areas.filter(area => area.id !== 'dating').length);
    expect(within(categories).getAllByRole('button').slice(0, 3)
      .map(category => category.querySelector('.ma-score__value')?.textContent?.trim()))
      .toEqual(['100', '13', '13']);
    expect(within(overall).getByText('42', { selector: '.ov-score' })).toBeTruthy();
    expect(within(overall).queryByText(/categories scored/)).toBeNull();
    expect(overall.querySelector('.overall-health-coverage')).toBeNull();
    expect(within(overall).getByRole('meter', {
      name: 'Overall health score 42 out of 100'
    }).getAttribute('aria-valuenow')).toBe('42');
  });

  it('includes zero in the Today Overall Health average', () => {
    renderToday({ categoryHealthScores: new Map([['faith', 0]]) });
    const overall = screen.getByRole('region', { name: 'Overall health summary' });
    expect(within(overall).getByText('0', { selector: '.ov-score' })).toBeTruthy();
    expect(within(overall).queryByText(/categories scored/)).toBeNull();
    expect(overall.querySelector('.overall-health-coverage')).toBeNull();
    expect(within(overall).getByRole('meter', { name: 'Overall health score 0 out of 100' })
      .getAttribute('aria-valuenow')).toBe('0');
  });

  it('shows all current-block cards and keeps future/flexible rhythms compact', () => {
    renderToday({rhythms: [makeRhythm('a','Morning one','morning'), makeRhythm('b','Morning two','morning'), makeRhythm('c','Later','evening'), makeRhythm('d','Flexible','anytime')], satisfiedRhythmIds: new Set()});
    const plan = todayPlan();
    expect(within(plan).getAllByRole('article')).toHaveLength(2);
    expect(within(plan).getAllByText('NOW · MORNING')).toHaveLength(2);
    openFullDay();
    expect(within(plan).getByRole('button', {name: 'Later'}).getAttribute('aria-expanded')).toBe('false');
    expect(within(plan).getByText('0 of 4 tended')).toBeTruthy();
    expect(plan.querySelector('[role="tablist"]')).toBeNull();
  });

  it('expands rows independently, preserves choices on rerender, and supports keyboard collapse', async () => {
    const user = userEvent.setup();
    const rhythms = [makeRhythm('a','Morning','morning'),makeRhythm('b','Evening','evening'),makeRhythm('c','Flexible','anytime')];
    const {rerender} = renderToday({rhythms, satisfiedRhythmIds: new Set()});
    openFullDay();
    const evening = within(todayPlan()).getByRole('button', {name: 'Evening'});
    const flexible = within(todayPlan()).getByRole('button', {name: /^Flexible,/});
    await user.click(evening); await user.click(flexible);
    rerender(<TodayHarness rhythms={rhythms} satisfiedRhythmIds={new Set()} />);
    expect(evening.getAttribute('aria-expanded')).toBe('true');
    expect(flexible.getAttribute('aria-expanded')).toBe('true');
    evening.focus(); await user.keyboard('{Enter}');
    expect(evening.getAttribute('aria-expanded')).toBe('false');
    expect(flexible.getAttribute('aria-expanded')).toBe('true');
  });

  it('promotes the upcoming scheduled item before flexible when the current block is empty', () => {
    renderToday({rhythms: [makeRhythm('a','Evening','evening'),makeRhythm('b','Flexible','anytime')], satisfiedRhythmIds: new Set()});
    expect(within(todayPlan()).getByText('UP NEXT · EVENING')).toBeTruthy();
    expect(within(todayPlan()).getByRole('article',{name:'Evening'})).toBeTruthy();
    openFullDay();
    expect(within(todayPlan()).getByRole('button',{name:/^Flexible,/})).toBeTruthy();
  });

  it('uses configured block labels and reevaluates when time advances', () => {
    const settings = {...defaultTimeBlocks, blocks: defaultTimeBlocks.blocks.map(block => block.id === 'lunch' ? {...block,name:'Midday',start:'12:00'} : block)};
    const rhythms = [makeRhythm('a','Morning','morning'),makeRhythm('b','Lunch','lunch')];
    const {rerender} = renderToday({rhythms,satisfiedRhythmIds:new Set(),timeBlockSettings:settings});
    expect(within(todayPlan()).getByText('NOW · MORNING')).toBeTruthy();
    rerender(<TodayHarness rhythms={rhythms} satisfiedRhythmIds={new Set()} timeBlockSettings={settings} evaluationInstant={new Date(2026,9,31,12,15)} />);
    expect(within(todayPlan()).getByText('NOW · MIDDAY')).toBeTruthy();
    openFullDay();
    expect(within(todayPlan()).getByRole('button',{name:'Morning'})).toBeTruthy();
  });

  it('folds completion immediately, retains Undo, and returns the rhythm to its current block', async () => {
    const user = userEvent.setup();
    renderToday({rhythms:[makeRhythm('a','Morning','morning'),makeRhythm('b','Lunch','lunch')],satisfiedRhythmIds:new Set()});
    await user.click(within(todayPlan()).getByRole('button',{name:'Tend Morning'}));
    openFullDay();
    const row = within(todayPlan()).getByRole('button',{name:'Morning, Tended today'});
    expect(row.getAttribute('aria-expanded')).toBe('false');
    expect(within(todayPlan()).getByText('UP NEXT · LUNCH')).toBeTruthy();
    await user.click(row);
    await user.click(within(todayPlan()).getByRole('button',{name:'Undo completion for Morning'}));
    expect(within(todayPlan()).getAllByRole('button',{name:'Tend Morning'}).length).toBeGreaterThan(0);
    expect(within(todayPlan()).getByText('0 of 2 tended')).toBeTruthy();
  });

  it('renders every current card with 20-plus rhythms and no empty group headers', () => {
    const rhythms=Array.from({length:24},(_,i)=>makeRhythm('item-'+i,'Rhythm '+i,i<20?'morning':'evening'));
    renderToday({rhythms,satisfiedRhythmIds:new Set()});
    openFullDay();
    expect(within(todayPlan()).getAllByRole('article')).toHaveLength(20);
    expect(within(todayPlan()).getByText('0 of 24 tended')).toBeTruthy();
    expect(todayPlan().querySelectorAll('.home-today-plan__group')).toHaveLength(1);
  });

  it('shows no counter, empty-state box, or group headings when nothing is due', () => {
    renderToday({rhythms:[],satisfiedRhythmIds:new Set()});
    expect(within(todayPlan()).getByRole('status').textContent).toBe('No Rhythms scheduled today.');
    expect(todayPlan().querySelector('.home-today-plan__progress')).toBeNull();
    expect(todayPlan().querySelector('.home-today-plan__group')).toBeNull();
    expect(todayPlan().querySelector('.home-today-plan__featured')).toBeNull();
  });

  it('shows the local-reader scope for configured calendar sources without a settings shortcut', () => {
    renderToday({
      calendarSources: [{
        id: 'calendar-source-preview',
        name: 'Synthetic work',
        url: 'https://p123-caldav.icloud.com/published/synthetic-only'
      }]
    });

    const calendarSection = document.querySelector<HTMLElement>('.today-calendar-section')!;
    expect(calendarSection.textContent).toContain('Calendar reading is available only in the isolated local preview.');
    expect(within(calendarSection).queryByRole('button', { name: /settings/i })).toBeNull();
  });

  it('retains the reusable time filter options and keyboard selection outside Today’s rendered layout', async () => {
    const user = userEvent.setup();
    renderTimeFilter();
    const trigger = screen.getByRole('combobox', { name: /Filter scheduled Rhythms by time, currently Now/ });
    await user.click(trigger);
    expect(screen.getByRole('option', { name: /Everything today.*Across every time block/ })).toBeTruthy();
    expect(screen.getByRole('option', { name: /Morning.*9:00am – 11:30am/ })).toBeTruthy();
    await user.keyboard('{ArrowDown}');
    expect(document.activeElement).toBe(screen.getByRole('option', { name: /Everything today/ }));
    await user.keyboard('{Enter}');
    expect(screen.getByRole('combobox', { name: /currently Everything today/ })).toBeTruthy();
    expect(screen.queryByRole('combobox', { name: /Filter scheduled Rhythms by time/ })).toBeTruthy();
  });
});
