import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { HomeTodayPlan } from '../src/components/HomeTodayPlan.tsx';
import { selectHomeTodayPresentation } from '../src/domain/home-today-presentation.ts';
import { type RhythmPreview, todayRhythms } from '../src/domain/preview-data.ts';
import { createDefaultTimeBlockSettings } from '../src/domain/time-blocks.ts';

const settings = createDefaultTimeBlockSettings();
const instant = new Date(2026, 11, 9, 12, 0);
const rhythms = [
  { ...todayRhythms[0]!, id: 'lunch-a', title: 'Lunch A', timeOfDay: 'lunch' as const },
  { ...todayRhythms[0]!, id: 'lunch-b', title: 'Lunch B', timeOfDay: 'lunch' as const },
  { ...todayRhythms[0]!, id: 'evening', title: 'Evening', timeOfDay: 'evening' as const },
  { ...todayRhythms[0]!, id: 'flex', title: 'Flexible idea', timeOfDay: 'anytime' as const }
];
const select = (ids: string[] = [], items = rhythms) => selectHomeTodayPresentation(items, new Set(ids), instant, settings);
afterEach(cleanup);

describe('Home Today presentation', () => {
  it('features every pending current-block rhythm, retaining all other items exactly once', () => {
    const result = select();
    expect(result.featured.map(item => item.id)).toEqual(['lunch-a', 'lunch-b']);
    expect(result.featuredKind).toBe('now');
    expect(result.groups.flatMap(group => group.rhythms.map(item => item.id))).toEqual(['evening', 'flex']);
    expect(result.groups.every(group => group.rhythms.length > 0)).toBe(true);
  });
  it('hands off to one upcoming rhythm immediately, then flexible, then no featured card', () => {
    expect(select(['lunch-a', 'lunch-b']).featured.map(item => item.id)).toEqual(['evening']);
    expect(select(['lunch-a', 'lunch-b', 'evening']).featured.map(item => item.id)).toEqual(['flex']);
    expect(select(rhythms.map(item => item.id)).featured).toEqual([]);
    expect(select([], []).groups).toEqual([]);
  });
  it('keeps future rhythms available to expand and tend without a confirmation gate', () => {
    render(<HomeTodayPlan rhythms={rhythms} tendedIds={new Set()} instant={instant} localDate="2026-12-09" settings={settings}
      renderCard={item => <article aria-label={item.title}><button>Tend {item.title}</button></article>} />);
    expect(screen.getAllByText('NOW · LUNCH')).toHaveLength(2);
    expect(screen.queryByRole('tab')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Tend Evening' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Full day' }));
    const row = screen.getByRole('button', {name: 'Evening'});
    fireEvent.click(row);
    expect(screen.getByRole('button', { name: 'Tend Evening' })).toBeTruthy();
    fireEvent.click(row);
    expect(screen.queryByRole('button', { name: 'Tend Evening' })).toBeNull();
    expect(screen.getByText('0 of 4 tended')).toBeTruthy();
  });
  it('folds a just-tended card immediately and promotes the upcoming item', () => {
    const props = { rhythms, instant, localDate: '2026-12-09', settings, renderCard: (item: RhythmPreview) => <article aria-label={item.title} /> };
    const view = render(<HomeTodayPlan {...props} tendedIds={new Set()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Full day' }));
    view.rerender(<HomeTodayPlan {...props} tendedIds={new Set(['lunch-a', 'lunch-b'])} />);
    expect(screen.getByText('UP NEXT · EVENING')).toBeTruthy();
    expect(screen.queryByRole('article', {name: 'Lunch A'})).toBeNull();
    expect(screen.getByRole('button', {name: /^Lunch A, Tended/}).className).toContain('row--tended');
    expect(screen.getByText('2 of 4 tended')).toBeTruthy();
  });
  it('marks an actual same-day early completion without changing eligibility', () => {
    const completed = {...rhythms[2]!, completionHistory: [{id:'early',rhythmId:'evening',effectiveDate:'2026-12-09',localTime:'10:00',completedAt:'2026-12-09T15:00:00Z'}]};
    render(<HomeTodayPlan rhythms={[completed]} tendedIds={new Set(['evening'])} instant={instant} localDate="2026-12-09" settings={settings} renderCard={() => null} />);
    fireEvent.click(screen.getByRole('button', { name: 'Full day' }));
    expect(screen.getByText('EARLY')).toBeTruthy();
    expect(screen.getByRole('button', {name:/^Evening, Tended/})).toBeTruthy();
  });
  it('keeps priority styling on the outer featured and schedule cards through expand and completion', () => {
    const priority = { startDate: '2026-12-01', endDateExclusive: '2027-01-01' };
    const lunch = { ...rhythms[0]!, priority };
    const evening = { ...rhythms[2]!, priority };
    const props = {
      rhythms: [lunch, evening],
      instant,
      localDate: '2026-12-09',
      settings,
      renderCard: (item: RhythmPreview) => <article aria-label={item.title} />
    };
    const { container, rerender } = render(<HomeTodayPlan {...props} tendedIds={new Set()} />);

    expect(container.querySelector('.home-today-plan__featured.rhythm-card--prioritized')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Full day' }));
    const eveningItem = container.querySelector('[data-tended-rhythm-item="evening"]');
    expect(eveningItem?.classList.contains('rhythm-card--prioritized')).toBe(true);
    expect(eveningItem?.querySelector('.home-today-plan__row--prioritized')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Evening' }));
    expect(eveningItem?.classList.contains('rhythm-card--prioritized')).toBe(true);
    expect(eveningItem?.querySelector('.home-today-plan__expanded')).toBeTruthy();

    rerender(<HomeTodayPlan {...props} tendedIds={new Set(['evening'])} />);
    const completedItem = container.querySelector('[data-tended-rhythm-item="evening"]');
    expect(completedItem?.classList.contains('rhythm-card--prioritized')).toBe(true);
    expect(completedItem?.querySelector('.home-today-plan__row--tended')).toBeTruthy();
  });
  it('gives pending scheduled titles the former time-range space and preserves completed times', () => {
    const longTitle = 'Breakfast Devotions with a long title that should use the entire row';
    const pending = { ...rhythms[0]!, id: 'long-morning', title: longTitle, timeOfDay: 'morning' as const };
    const completed = {
      ...rhythms[2]!,
      completionHistory: [{
        id: 'early',
        rhythmId: 'evening',
        effectiveDate: '2026-12-09',
        localTime: '10:00',
        completedAt: '2026-12-09T15:00:00Z'
      }]
    };
    render(<HomeTodayPlan
      rhythms={[pending, completed]}
      tendedIds={new Set(['evening'])}
      instant={instant}
      localDate="2026-12-09"
      settings={settings}
      renderCard={() => null}
    />);
    fireEvent.click(screen.getByRole('button', { name: 'Full day' }));

    const pendingRow = screen.getByRole('button', { name: longTitle });
    expect(pendingRow.querySelector('.home-today-plan__time')).toBeNull();
    expect(pendingRow.textContent).not.toContain('–');

    const completedRow = screen.getByRole('button', { name: /^Evening, Tended/ });
    expect(screen.getByText('EARLY')).toBeTruthy();
    expect(completedRow.querySelector('time')?.textContent).toContain('10');
  });
  it('keeps Today Snoozed count singular and separates the pending title from its summary', () => {
    const longTitle = 'A long synthetic title for the Snoozed row that should wrap naturally';
    const snoozed = {
      ...rhythms[0]!,
      id: 'snoozed-rhythm',
      title: longTitle,
      snoozePeriods: [{
        id: 'today-snooze',
        startDate: '2026-12-09',
        endDateExclusive: '2026-12-12',
        timeZone: 'UTC',
        startsAt: '2026-12-09T00:00:00.000Z',
        scorePauseStartDate: '2026-12-09'
      }]
    };
    const { container } = render(<HomeTodayPlan
      rhythms={[snoozed]}
      tendedIds={new Set()}
      instant={instant}
      localDate="2026-12-09"
      settings={settings}
      renderCard={(item, options) => (
        <article
          aria-label={`Details for ${item.title}`}
          data-suppress-header-title-status={String(options?.suppressHeaderTitleStatus)}
        />
      )}
    />);
    fireEvent.click(screen.getByRole('button', { name: 'Full day' }));

    const snoozedGroup = container.querySelector<HTMLDetailsElement>('.home-today-plan__snoozed-group');
    expect(snoozedGroup?.open).toBe(false);
    expect(screen.queryByRole('button', { name: 'View Snoozed · 1' })).toBeNull();
    const summary = within(snoozedGroup!).getByText('Snoozed · 1');
    expect(snoozedGroup?.querySelector('summary')?.textContent).toBe('Snoozed · 1');
    expect(snoozedGroup?.querySelector('.home-today-plan__snoozed-chevron')).toBeTruthy();
    fireEvent.click(summary);
    expect(snoozedGroup?.open).toBe(true);

    const row = screen.getByRole('button', { name: new RegExp(longTitle) });
    const title = row.querySelector('.home-today-plan__title');
    const snoozeLabel = row.querySelector('.home-today-plan__snooze-label');
    expect(row.classList.contains('home-today-plan__row--snoozed')).toBe(true);
    expect(title?.parentElement?.classList.contains('home-today-plan__row-copy')).toBe(true);
    expect(title?.nextElementSibling?.classList.contains('home-today-plan__row-meta')).toBe(true);
    expect(title?.nextElementSibling?.firstElementChild).toBe(snoozeLabel);
    expect(row.querySelector('.home-today-plan__row-meta .home-today-plan__flexible')).toBeTruthy();
    expect(row.querySelector('.home-today-plan__row-actions .home-today-plan__chevron')).toBeTruthy();
    expect(row.getAttribute('aria-label')).toContain('Snoozed. Resumes');

    fireEvent.click(row);
    expect(row.getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByRole('article', { name: `Details for ${longTitle}` })
      .getAttribute('data-suppress-header-title-status')).toBe('true');
    fireEvent.click(summary);
    expect(snoozedGroup?.open).toBe(false);
  });
  it('keeps overdue rows accessible and picks the next item during overnight hours', () => {
    const late=selectHomeTodayPresentation(rhythms,new Set(),new Date(2026,11,9,23,0),settings);
    expect(late.featured.map(item=>item.id)).toEqual(['flex']);
    expect(late.groups.flatMap(group=>group.rhythms.map(item=>item.id))).toContain('evening');
    const early=selectHomeTodayPresentation(rhythms,new Set(),new Date(2026,11,9,3,0),settings);
    expect(early.featured.map(item=>item.id)).toEqual(['lunch-a']);
  });
  it('omits the counter and top empty-state card when nothing is due', () => {
    const {container} = render(<HomeTodayPlan rhythms={[]} tendedIds={new Set()} instant={instant} localDate="2026-12-09" settings={settings} renderCard={() => null} />);
    expect(screen.queryByText(/of .* tended/)).toBeNull();
    expect(container.querySelector('.home-today-plan__featured')).toBeNull();
    expect(container.querySelector('.home-today-plan__group')).toBeNull();
    expect(screen.getByRole('status').textContent).toBe('No Rhythms scheduled today.');
  });
  it('defaults to Now, hides Full day rows, and reveals the complete schedule locally', () => {
    render(<HomeTodayPlan rhythms={rhythms} tendedIds={new Set()} instant={instant} localDate="2026-12-09" settings={settings}
      renderCard={item => <article aria-label={item.title} />} />);
    const group = screen.getByRole('group', { name: 'Today schedule view' });
    const now = within(group).getByRole('button', { name: 'Now' });
    const full = within(group).getByRole('button', { name: 'Full day' });
    const dailyCount = screen.getByText('0 of 4 tended').textContent;
    expect(now.getAttribute('aria-pressed')).toBe('true');
    expect(full.getAttribute('aria-pressed')).toBe('false');
    expect(screen.queryByRole('heading', { name: 'EVENING' })).toBeNull();
    expect(screen.getByRole('article', { name: 'Lunch A' })).toBeTruthy();
    fireEvent.click(full);
    expect(full.getAttribute('aria-pressed')).toBe('true');
    expect(screen.getAllByText('NOW · LUNCH')).toHaveLength(2);
    expect(screen.getByRole('heading', { name: /EVENING/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Flexible idea, Flexible' })).toBeTruthy();
    expect(screen.getByText(dailyCount!)).toBeTruthy();
    expect(screen.getAllByRole('article', { name: 'Lunch A' })).toHaveLength(1);
  });
  it('shows Nothing due now and the next labeled Up Next card', () => {
    render(<HomeTodayPlan rhythms={rhythms} tendedIds={new Set(['lunch-a', 'lunch-b'])} instant={instant} localDate="2026-12-09" settings={settings}
      renderCard={item => <article aria-label={item.title} />} />);
    expect(screen.getByRole('status').textContent).toBe('Nothing due now');
    expect(screen.getByText('UP NEXT · EVENING')).toBeTruthy();
  });
  it('shows all-set and View full day empty states', () => {
    const allIds = new Set(rhythms.map(item => item.id));
    const completed = render(<HomeTodayPlan rhythms={rhythms} tendedIds={allIds} instant={instant} localDate="2026-12-09" settings={settings} renderCard={() => null} />);
    expect(screen.getByRole('status').textContent).toBe('You’re all set for today.');
    completed.unmount();
    const earlier = [rhythms[0]!, rhythms[1]!];
    render(<HomeTodayPlan rhythms={earlier} tendedIds={new Set()} instant={new Date(2026,11,9,18,0)} localDate="2026-12-09" settings={settings} renderCard={() => null} />);
    expect(screen.getByRole('status').textContent).toBe('Nothing else scheduled');
    fireEvent.click(screen.getByRole('button', { name: 'View full day' }));
    expect(screen.getByRole('heading', { name: /LUNCH/ })).toBeTruthy();
  });
});
