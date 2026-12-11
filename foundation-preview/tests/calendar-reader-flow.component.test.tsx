import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CalendarAgendaSection } from '../src/components/CalendarAgendaSection.tsx';
import { CalendarSourcesSettings } from '../src/components/CalendarSourcesSettings.tsx';
import { CONTROLLED_CALENDAR_TEST_URL } from '../src/domain/calendar-sources.ts';
import type { CalendarSource } from '../src/domain/calendar-sources.ts';
import { createLocalCalendarReaderServer } from '../local-calendar-reader.mjs';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function CalendarReaderHarness({ readerOrigin }: { readerOrigin: string }) {
  const [sources, setSources] = useState<CalendarSource[]>([{
    id: 'calendar-source-controlled-fixture',
    name: 'Controlled test calendar',
    url: CONTROLLED_CALENDAR_TEST_URL,
    enabled: true,
    kind: 'controlled-test'
  }]);
  return (
    <>
      <CalendarSourcesSettings
        sources={sources}
        localReaderEnabled
        onSave={next => {
          setSources(next);
          return null;
        }}
      />
      <CalendarAgendaSection
        sources={sources}
        timeZone="UTC"
        readerEnabled
        showCalendarEvents
        sourcesLoading={false}
        people={[]}
        personDetails={[]}
        peopleGroups={[]}
        onPersonSelect={() => {}}
      />
      <output hidden>{readerOrigin}</output>
    </>
  );
}

describe('Calendar settings to local-reader flow', () => {
  it('labels retained events stale while refreshing and reports failed reads instead of an empty calendar', async () => {
    const source: CalendarSource = {
      id: 'calendar-source-stale-fixture',
      name: 'Stale test calendar',
      url: CONTROLLED_CALENDAR_TEST_URL,
      enabled: true,
      kind: 'controlled-test'
    };
    const startsAt = new Date();
    startsAt.setUTCHours(12, 0, 0, 0);
    const startsAtTimestamp = startsAt.getTime();
    const eventResponse = new Response(JSON.stringify({
      events: [{
        id: 'synthetic-stale-event',
        sourceId: source.id,
        sourceName: source.name,
        title: 'Synthetic appointment',
        startsAt: startsAtTimestamp,
        endsAt: startsAtTimestamp + 30 * 60 * 1_000,
        allDay: false
      }],
      issueCount: 0
    }), {
      status: 200,
      headers: { 'content-type': 'application/json' }
    });
    const refreshCompletion: { resolve?: (response: Response) => void } = {};
    const fetchImpl = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(eventResponse)
      .mockImplementationOnce(() => new Promise(resolve => {
        refreshCompletion.resolve = resolve;
      }))
      .mockResolvedValueOnce(new Response('temporary provider failure', {
        status: 503,
        headers: {
          'retry-after': '0',
          'cf-ray': '1111111111111111-LAX',
          'x-tend-calendar-request-id': '11111111-2222-4333-8444-555555555555'
        }
      }));
    vi.stubGlobal('fetch', fetchImpl);
    const view = render(
      <CalendarAgendaSection
        sources={[source]}
        timeZone="UTC"
        readerEnabled
        showCalendarEvents
        sourcesLoading={false}
        people={[]}
        personDetails={[]}
        peopleGroups={[]}
        onPersonSelect={() => {}}
      />
    );

    expect(await screen.findByText('Synthetic appointment')).toBeTruthy();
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
        onPersonSelect={() => {}}
      />
    );
    expect(await screen.findByText(/Showing stale events · last updated .* while updating\./)).toBeTruthy();

    refreshCompletion.resolve?.(new Response('temporary provider failure', {
      status: 503,
      headers: {
        'cf-ray': '1111111111111111-LAX',
        'x-tend-calendar-request-id': '11111111-2222-4333-8444-555555555555'
      }
    }));

    expect(await screen.findByText('Calendar events could not be loaded.')).toBeTruthy();
    expect(fetchImpl).toHaveBeenCalledTimes(3);
    expect(screen.queryByText('No upcoming occasions or calendar events in this range.')).toBeNull();
    const infoButton = screen.getByRole('button', { name: 'Calendar error details' });
    fireEvent.click(infoButton);
    const details = screen.getByRole('dialog', { name: 'Calendar error details' });
    expect(within(details).getByText('The Calendar service returned a temporary server error.')).toBeTruthy();
    const diagnosticValues = Array.from(
      details.querySelectorAll('.calendar-error-details__diagnostics dd'),
      value => value.textContent
    );
    expect(diagnosticValues).toContain('reader-http-failed');
    expect(diagnosticValues).toContain('503');
    expect(within(details).getByText('1111111111111111-LAX')).toBeTruthy();
    expect(within(details).getByText('11111111-2222-4333-8444-555555555555')).toBeTruthy();
    infoButton.focus();
    fireEvent.click(within(details).getByRole('button', { name: 'Close Calendar error details' }));
    await waitFor(() => expect(document.activeElement).toBe(infoButton));
    expect(screen.queryByText('No upcoming occasions or calendar events in this range.')).toBeNull();
    expect(fetchImpl).toHaveBeenCalledTimes(3);
  });

  it('uses a test-only controlled source fixture to read ICS over HTTP and display parsed events', async () => {
    const reader = createLocalCalendarReaderServer();
    await new Promise<void>(resolve => reader.listen(0, '127.0.0.1', resolve));
    const address = reader.address();
    if (!address || typeof address === 'string') throw new Error('Reader did not bind to a local port.');
    const readerOrigin = `http://127.0.0.1:${address.port}`;
    const nativeFetch = globalThis.fetch.bind(globalThis);

    vi.stubGlobal('fetch', (input: RequestInfo | URL, init?: RequestInit) => {
      const requestUrl = typeof input === 'string' && input.startsWith('/')
        ? new URL(input, readerOrigin).href
        : String(input);
      const headers = new Headers(init?.headers);
      headers.set('origin', 'http://127.0.0.1:5303');
      return nativeFetch(new URL(requestUrl, readerOrigin), { ...init, headers });
    });

    try {
      render(<CalendarReaderHarness readerOrigin={readerOrigin} />);

      expect(await screen.findByText('Controlled all-day event')).toBeTruthy();
      expect(screen.getByText('Controlled timed event')).toBeTruthy();
      expect(screen.getByText('Controlled recurring event')).toBeTruthy();
      const eventTimes = [...screen.getByRole('list', { name: 'Coming Up items for today' })
        .querySelectorAll('.calendar-event__date-time')]
        .map(element => element.textContent);
      expect(eventTimes).toHaveLength(3);
      expect(eventTimes?.[0]).toMatch(/^[A-Z][a-z]{2}, [A-Z][a-z]{2} \d{1,2} · All day$/);
      expect(eventTimes?.[1]).toMatch(/^[A-Z][a-z]{2}, [A-Z][a-z]{2} \d{1,2} · \d{1,2}:\d{2} [AP]M–(?:[A-Z][a-z]{2}, [A-Z][a-z]{2} \d{1,2}, )?\d{1,2}:\d{2} [AP]M$/);
      expect(eventTimes?.[2]).toMatch(/^[A-Z][a-z]{2}, [A-Z][a-z]{2} \d{1,2} · \d{1,2}:\d{2} [AP]M–(?:[A-Z][a-z]{2}, [A-Z][a-z]{2} \d{1,2}, )?\d{1,2}:\d{2} [AP]M$/);
    } finally {
      vi.unstubAllGlobals();
      await new Promise<void>((resolve, reject) => {
        reader.close(error => error ? reject(error) : resolve());
      });
    }
  });
});
