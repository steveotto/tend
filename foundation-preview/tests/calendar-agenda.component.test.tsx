import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CalendarAgendaSection } from '../src/components/CalendarAgendaSection.tsx';
import { CalendarEventRow } from '../src/components/CalendarEventRow.tsx';
import type { PersonDetails } from '../src/domain/person-details.ts';
import type { PersonPreview } from '../src/domain/preview-data.ts';
import type { CalendarEvent } from '../src/domain/calendar-events.ts';
import type { CalendarSource } from '../src/domain/calendar-sources.ts';
import {
  CALENDAR_DIAGNOSTICS_STORAGE_KEY,
  formatCalendarDiagnosticsExport,
  readCalendarDiagnostics
} from '../src/storage/calendar-diagnostics.ts';

let restoreCalendarDiagnosticStorage: (() => void) | undefined;

afterEach(() => {
  cleanup();
  restoreCalendarDiagnosticStorage?.();
  restoreCalendarDiagnosticStorage = undefined;
  vi.unstubAllGlobals();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

function installCalendarDiagnosticStorage(): Map<string, string> {
  const previousStorage = Object.getOwnPropertyDescriptor(window, 'localStorage');
  const values = new Map<string, string>();
  Object.defineProperty(window, 'localStorage', {
    configurable: true,
    value: {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => values.set(key, value),
      removeItem: (key: string) => values.delete(key)
    }
  });
  restoreCalendarDiagnosticStorage = () => {
    if (previousStorage) Object.defineProperty(window, 'localStorage', previousStorage);
    else Reflect.deleteProperty(window, 'localStorage');
  };
  return values;
}

function response(body: unknown, status = 200, headers: HeadersInit = {}): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: new Headers(headers),
    json: async () => body
  } as Response;
}

function event(
  id: string,
  title: string,
  sourceId: string,
  startsAt: number,
  allDay = false
): CalendarEvent {
  return {
    id,
    title,
    sourceId,
    sourceName: sourceId,
    startsAt,
    endsAt: startsAt + 30 * 60_000,
    allDay
  };
}

function renderCalendar(
  sources: CalendarSource[],
  readerEnabled = true,
  onOpenSetup?: () => void,
  options: {
    sourcesLoading?: boolean;
    showCalendarEvents?: boolean;
    people?: PersonPreview[];
    personDetails?: PersonDetails[];
    peopleGroups?: import('../src/domain/preview-data.ts').PersonPickerGroup[];
    onPersonSelect?: (personId: string) => void;
  } = {}
) {
  return render(
    <CalendarAgendaSection
      sources={sources}
      timeZone="UTC"
      readerEnabled={readerEnabled}
      showCalendarEvents={options.showCalendarEvents ?? true}
      sourcesLoading={options.sourcesLoading ?? false}
      people={options.people ?? []}
      personDetails={options.personDetails ?? []}
      peopleGroups={options.peopleGroups ?? []}
      onPersonSelect={options.onPersonSelect ?? vi.fn()}
      {...(onOpenSetup ? { onOpenSetup } : {})}
    />
  );
}

function expectNoCalendarSettingsInstructions() {
  expect(screen.queryByText('More → Settings → Calendar.')).toBeNull();
}

function expectDiagnostic(prefix: string, explanation?: string) {
  const infoButton = screen.getByRole('button', { name: 'Calendar error details' });
  fireEvent.click(infoButton);
  const dialog = screen.getByRole('dialog', { name: 'Calendar error details' });
  const detailText = dialog.textContent?.replace(/\s+/g, ' ') ?? '';
  for (const detail of prefix.split(' · ')) {
    const [label, value] = detail.split(': ');
    if (label === 'Code') {
      expect(detailText).toContain('Error code');
      expect(detailText).toContain(value);
    } else if (label === 'HTTP') {
      expect(detailText).toContain('HTTP status');
      expect(detailText).toContain(value);
    } else if (label === 'Ray ID') {
      expect(detailText).toContain('Cloudflare Ray ID');
      expect(detailText).toContain(value);
    } else if (label === 'Request ID') {
      expect(detailText).toContain(label);
      expect(detailText).toContain(value);
    }
  }
  if (explanation) expect(dialog.textContent).toContain(explanation);
  fireEvent.click(within(dialog).getByRole('button', { name: 'Close Calendar error details' }));
  expect(screen.queryByRole('dialog', { name: 'Calendar error details' })).toBeNull();
}

function expectNoCalendarOuterCard() {
  const section = document.querySelector('.today-calendar-section');
  expect(section?.querySelector('.calendar-agenda-content')).toBeTruthy();
  expect(section?.querySelector('.card, .calendar-card')).toBeNull();
}

describe('upcoming calendar agenda', () => {
  it('uses the shared Today and Prayer heading treatment for Coming Up', () => {
    renderCalendar([], false);

    const heading = screen.getByRole('heading', { name: 'Coming Up', level: 2 });
    expect(heading.classList.contains('today-plan__heading')).toBe(true);
    expect(heading.id).toBe('coming-up-heading');
    expect(heading.closest('section')?.getAttribute('aria-labelledby')).toBe('coming-up-heading');
  });

  it('renders the date tile, long title, secondary date detail, and relative label', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-11-30T23:30:00Z'));
    const allDay = event(
      'all-day',
      'Birthday celebration from the external calendar',
      'Synthetic calendar',
      Date.parse('2026-12-01T00:00:00Z'),
      true
    );
    const future = event(
      'future',
      'A synthetic timed item with enough words to exercise the flexible row layout',
      'Synthetic calendar',
      Date.parse('2026-12-05T09:00:00Z')
    );
    render(
      <ol aria-label="Synthetic calendar events">
        <CalendarEventRow event={allDay} now={Date.now()} timeZone="UTC" />
        <CalendarEventRow event={future} now={Date.now()} timeZone="UTC" />
      </ol>
    );

    const rows = screen.getAllByRole('listitem');
    expect(rows).toHaveLength(2);
    expect(rows[0]?.classList.contains('calendar-event--occasion')).toBe(false);
    expect(rows[0]?.querySelector('.calendar-event__occasion-avatar')).toBeNull();
    expect(rows[0]?.querySelector('.calendar-event__occasion-badge')).toBeNull();
    expect(rows[0]?.querySelector('.calendar-event__details strong')?.textContent).toBe(allDay.title);
    expect(rows[0]?.querySelector('.calendar-event__month')?.textContent).toBe('DEC');
    expect(rows[0]?.querySelector('.calendar-event__day')?.textContent).toBe('1');
    expect(rows[0]?.querySelector('.calendar-event__date-time')?.textContent).toBe('Tue, Dec 1 · All day');
    expect(rows[0]?.querySelector('.calendar-event__relative')?.textContent).toBe('Tomorrow');
    expect(rows[1]?.querySelector('.calendar-event__month')?.textContent).toBe('DEC');
    expect(rows[1]?.querySelector('.calendar-event__day')?.textContent).toBe('5');
    expect(rows[1]?.querySelector('.calendar-event__date-time')?.textContent)
      .toBe('Sat, Dec 5 · 9:00 AM–9:30 AM');
    expect(rows[1]?.querySelector('.calendar-event__relative')?.textContent).toBe('in 5d');
    expect(screen.getByText(future.title)).toBeTruthy();
  });

  it('keeps birthdays visible without calendars and opens the saved Person', async () => {
    vi.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-11-30T12:00:00Z'));
    const user = userEvent.setup();
    const person: PersonPreview = {
      id: 'person-avery',
      displayName: 'Avery',
      avatarUrl: 'data:image/png;base64,c3ludGhldGlj'
    };
    const onPersonSelect = vi.fn();
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    renderCalendar(
      [],
      false,
      vi.fn(),
      {
        people: [person],
        personDetails: [{ personId: person.id, birthday: { monthDay: '12-01' } }],
        onPersonSelect
      }
    );

    await user.click(screen.getByRole('button', { name: 'Week' }));
    expect(screen.getByRole('heading', { name: 'Coming Up' })).toBeTruthy();
    expect(screen.getByText('Birthday · Avery')).toBeTruthy();
    expect(screen.getByText('Tue, Dec 1 · All day')).toBeTruthy();
    const birthdayCard = screen.getByRole('button', {
      name: 'Birthday for Avery, Tue, Dec 1 · All day, In 1 day'
    });
    expect(birthdayCard.classList.contains('calendar-event--occasion-birthday')).toBe(true);
    expect(birthdayCard.querySelector('.calendar-event__occasion-badge svg')).toBeTruthy();
    expect(birthdayCard.querySelector('.calendar-event__occasion-avatar img')?.getAttribute('src'))
      .toBe(person.avatarUrl);
    const birthday = screen.getByRole('button', {
      name: 'Birthday for Avery, Tue, Dec 1 · All day, In 1 day'
    });
    expect(screen.getByRole('button', { name: /Add calendars/ })).toBeTruthy();
    await user.click(birthday);
    expect(onPersonSelect).toHaveBeenCalledWith(person.id);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('keeps occasions visible while calendar sources are disabled or calendar reads fail', async () => {
    vi.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-11-30T12:00:00Z'));
    const person: PersonPreview = { id: 'person-morgan', displayName: 'Morgan' };
    const details: PersonDetails[] = [
      { personId: person.id, anniversary: { monthDay: '11-30', year: 2018 } }
    ];
    const disabled = renderCalendar(
      [{ id: 'disabled', name: 'Disabled', url: 'https://p.icloud.com/a', enabled: false }],
      true,
      vi.fn(),
      { people: [person], personDetails: details }
    );
    expect(screen.getByText('Anniversary · Morgan')).toBeTruthy();
    const anniversaryCard = screen.getByRole('button', {
      name: 'Anniversary for Morgan, Mon, Nov 30 · All day, Today'
    });
    expect(anniversaryCard.classList.contains('calendar-event--occasion-anniversary')).toBe(true);
    expect(anniversaryCard.querySelector('.calendar-event__occasion-avatar')?.textContent).toBe('M');
    expect(anniversaryCard.querySelector('.calendar-event__occasion-badge svg path')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Manage calendars' })).toBeTruthy();
    disabled.unmount();

    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(response({ error: 'unavailable' }, 502)));
    renderCalendar(
      [{ id: 'calendar', name: 'Home', url: 'https://p.icloud.com/a' }],
      true,
      undefined,
      { people: [person], personDetails: details }
    );
    expect(await screen.findByText('Calendar events could not be loaded.')).toBeTruthy();
    expect(screen.getByText('Anniversary · Morgan')).toBeTruthy();
  });

  it('renders one shared-anniversary card with the first Person and opens that profile', async () => {
    vi.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-11-30T12:00:00Z'));
    const user = userEvent.setup();
    const firstPerson: PersonPreview = {
      id: 'person-avery',
      displayName: 'Avery',
      avatarUrl: 'data:image/png;base64,c3ludGhldGlj'
    };
    const secondPerson: PersonPreview = { id: 'person-morgan', displayName: 'Morgan' };
    const onPersonSelect = vi.fn();
    renderCalendar(
      [],
      false,
      undefined,
      {
        people: [firstPerson, secondPerson],
        personDetails: [
          {
            personId: firstPerson.id,
            relationshipLabel: 'Spouse',
            anniversary: { monthDay: '12-01', year: 2018 }
          },
          {
            personId: secondPerson.id,
            relationshipLabel: 'Spouse',
            anniversary: { monthDay: '12-01', year: 2018 }
          }
        ],
        peopleGroups: [{
          id: 'marriage',
          label: 'Marriage',
          memberIds: [firstPerson.id, secondPerson.id]
        }],
        onPersonSelect
      }
    );

    await user.click(screen.getByRole('button', { name: 'Week' }));
    const anniversaries = screen.getAllByRole('button', { name: /Anniversary for Avery & Morgan/ });
    expect(anniversaries).toHaveLength(1);
    expect(anniversaries[0]?.querySelector('.calendar-event__occasion-avatar img')?.getAttribute('src'))
      .toBe(firstPerson.avatarUrl);
    await user.click(anniversaries[0]!);
    expect(onPersonSelect).toHaveBeenCalledWith(firstPerson.id);
  });

  it('filters occasions by the selected range and sorts all-day occasions before timed events', async () => {
    vi.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-11-30T08:00:00Z'));
    const user = userEvent.setup();
    const person: PersonPreview = { id: 'person-jordan', displayName: 'Jordan' };
    const source = { id: 'calendar', name: 'Home', url: 'https://p.icloud.com/a' };
    const fetchMock = vi.fn().mockResolvedValue(response({
      events: [
        event('timed', 'Timed event', 'calendar', Date.parse('2026-12-01T12:00:00Z')),
        event('all-day', 'All-day event', 'calendar', Date.parse('2026-12-01T00:00:00Z'), true)
      ],
      issueCount: 0
    }));
    vi.stubGlobal('fetch', fetchMock);
    renderCalendar(
      [source],
      true,
      undefined,
      {
        people: [person],
        personDetails: [{ personId: person.id, birthday: { monthDay: '12-02' } }]
      }
    );

    expect(screen.queryByText('Birthday · Jordan')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Week' }));
    expect(await screen.findByText('Birthday · Jordan')).toBeTruthy();
    const weekList = screen.getByRole('list', { name: 'Coming Up items for week' });
    expect([...weekList.querySelectorAll('.calendar-event__details strong')].map(node => node.textContent))
      .toEqual(['All-day event', 'Timed event', 'Birthday · Jordan']);
    expect(screen.getByText('In 2 days')).toBeTruthy();
  });

  it('shows Add calendars only after sources finish loading and opens existing settings', async () => {
    const user = userEvent.setup();
    const onOpenSetup = vi.fn();
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const view = renderCalendar([], false, onOpenSetup, { sourcesLoading: true });

    expect(screen.getByText('Loading calendar sources…')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Add calendars' })).toBeNull();
    view.rerender(
      <CalendarAgendaSection
        sources={[]}
        timeZone="UTC"
        readerEnabled={false}
        showCalendarEvents
        sourcesLoading={false}
        people={[]}
        personDetails={[]}
        peopleGroups={[]}
        onPersonSelect={vi.fn()}
        onOpenSetup={onOpenSetup}
      />
    );
    expect(screen.getByRole('button', { name: /Add calendars/ })).toBeTruthy();
    expect(screen.getByRole('group', { name: 'Coming Up date range' })).toBeTruthy();
    expectNoCalendarSettingsInstructions();
    expectNoCalendarOuterCard();
    await user.click(screen.getByRole('button', { name: /Add calendars/ }));
    expect(onOpenSetup).toHaveBeenCalledTimes(1);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('distinguishes configured but disabled calendars and offers management, not setup', () => {
    renderCalendar(
      [{ id: 'disabled', name: 'Disabled', url: 'https://p.icloud.com/a', enabled: false }],
      false,
      vi.fn()
    );
    expect(screen.getByText('No calendars are enabled')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Manage calendars' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Add calendars' })).toBeNull();
    expect(screen.getByRole('group', { name: 'Coming Up date range' })).toBeTruthy();
    expectNoCalendarSettingsInstructions();
  });

  it('shows loading and range-specific event-sized empty states', async () => {
    const user = userEvent.setup();
    let resolveRead!: (value: Response) => void;
    const fetchMock = vi.fn(() => new Promise<Response>(resolve => {
      resolveRead = resolve;
    }));
    vi.stubGlobal('fetch', fetchMock);
    renderCalendar([{ id: 'calendar', name: 'Home', url: 'https://p.icloud.com/a' }]);

    const loadingStatus = screen.getByText('Loading calendar events…').closest('[role="status"]');
    expect(loadingStatus?.classList.contains('calendar-event--status')).toBe(true);
    expect(loadingStatus?.getAttribute('aria-live')).toBe('polite');
    expect(screen.getByText('Loading calendar events…')).toBeTruthy();
    expect(screen.getByRole('group', { name: 'Coming Up date range' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Today' }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByRole('button', { name: 'Today' }).getAttribute('title')).toBe('Today');
    expectNoCalendarSettingsInstructions();
    expectNoCalendarOuterCard();
    await act(async () => {
      resolveRead(response({ events: [], issueCount: 0 }));
      await Promise.resolve();
    });
    expect(await screen.findByText('No upcoming occasions or calendar events in this range.')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Week' }));
    expect(screen.getByText('No upcoming occasions or calendar events in this range.')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Month' }));
    expect(screen.getByText('No upcoming occasions or calendar events in this range.')).toBeTruthy();
    expect(screen.getByRole('status').classList.contains('calendar-agenda-empty')).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expectNoCalendarSettingsInstructions();
  });

  it('keeps visible events while refreshing and labels their last update time', async () => {
    vi.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-11-14T10:00:00Z'));
    const source = { id: 'calendar', name: 'Synthetic', url: 'https://p.icloud.com/a' };
    const firstEvent = event('visible', 'Synthetic visible event', source.id, Date.parse('2026-11-14T12:00:00Z'));
    let resolveRefresh!: (value: Response) => void;
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(response({ events: [firstEvent], issueCount: 0 }))
      .mockImplementationOnce(() => new Promise<Response>(resolve => {
        resolveRefresh = resolve;
      }));
    vi.stubGlobal('fetch', fetchMock);
    const view = renderCalendar([source]);
    expect(await screen.findByText(firstEvent.title)).toBeTruthy();

    view.rerender(
      <CalendarAgendaSection
        sources={[{ ...source }]}
        timeZone="UTC"
        readerEnabled
        showCalendarEvents
        sourcesLoading={false}
        people={[]}
        personDetails={[]}
        peopleGroups={[]}
        onPersonSelect={vi.fn()}
      />
    );

    expect(screen.getByText(firstEvent.title)).toBeTruthy();
    expect(screen.getByRole('status').textContent).toMatch(
      /^Showing stale events · last updated .+ \(.+\) while updating\.$/
    );
    expect(screen.queryByText('Loading calendar events…')).toBeNull();
    expect(screen.getByRole('list', { name: 'Coming Up items for today' })).toBeTruthy();

    await act(async () => {
      resolveRefresh(response({ events: [firstEvent], issueCount: 0 }));
      await Promise.resolve();
    });
    await waitFor(() => expect(screen.queryByText(/Showing stale events from .* while updating\./)).toBeNull());
  });

  it('does not reuse cached events after the calendar selection changes', async () => {
    const oldSource = { id: 'old', name: 'Old', url: 'https://p.icloud.com/old' };
    const newSource = { id: 'new', name: 'New', url: 'https://p.icloud.com/new' };
    const oldEvent = event('old-event', 'Synthetic prior selection event', oldSource.id, Date.now() + 60_000);
    const newEvent = event('new-event', 'Synthetic current selection event', newSource.id, Date.now() + 90_000);
    let resolveNewRead!: (value: Response) => void;
    const fetchMock = vi.fn((_input: RequestInfo | URL, init?: RequestInit) => {
      const request = JSON.parse(String(init?.body)) as { source: CalendarSource };
      return request.source.id === oldSource.id
        ? Promise.resolve(response({ events: [oldEvent], issueCount: 0 }))
        : new Promise<Response>(resolve => {
          resolveNewRead = resolve;
        });
    });
    vi.stubGlobal('fetch', fetchMock);
    const view = renderCalendar([oldSource]);
    expect(await screen.findByText(oldEvent.title)).toBeTruthy();

    view.rerender(
      <CalendarAgendaSection
        sources={[newSource]}
        timeZone="UTC"
        readerEnabled
        showCalendarEvents
        sourcesLoading={false}
        people={[]}
        personDetails={[]}
        peopleGroups={[]}
        onPersonSelect={vi.fn()}
      />
    );

    expect(screen.queryByText(oldEvent.title)).toBeNull();
    expect(screen.getByText('Loading calendar events…')).toBeTruthy();
    expect(screen.queryByText('Showing stale events')).toBeNull();
    await act(async () => {
      resolveNewRead(response({ events: [newEvent], issueCount: 0 }));
      await Promise.resolve();
    });
    expect(screen.getByText(newEvent.title)).toBeTruthy();
  });

  it('uses identical calendar outlines with the requested Today, Week, and Month marks', () => {
    renderCalendar([{ id: 'calendar', name: 'Home', url: 'https://p.icloud.com/a' }], false);
    const buttons = ['Today', 'Week', 'Month'].map(name =>
      screen.getByRole('button', { name })
    );
    const icons = buttons.map(button => button.querySelector('svg'));
    expect(icons.every(Boolean)).toBe(true);
    expect(icons.map(icon => icon?.getAttribute('viewBox'))).toEqual([
      '0 0 24 24',
      '0 0 24 24',
      '0 0 24 24'
    ]);
    expect(icons.map(icon => [...icon!.children].slice(0, 2).map(shape => shape.outerHTML)))
      .toEqual([0, 1, 2].map(() => [
        '<rect x="3.5" y="5.5" width="17" height="16" rx="2.5"></rect>',
        '<path d="M8 3.75v3.5M16 3.75v3.5M3.75 10.25h16.5"></path>'
      ]));
    expect(icons.map(icon => icon?.querySelectorAll('.calendar-range-icon__dot').length))
      .toEqual([1, 7, 12]);
    expect(icons[0]?.querySelector('.calendar-range-icon__dot')?.getAttribute('r')).toBe('3');
  });

  it('derives Today, Week, and Month from one loaded month window', async () => {
    vi.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-11-08T12:00:00Z'));
    const user = userEvent.setup();
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      const request = JSON.parse(String(init?.body)) as {
        source: CalendarSource;
        now: number;
        rangeStart: number;
        rangeEnd: number;
      };
      expect(Number.isSafeInteger(request.now)).toBe(true);
      expect(request.rangeStart).toBe(Date.parse('2026-11-08T00:00:00Z'));
      expect(request.rangeEnd).toBe(Date.parse('2026-12-08T00:00:00Z'));
      if (request.source.id === 'first') {
        return response({
          events: [
            event('later', 'Later tomorrow', 'first', Date.parse('2026-11-09T09:00:00Z')),
            event('today', 'Later today', 'first', Date.parse('2026-11-08T13:00:00Z'))
          ],
          issueCount: 0
        });
      }
      const allDay = event('all-day', 'All day tomorrow', 'second', Date.parse('2026-11-09T00:00:00Z'), true);
      const inProgress = {
        ...event('in-progress', 'In-progress event', 'second', Date.parse('2026-11-08T11:30:00Z')),
        endsAt: Date.parse('2026-11-08T12:30:00Z')
      };
      return response({
        events: [
          inProgress,
          allDay
        ],
        issueCount: 0
      });
    });
    vi.stubGlobal('fetch', fetchMock);
    renderCalendar([
      { id: 'first', name: 'First', url: 'https://p.icloud.com/a' },
      { id: 'second', name: 'Second', url: 'https://p.icloud.com/b' }
    ]);

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    const todayList = screen.getByRole('list', { name: 'Coming Up items for today' });
    expect([...todayList.querySelectorAll('.calendar-event strong')].map(element => element.textContent)).toEqual([
      'In-progress event',
      'Later today'
    ]);
    expect(todayList.querySelectorAll('.calendar-event')).toHaveLength(2);
    expect(screen.getByRole('button', { name: 'Today' }).getAttribute('aria-pressed')).toBe('true');

    await user.click(screen.getByRole('button', { name: 'Week' }));
    const weekList = screen.getByRole('list', { name: 'Coming Up items for week' });
    expect([...weekList.querySelectorAll('.calendar-event strong')].map(element => element.textContent)).toEqual([
      'In-progress event',
      'Later today',
      'All day tomorrow',
      'Later tomorrow'
    ]);
    expect(weekList.querySelectorAll('.calendar-event')).toHaveLength(4);
    expect(screen.getByText('Week · Nov 8–14')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Week' }).getAttribute('aria-pressed')).toBe('true');
    await user.click(screen.getByRole('button', { name: 'Month' }));
    expect(screen.getByRole('list', { name: 'Coming Up items for month' })).toBeTruthy();
    expect(screen.getByText('Month · Nov 8–Dec 7')).toBeTruthy();
    expect(fetchMock).toHaveBeenCalledTimes(2);

    const list = screen.getByRole('list', { name: 'Coming Up items for month' });
    expect([...list.querySelectorAll('.calendar-event strong')].map(element => element.textContent)).toEqual([
      'In-progress event',
      'Later today',
      'All day tomorrow',
      'Later tomorrow'
    ]);
    expect(list.querySelectorAll('.calendar-event')).toHaveLength(4);
    expect(list.textContent).toContain('Nov 8 · 11:30 AM–12:30 PM');
    expect(list.textContent).toContain('Nov 8 · 1:00 PM–1:30 PM');
    expect(list.textContent).toContain('Nov 9 · All day');
    expectNoCalendarSettingsInstructions();
    expectNoCalendarOuterCard();
  });

  it('updates ended-today styling across ranges from the clock without rereading feeds', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-11-30T14:29:30Z'));
    const source = { id: 'calendar', name: 'Synthetic', url: 'https://p.icloud.com/a' };
    const recentlyEnded = {
      ...event('ended', 'Synthetic event ending soon', source.id, Date.parse('2026-11-30T14:00:00Z')),
      endsAt: Date.parse('2026-11-30T14:30:00Z')
    };
    const endingLater = {
      ...event('ongoing', 'Synthetic event still ongoing', source.id, Date.parse('2026-11-30T14:00:00Z')),
      endsAt: Date.parse('2026-11-30T14:31:00Z')
    };
    const fetchMock = vi.fn().mockResolvedValue(response({
      events: [recentlyEnded, endingLater],
      issueCount: 0
    }));
    vi.stubGlobal('fetch', fetchMock);
    renderCalendar([source]);

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(screen.getByText(recentlyEnded.title)).toBeTruthy();
    const endedRow = screen.getByText(recentlyEnded.title).closest('.calendar-event');
    const ongoingRow = screen.getByText(endingLater.title).closest('.calendar-event');
    expect(endedRow).toBeTruthy();
    expect(ongoingRow).toBeTruthy();
    expect(endedRow?.classList.contains('calendar-event--past')).toBe(false);
    expect(ongoingRow?.classList.contains('calendar-event--past')).toBe(false);

    await act(async () => {
      vi.advanceTimersByTime(60_000);
    });
    expect(endedRow?.classList.contains('calendar-event--past')).toBe(true);
    expect(ongoingRow?.classList.contains('calendar-event--past')).toBe(false);

    await act(async () => {
      vi.setSystemTime(new Date('2026-11-30T14:31:00Z'));
      window.dispatchEvent(new Event('focus'));
    });
    expect(ongoingRow?.classList.contains('calendar-event--past')).toBe(true);

    for (const range of ['Week', 'Month'] as const) {
      fireEvent.click(screen.getByRole('button', { name: range }));
      const eventList = screen.getByRole('list', { name: `Coming Up items for ${range.toLowerCase()}` });
      expect(eventList.querySelectorAll('.calendar-event--past')).toHaveLength(2);
    }
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('keeps successful events when a source fails and retries only after user action', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
    vi.setSystemTime(new Date('2026-11-30T12:00:00Z'));
    const user = userEvent.setup();
    const now = Date.now();
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      const request = JSON.parse(String(init?.body)) as { source: CalendarSource };
      if (request.source.id === 'broken') return response({ error: 'unavailable' }, 502);
      return response({
        events: [
          event('later', '<img src=x> afternoon', 'home', now + 2 * 60 * 60_000),
          event('earlier', 'Morning appointment', 'home', now)
        ],
        issueCount: 0
      });
    });
    vi.stubGlobal('fetch', fetchMock);
    renderCalendar([
      { id: 'home', name: 'Home', url: 'https://p.icloud.com/a' },
      { id: 'broken', name: 'Backup', url: 'https://p.icloud.com/b' }
    ]);

    expect(await screen.findByText('Morning appointment')).toBeTruthy();
    expect(screen.getByText('<img src=x> afternoon')).toBeTruthy();
    expect(screen.queryByRole('img')).toBeNull();
    expect(screen.getByText('Some calendars could not be loaded.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Retry calendars' })).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Calendar error details' }));
    const diagnostics = screen.getByRole('dialog', { name: 'Calendar error details' });
    expect(within(diagnostics).getByRole('button', { name: 'Export calendar diagnostics' })).toBeTruthy();
    await user.click(within(diagnostics).getByRole('button', { name: 'Close Calendar error details' }));
    expect(fetchMock).toHaveBeenCalledTimes(2);

    expectNoCalendarOuterCard();
    await user.click(screen.getByRole('button', { name: 'Retry calendars' }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(4));
    expect(screen.getByRole('button', { name: 'Retry calendars' })).toBeTruthy();
    expectNoCalendarOuterCard();
  });

  it('retries one transient reader failure and clears the error after recovery', async () => {
    const values = installCalendarDiagnosticStorage();
    const source = { id: 'home', name: 'Home', url: 'https://p.icloud.com/private' };
    const recovered = event('recovered', 'Synthetic recovered event', source.id, Date.now() + 60_000);
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(response({ error: 'temporary failure' }, 503, { 'retry-after': '0' }))
      .mockResolvedValueOnce(response({ events: [recovered], issueCount: 0 }));
    vi.stubGlobal('fetch', fetchMock);
    renderCalendar([source]);

    expect(await screen.findByText(recovered.title)).toBeTruthy();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(screen.queryByText('Calendar events could not be loaded.')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull();
    const stored = JSON.parse(values.get(CALENDAR_DIAGNOSTICS_STORAGE_KEY) ?? '{"entries":[]}') as {
      entries: Array<Record<string, unknown>>;
    };
    expect(stored.entries.some(entry =>
      entry.event === 'retry_scheduled'
      && entry.retryAfterSource === 'delay-seconds'
      && entry.retryAfterDelayMs === 0
      && entry.retryDelayMs === 0
      && entry.retryDecision === 'scheduled'
    )).toBe(true);
    expect(stored.entries.some(entry => entry.event === 'retry_started')).toBe(true);
    expect(stored.entries.some(entry =>
      entry.event === 'request_completed' && entry.attemptNumber === 2
    )).toBe(true);
    const correlationIds = stored.entries
      .filter(entry => entry.event === 'request_started')
      .map(entry => entry.correlationId);
    expect(correlationIds.length).toBeGreaterThanOrEqual(2);
    expect(new Set(correlationIds).size).toBe(1);
  });

  it('retries one transient browser network failure', async () => {
    const source = { id: 'home', name: 'Home', url: 'https://p.icloud.com/private' };
    const recovered = event('network-recovered', 'Synthetic network recovery', source.id, Date.now() + 60_000);
    const fetchMock = vi.fn()
      .mockRejectedValueOnce(new TypeError('Network request failed'))
      .mockResolvedValueOnce(response({ events: [recovered], issueCount: 0 }));
    vi.stubGlobal('fetch', fetchMock);
    renderCalendar([source]);

    expect(await screen.findByText(recovered.title)).toBeTruthy();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(screen.queryByText('Calendar events could not be loaded.')).toBeNull();
  });

  it('waits the full valid delay-seconds value', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
    const now = Date.parse('2026-11-14T10:00:00Z');
    vi.setSystemTime(now);
    const source = { id: 'home', name: 'Home', url: 'https://p.icloud.com/private' };
    const recovered = event('retry-seconds', 'Synthetic Retry-After event', source.id, now + 60_000);
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(response({ error: 'temporary failure' }, 503, { 'retry-after': '1' }))
      .mockResolvedValueOnce(response({ events: [recovered], issueCount: 0 }));
    vi.stubGlobal('fetch', fetchMock);
    renderCalendar([source]);

    await act(async () => {
      for (let index = 0; index < 5; index++) await Promise.resolve();
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(999);
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1);
      for (let index = 0; index < 5; index++) await Promise.resolve();
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(screen.getByText(recovered.title)).toBeTruthy();
  });

  it.each([
    new Date('2026-11-14T10:00:01Z').toUTCString(),
    'Saturday, 14-Nov-26 10:00:01 GMT',
    'Sat Nov 14 10:00:01 2026'
  ])('waits the full valid HTTP-date Retry-After value: %s', async retryAfter => {
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
    const now = Date.parse('2026-11-14T10:00:00Z');
    vi.setSystemTime(now);
    const source = { id: 'home', name: 'Home', url: 'https://p.icloud.com/private' };
    const recovered = event('retry-after-date', 'Synthetic Retry-After event', source.id, now + 60_000);
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(response({ error: 'temporary failure' }, 503, { 'retry-after': retryAfter }))
      .mockResolvedValueOnce(response({ events: [recovered], issueCount: 0 }));
    vi.stubGlobal('fetch', fetchMock);
    renderCalendar([source]);

    await act(async () => {
      for (let index = 0; index < 5; index++) await Promise.resolve();
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(999);
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1);
      for (let index = 0; index < 5; index++) await Promise.resolve();
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(screen.getByText(recovered.title)).toBeTruthy();
  });

  it.each([
    ['missing', undefined],
    ['malformed', '0.25']
  ])('uses the bounded backoff for a %s Retry-After value', async (_label, retryAfter) => {
    const values = installCalendarDiagnosticStorage();
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
    vi.spyOn(Math, 'random').mockReturnValue(0);
    const now = Date.parse('2026-11-14T10:00:00Z');
    vi.setSystemTime(now);
    const source = { id: 'home', name: 'Home', url: 'https://p.icloud.com/private' };
    const recovered = event('retry-fallback', 'Synthetic fallback recovery', source.id, now + 60_000);
    const headers = retryAfter === undefined ? {} : { 'retry-after': retryAfter };
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(response({ error: 'temporary failure' }, 503, headers))
      .mockResolvedValueOnce(response({ events: [recovered], issueCount: 0 }));
    vi.stubGlobal('fetch', fetchMock);
    renderCalendar([source]);

    await act(async () => {
      for (let index = 0; index < 5; index++) await Promise.resolve();
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(199);
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1);
      for (let index = 0; index < 5; index++) await Promise.resolve();
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(screen.getByText(recovered.title)).toBeTruthy();
    if (retryAfter !== undefined) {
      const entries = JSON.parse(values.get(CALENDAR_DIAGNOSTICS_STORAGE_KEY) ?? '{"entries":[]}') as {
        entries: Array<Record<string, unknown>>;
      };
      expect(entries.entries).toContainEqual(expect.objectContaining({
        event: 'retry_scheduled',
        retryAfterSource: 'malformed',
        retryDelayMs: 200,
        retryDecision: 'bounded-backoff'
      }));
      const scheduled = entries.entries.find(entry => entry.event === 'retry_scheduled');
      expect(scheduled).not.toHaveProperty('retryAfterDelayMs');
    }
  });

  it('bounds persistent transient failures and lets manual retry recover', async () => {
    const values = installCalendarDiagnosticStorage();
    const user = userEvent.setup();
    const source = { id: 'home', name: 'Home', url: 'https://p.icloud.com/private' };
    const recovered = event('manual-recovery', 'Synthetic manual recovery', source.id, Date.now() + 60_000);
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(response({ error: 'temporary failure' }, 503, { 'retry-after': '0' }))
      .mockResolvedValueOnce(response({ error: 'temporary failure' }, 503, { 'retry-after': '0' }))
      .mockResolvedValueOnce(response({ error: 'temporary failure' }, 503, { 'retry-after': '0' }))
      .mockResolvedValueOnce(response({ events: [recovered], issueCount: 0 }));
    vi.stubGlobal('fetch', fetchMock);
    renderCalendar([source]);

    expect(await screen.findByText('Calendar events could not be loaded.')).toBeTruthy();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(screen.getByRole('button', { name: 'Retry' })).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Retry' }));

    expect(await screen.findByText(recovered.title)).toBeTruthy();
    expect(fetchMock).toHaveBeenCalledTimes(4);
    expect(screen.queryByText('Calendar events could not be loaded.')).toBeNull();
    const stored = JSON.parse(values.get(CALENDAR_DIAGNOSTICS_STORAGE_KEY) ?? '{"entries":[]}') as {
      entries: Array<Record<string, unknown>>;
    };
    expect(stored.entries.some(entry =>
      entry.event === 'retry_exhausted' && entry.retryDecision === 'exhausted'
    )).toBe(true);
    expect(stored.entries.some(entry =>
      entry.event === 'request_completed' && entry.attemptNumber === 2
    )).toBe(true);
  });

  it.each([401, 403])('does not retry an upstream authentication failure (%i)', async upstreamStatus => {
    const fetchMock = vi.fn(async () => response({
      code: 'feed-http-rejected',
      upstreamStatus
    }, 502, { 'retry-after': '0' }));
    vi.stubGlobal('fetch', fetchMock);
    renderCalendar([{ id: 'home', name: 'Home', url: 'https://p.icloud.com/private' }]);

    expect(await screen.findByText('Calendar events could not be loaded.')).toBeTruthy();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: 'Calendar error details' }));
    const dialog = screen.getByRole('dialog', { name: 'Calendar error details' });
    expect(dialog.textContent).toContain(
      'The calendar server denied access to this feed. Check the saved link or its access settings.'
    );
    expect(dialog.textContent).toContain(`Calendar server HTTP status${upstreamStatus}`);
    expect(dialog.textContent).toContain('HTTP status502');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Close Calendar error details' }));
  });

  it.each([
    ['delay-seconds', '2'],
    ['HTTP-date', 'Sat, 14 Nov 2026 10:00:02 GMT']
  ])('does not shorten a Retry-After %s that exceeds the bounded wait', async (_kind, retryAfter) => {
    vi.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-11-14T10:00:00Z'));
    const fetchMock = vi.fn(async () => response(
      { error: 'temporary failure' },
      503,
      { 'retry-after': retryAfter }
    ));
    vi.stubGlobal('fetch', fetchMock);
    renderCalendar([{ id: 'home', name: 'Home', url: 'https://p.icloud.com/private' }]);

    expect(await screen.findByText('Calendar events could not be loaded.')).toBeTruthy();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: 'Retry' })).toBeTruthy();
  });

  it('applies the selected date range when an in-flight calendar read completes', async () => {
    vi.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-11-08T12:00:00Z'));
    let resolveRead!: (value: Response) => void;
    const fetchMock = vi.fn(() => new Promise<Response>(resolve => {
      resolveRead = resolve;
    }));
    vi.stubGlobal('fetch', fetchMock);
    renderCalendar([{ id: 'home', name: 'Home', url: 'https://p.icloud.com/private' }]);

    fireEvent.click(screen.getByRole('button', { name: 'Week' }));
    await act(async () => {
      resolveRead(response({
        events: [
          event('next-week', 'Synthetic next week event', 'home', Date.parse('2026-11-09T12:00:00Z'))
        ],
        issueCount: 0
      }));
      await Promise.resolve();
    });

    expect(screen.getByText('Synthetic next week event')).toBeTruthy();
    expect(screen.getByRole('list', { name: 'Coming Up items for week' })).toBeTruthy();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('ignores a cancelled source request after the calendar selection changes', async () => {
    let resolveOldRead!: (value: Response) => void;
    const oldSource = { id: 'old', name: 'Old', url: 'https://p.icloud.com/old' };
    const newSource = { id: 'new', name: 'New', url: 'https://p.icloud.com/new' };
    const newEvent = event('new-event', 'Synthetic new calendar event', newSource.id, Date.now() + 60_000);
    const fetchMock = vi.fn((_input: RequestInfo | URL, init?: RequestInit) => {
      const request = JSON.parse(String(init?.body)) as { source: CalendarSource };
      if (request.source.id === oldSource.id) {
        return new Promise<Response>(resolve => {
          resolveOldRead = resolve;
        });
      }
      return Promise.resolve(response({ events: [newEvent], issueCount: 0 }));
    });
    vi.stubGlobal('fetch', fetchMock);
    const view = renderCalendar([oldSource]);

    view.rerender(
      <CalendarAgendaSection
        sources={[newSource]}
        timeZone="UTC"
        readerEnabled
        showCalendarEvents
        sourcesLoading={false}
        people={[]}
        personDetails={[]}
        peopleGroups={[]}
        onPersonSelect={vi.fn()}
      />
    );

    expect(await screen.findByText(newEvent.title)).toBeTruthy();
    await act(async () => {
      resolveOldRead(response({
        events: [event('old-event', 'Synthetic obsolete calendar event', oldSource.id, Date.now() + 60_000)],
        issueCount: 0
      }));
      await Promise.resolve();
    });
    expect(screen.queryByText('Synthetic obsolete calendar event')).toBeNull();
    expect(screen.getByText(newEvent.title)).toBeTruthy();
  });

  it('records safe cancellation and cache-scope diagnostics when selections change', async () => {
    const values = installCalendarDiagnosticStorage();

    const oldSource = {
      id: 'acct_PRIVATE_ACCOUNT_7429',
      name: 'SECRET_CALENDAR_TITLE',
      url: 'https://p.icloud.com/private-path?token=SECRET_QUERY_123&key=SECRET_FEED_KEY_456'
    };
    const pendingSource = { id: 'pending-source', name: 'Pending', url: 'https://p.icloud.com/pending' };
    const newSource = { id: 'new-source', name: 'New', url: 'https://p.icloud.com/new' };
    const oldEvent = event('old-event', 'SECRET_EVENT_TITLE', oldSource.id, Date.now() + 60_000);
    const newEvent = event('new-event', 'Synthetic selected calendar event', newSource.id, Date.now() + 60_000);
    const fetchMock = vi.fn((_input: RequestInfo | URL, init?: RequestInit) => {
      const request = JSON.parse(String(init?.body)) as { source: CalendarSource };
      if (request.source.id === pendingSource.id) {
        return new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')), {
            once: true
          });
        });
      }
      if (request.source.id === oldSource.id) {
        return Promise.resolve(response({ events: [oldEvent], issueCount: 0 }));
      }
      return Promise.resolve(response({ events: [newEvent], issueCount: 0 }));
    });
    vi.stubGlobal('fetch', fetchMock);
    const view = renderCalendar([oldSource]);

    expect(await screen.findByText(oldEvent.title)).toBeTruthy();
    view.rerender(
      <CalendarAgendaSection
        sources={[oldSource]}
        timeZone="America/Los_Angeles"
        readerEnabled
        showCalendarEvents
        sourcesLoading={false}
        people={[]}
        personDetails={[]}
        peopleGroups={[]}
        onPersonSelect={vi.fn()}
      />
    );
    await waitFor(() => {
      const entries = JSON.parse(values.get(CALENDAR_DIAGNOSTICS_STORAGE_KEY) ?? '{"entries":[]}') as {
        entries: Array<Record<string, unknown>>;
      };
      expect(entries.entries.some(entry =>
        entry.event === 'cache_checked'
        && entry.selectionScopeMatched === true
        && entry.timeZoneScopeMatched === false
      )).toBe(true);
    });
    const callsBeforePending = fetchMock.mock.calls.length;
    view.rerender(
      <CalendarAgendaSection
        sources={[pendingSource]}
        timeZone="America/Los_Angeles"
        readerEnabled
        showCalendarEvents
        sourcesLoading={false}
        people={[]}
        personDetails={[]}
        peopleGroups={[]}
        onPersonSelect={vi.fn()}
      />
    );
    await waitFor(() => expect(fetchMock.mock.calls.length).toBeGreaterThan(callsBeforePending));
    view.rerender(
      <CalendarAgendaSection
        sources={[newSource]}
        timeZone="America/Los_Angeles"
        readerEnabled
        showCalendarEvents
        sourcesLoading={false}
        people={[]}
        personDetails={[]}
        peopleGroups={[]}
        onPersonSelect={vi.fn()}
      />
    );
    expect(await screen.findByText(newEvent.title)).toBeTruthy();
    await waitFor(() => {
      const stored = JSON.parse(values.get(CALENDAR_DIAGNOSTICS_STORAGE_KEY) ?? '{"entries":[]}') as {
        entries: Array<Record<string, unknown>>;
      };
      expect(stored.entries.some(entry => entry.event === 'request_cancelled')).toBe(true);
      expect(stored.entries.some(entry => entry.event === 'obsolete_result_rejected')).toBe(true);
    });

    const stored = values.get(CALENDAR_DIAGNOSTICS_STORAGE_KEY) ?? '';
    expect(stored).not.toContain('SECRET_CALENDAR_TITLE');
    expect(stored).not.toContain('SECRET_QUERY_123');
    expect(stored).not.toContain('SECRET_FEED_KEY_456');
    expect(stored).not.toContain('PRIVATE_ACCOUNT_7429');
    expect(stored).not.toContain('SECRET_EVENT_TITLE');
    const selectionChange = JSON.parse(stored) as { entries: Array<Record<string, unknown>> };
    const persistedAliases = selectionChange.entries
      .map(entry => entry.selectionId)
      .filter((id): id is string => typeof id === 'string');
    expect(persistedAliases.length).toBeGreaterThan(0);
    expect(persistedAliases.every(id => /^cal_[0-9a-f]{32}$/.test(id))).toBe(true);
    expect(persistedAliases).not.toContain(oldSource.id);
    const exported = formatCalendarDiagnosticsExport(readCalendarDiagnostics().entries);
    expect(exported).not.toContain('SECRET_CALENDAR_TITLE');
    expect(exported).not.toContain('SECRET_QUERY_123');
    expect(exported).not.toContain('SECRET_FEED_KEY_456');
    expect(exported).not.toContain('PRIVATE_ACCOUNT_7429');
    expect(exported).not.toContain('SECRET_EVENT_TITLE');
    const cacheCheck = selectionChange.entries.filter(entry =>
      entry.event === 'cache_checked' && entry.selectionScopeMatched === false
    ).at(-1);
    expect(cacheCheck).toMatchObject({
      cacheScopeMatched: false,
      selectionScopeMatched: false,
      timeZoneScopeMatched: true,
      coverageScopeMatched: true
    });
    const timeZoneCheck = selectionChange.entries.find(entry =>
      entry.event === 'cache_checked'
      && entry.selectionScopeMatched === true
      && entry.timeZoneScopeMatched === false
    );
    expect(timeZoneCheck).toMatchObject({
      cacheScopeMatched: false,
      selectionScopeMatched: true,
      timeZoneScopeMatched: false,
      coverageScopeMatched: false
    });
  });

  it('cancels a pending retry when the calendar selection changes', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
    vi.setSystemTime(new Date('2026-11-14T10:00:00Z'));
    const oldSource = { id: 'old', name: 'Old', url: 'https://p.icloud.com/old' };
    const newSource = { id: 'new', name: 'New', url: 'https://p.icloud.com/new' };
    const newEvent = event('new-event', 'Synthetic selected calendar event', newSource.id, Date.now() + 60_000);
    const fetchMock = vi.fn((_input: RequestInfo | URL, init?: RequestInit) => {
      const request = JSON.parse(String(init?.body)) as { source: CalendarSource };
      return Promise.resolve(request.source.id === oldSource.id
        ? response({ error: 'temporary failure' }, 503, { 'retry-after': '1' })
        : response({ events: [newEvent], issueCount: 0 }));
    });
    vi.stubGlobal('fetch', fetchMock);
    const view = renderCalendar([oldSource]);

    await act(async () => {
      for (let index = 0; index < 5; index++) await Promise.resolve();
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    view.rerender(
      <CalendarAgendaSection
        sources={[newSource]}
        timeZone="UTC"
        readerEnabled
        showCalendarEvents
        sourcesLoading={false}
        people={[]}
        personDetails={[]}
        peopleGroups={[]}
        onPersonSelect={vi.fn()}
      />
    );
    await act(async () => {
      for (let index = 0; index < 5; index++) await Promise.resolve();
    });
    expect(screen.getByText(newEvent.title)).toBeTruthy();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1_000);
      for (let index = 0; index < 5; index++) await Promise.resolve();
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(screen.queryByText('Calendar events could not be loaded.')).toBeNull();
    expect(screen.queryByText('No upcoming occasions or calendar events in this range.')).toBeNull();
  });

  it('cancels a pending retry when the component unmounts', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
    vi.setSystemTime(new Date('2026-11-14T10:00:00Z'));
    const source = { id: 'home', name: 'Home', url: 'https://p.icloud.com/home' };
    const fetchMock = vi.fn(async () => response(
      { error: 'temporary failure' },
      503,
      { 'retry-after': '1' }
    ));
    vi.stubGlobal('fetch', fetchMock);
    const view = renderCalendar([source]);
    await act(async () => {
      for (let index = 0; index < 5; index++) await Promise.resolve();
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    view.unmount();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1_000);
      for (let index = 0; index < 5; index++) await Promise.resolve();
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('ignores an obsolete time-zone request after the local time zone changes', async () => {
    vi.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-11-14T10:00:00Z'));
    let resolveOldRead!: (value: Response) => void;
    const source = { id: 'calendar', name: 'Home', url: 'https://p.icloud.com/home' };
    const newEvent = event('timezone-event', 'Synthetic updated time-zone event', source.id, Date.parse('2026-11-14T18:00:00Z'));
    const fetchMock = vi.fn((_input: RequestInfo | URL, init?: RequestInit) => {
      const request = JSON.parse(String(init?.body)) as { timeZone: string };
      if (request.timeZone === 'UTC') {
        return new Promise<Response>(resolve => {
          resolveOldRead = resolve;
        });
      }
      return Promise.resolve(response({ events: [newEvent], issueCount: 0 }));
    });
    vi.stubGlobal('fetch', fetchMock);
    const view = renderCalendar([source]);

    view.rerender(
      <CalendarAgendaSection
        sources={[source]}
        timeZone="America/Los_Angeles"
        readerEnabled
        showCalendarEvents
        sourcesLoading={false}
        people={[]}
        personDetails={[]}
        peopleGroups={[]}
        onPersonSelect={vi.fn()}
      />
    );

    expect(await screen.findByText(newEvent.title)).toBeTruthy();
    await act(async () => {
      resolveOldRead(response({
        events: [event('obsolete-timezone', 'Synthetic obsolete time-zone event', source.id, Date.parse('2026-11-14T18:00:00Z'))],
        issueCount: 0
      }));
      await Promise.resolve();
    });
    expect(screen.queryByText('Synthetic obsolete time-zone event')).toBeNull();
    expect(screen.getByText(newEvent.title)).toBeTruthy();
  });

  it.each([
    ['reader-unavailable', 'The Calendar reader could not be reached.'],
    ['invalid-request', 'The calendar request was rejected as invalid.'],
    ['url-not-allowed', 'The saved link is not an allowed public iCloud feed URL.'],
    ['redirect-not-allowed', 'The feed redirected outside the allowed public iCloud host policy.'],
    ['url-target-not-public', 'The feed host resolved to a non-public network address and was blocked.'],
    ['dns-resolution-failed', 'The allowed feed host could not be resolved on this network.'],
    ['upstream-timeout', 'The calendar server did not respond before the reader timed out.'],
    ['upstream-tls-failed', 'A secure connection to the calendar server could not be established.'],
    ['upstream-network-failed', 'The calendar server could not be reached from this network.'],
    ['feed-http-rejected', 'The calendar server returned an unsuccessful HTTP response.'],
    ['feed-type-rejected', 'The calendar server response was not identified as a calendar feed.'],
    ['feed-too-large', 'The calendar feed exceeded the reader size limit.'],
    ['redirect-limit', 'The feed exceeded the redirect limit.'],
    ['feed-retrieval-failed', 'The reader was reached, but the calendar feed could not be retrieved.'],
    ['feed-parse-failed', 'The feed was retrieved, but its calendar data could not be parsed.'],
    ['feed-expansion-limit', 'The calendar feed contains too many events to process safely for this date range.']
  ])('reports safe %s diagnostics', async (code, message) => {
    vi.stubGlobal('fetch', vi.fn(async () => response({ code, error: 'safe generic error' }, 422)));
    renderCalendar([{ id: 'home', name: 'Home', url: 'https://p.icloud.com/private' }]);

    expect(await screen.findByText('Calendar events could not be loaded.')).toBeTruthy();
    expect(screen.queryByText(message)).toBeNull();
    expectDiagnostic(`Code: ${code} · HTTP 422`, message);
    expect(screen.getByRole('button', { name: 'Retry' })).toBeTruthy();
    expect(screen.queryByRole('group', { name: 'Coming Up date range' })).toBeTruthy();
    expectNoCalendarSettingsInstructions();
    expectNoCalendarOuterCard();
  });

  it('classifies browser network failure without claiming the reader returned an HTTP response', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => {
      throw new TypeError('Network request failed');
    }));
    renderCalendar([{ id: 'home', name: 'Home', url: 'https://p.icloud.com/private' }]);

    expect(await screen.findByText('Calendar events could not be loaded.')).toBeTruthy();
    expect(screen.queryByText('The browser could not connect to the Calendar reader.')).toBeNull();
    expect(screen.getByRole('button', { name: 'Calendar error details' })).toBeTruthy();
    expectDiagnostic('Code: reader-network-failed', 'The browser could not connect to the Calendar reader.');
    expectNoCalendarSettingsInstructions();
  });

  it('classifies a non-JSON service failure by HTTP status without exposing its body', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(
      '<html>upstream response</html>',
      {
        status: 503,
        headers: {
          'content-type': 'text/html',
          'cf-ray': 'a5b065bcd9fadc42-EWR'
        }
      }
    )));
    renderCalendar([{ id: 'home', name: 'Home', url: 'https://p.icloud.com/private' }]);

    expect(await screen.findByText('Calendar events could not be loaded.')).toBeTruthy();
    expect(screen.queryByText('The Calendar service returned a temporary server error.')).toBeNull();
    expectDiagnostic('Code: reader-http-failed · HTTP 503 · Ray ID: a5b065bcd9fadc42-EWR',
      'The Calendar service returned a temporary server error.');
    expect(screen.queryByText(/upstream response/)).toBeNull();
  });

  it('sends and displays the safe Calendar request correlation ID', async () => {
    const requestId = 'c3b19aa7-9e44-4c5f-9f7d-26770998f56a';
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => response(
      { error: 'safe generic error' },
      503,
      { 'x-tend-calendar-request-id': requestId }
    ));
    vi.stubGlobal('fetch', fetchMock);
    renderCalendar([{ id: 'home', name: 'Home', url: 'https://p.icloud.com/private' }]);

    expect(await screen.findByText('Calendar events could not be loaded.')).toBeTruthy();
    const init = fetchMock.mock.calls[0]?.[1] as RequestInit;
    const headers = new Headers(init.headers);
    for (const header of [
      'x-tend-calendar-request-id',
      'x-tend-calendar-correlation-id',
      'x-tend-calendar-attempt-id'
    ]) {
      expect(headers.get(header)).toMatch(
        /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
      );
    }
    expect(headers.get('x-tend-calendar-correlation-id'))
      .not.toBe(headers.get('x-tend-calendar-attempt-id'));
    expectDiagnostic(`Code: reader-http-failed · HTTP 503 · Request ID: ${requestId}`);
  });

  it('keeps logging failures from interrupting Calendar loading', async () => {
    const previousDescriptor = Object.getOwnPropertyDescriptor(window, 'localStorage');
    Object.defineProperty(window, 'localStorage', {
      configurable: true,
      value: {
        getItem: () => null,
        setItem: () => {
          throw new DOMException('Synthetic quota failure', 'QuotaExceededError');
        },
        removeItem: () => {}
      }
    });
    restoreCalendarDiagnosticStorage = () => {
      if (previousDescriptor) Object.defineProperty(window, 'localStorage', previousDescriptor);
      else Reflect.deleteProperty(window, 'localStorage');
    };
    vi.stubGlobal('fetch', vi.fn(async () => response(
      { error: 'safe generic error' },
      503,
      { 'retry-after': '2' }
    )));
    renderCalendar([{ id: 'home', name: 'Home', url: 'https://p.icloud.com/private' }]);

    expect(await screen.findByText('Calendar events could not be loaded.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Calendar error details' }));
    const dialog = screen.getByRole('dialog', { name: 'Calendar error details' });
    expect(dialog.textContent).toContain('Local diagnostics storage is unavailable');
    expect(screen.getByRole('button', { name: 'Retry' })).toBeTruthy();
  });

  it('omits malformed Cloudflare ray identifiers from diagnostics', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => response(
      { error: 'safe generic error' },
      503,
      { 'cf-ray': 'private-information' }
    )));
    renderCalendar([{ id: 'home', name: 'Home', url: 'https://p.icloud.com/private' }]);

    expect(await screen.findByText('Calendar events could not be loaded.')).toBeTruthy();
    expectDiagnostic('Code: reader-http-failed · HTTP 503');
    expect(screen.queryByText(/private-information/)).toBeNull();
  });

  it('keeps malformed successful responses classified as invalid reader responses', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(
      '<html>unexpected response</html>',
      { status: 200, headers: { 'content-type': 'text/html' } }
    )));
    renderCalendar([{ id: 'home', name: 'Home', url: 'https://p.icloud.com/private' }]);

    expect(await screen.findByText('Calendar events could not be loaded.')).toBeTruthy();
    expect(screen.queryByText('The Calendar reader returned an invalid response.')).toBeNull();
    expectDiagnostic('Code: reader-response-invalid · HTTP 200',
      'The Calendar reader returned an invalid response.');
    expect(screen.queryByText(/unexpected response/)).toBeNull();
  });

  it('reports a generic reader HTTP failure separately from feed retrieval errors', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => response(
      { error: 'safe generic error' },
      503
    )));
    renderCalendar([{ id: 'home', name: 'Home', url: 'https://p.icloud.com/private' }]);

    expect(await screen.findByText('Calendar events could not be loaded.')).toBeTruthy();
    expect(screen.queryByText('The Calendar service returned a temporary server error.')).toBeNull();
    expectDiagnostic('Code: reader-http-failed · HTTP 503',
      'The Calendar service returned a temporary server error.');
  });

  it('reports a malformed successful payload as a reader response error', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => response({ events: 'not-a-list', issueCount: 0 })));
    renderCalendar([{ id: 'home', name: 'Home', url: 'https://p.icloud.com/private' }]);

    expect(await screen.findByText('Calendar events could not be loaded.')).toBeTruthy();
    expect(screen.queryByText('The Calendar reader returned an invalid response.')).toBeNull();
    expectDiagnostic('Code: reader-response-invalid · HTTP 200',
      'The Calendar reader returned an invalid response.');
  });

  it('reports a browser-side request timeout with a code and no invented HTTP status', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('fetch', vi.fn((_input: RequestInfo | URL, init?: RequestInit) => new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')), { once: true });
    })));
    renderCalendar([{ id: 'home', name: 'Home', url: 'https://p.icloud.com/private' }]);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(20_000);
    });

    expect(screen.queryByText('The Calendar reader request timed out.')).toBeNull();
    expectDiagnostic('Code: reader-timeout', 'The Calendar reader request timed out.');
  });

  it('shows only safe byte-count metadata for an oversized feed', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => response({
      code: 'feed-too-large',
      error: 'Calendar feed failed.',
      feedBytes: 5_242_881,
      limitBytes: 5_242_880
    }, 502)));
    renderCalendar([{ id: 'home', name: 'Home', url: 'https://p.icloud.com/private' }]);

    expect(await screen.findByText('Calendar events could not be loaded.')).toBeTruthy();
    expect(screen.queryByText('The calendar feed exceeded the reader size limit.')).toBeNull();
    expectDiagnostic('Code: feed-too-large · HTTP 502', 'The calendar feed exceeded the reader size limit.');
    expect(screen.queryByText(/5,242,881|5,242,880/)).toBeNull();
  });

  it('removes a source’s events from view when that source is disabled', async () => {
    const fetchMock = vi.fn(async () => response({
      events: [event('event-1', 'A private synthetic appointment', 'home', Date.now())],
      issueCount: 0
    }));
    vi.stubGlobal('fetch', fetchMock);
    const sources: CalendarSource[] = [{
      id: 'home',
      name: 'Home',
      url: 'https://p.icloud.com/a',
      enabled: true
    }];
    const view = renderCalendar(sources);

    expect(await screen.findByText('A private synthetic appointment')).toBeTruthy();
    view.rerender(
      <CalendarAgendaSection
        sources={[{ ...sources[0]!, enabled: false }]}
        timeZone="UTC"
        readerEnabled
        showCalendarEvents
        sourcesLoading={false}
        people={[]}
        personDetails={[]}
        peopleGroups={[]}
        onPersonSelect={vi.fn()}
      />
    );

    expect(await screen.findByText('No calendars are enabled')).toBeTruthy();
    expectNoCalendarSettingsInstructions();
    expect(screen.queryByText('A private synthetic appointment')).toBeNull();
  });
});
