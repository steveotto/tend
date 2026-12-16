import { createRoot } from 'react-dom/client';
import { CalendarAgendaSection } from '../src/components/CalendarAgendaSection.tsx';
import '../src/styles.css';

const root = document.getElementById('root');
if (!root) throw new Error('Missing calendar error review fixture root.');

const params = new URLSearchParams(window.location.search);
const requestedSize = params.get('size') ?? 'medium';
const textSizes = {
  small: { mobile: 'normal', level: 'small' },
  medium: { mobile: 'large', level: 'medium' },
  large: { mobile: 'larger', level: 'large' }
} as const;
if (!(requestedSize in textSizes)) throw new Error(`Unknown review text size: ${requestedSize}`);
const size = requestedSize as keyof typeof textSizes;
document.documentElement.dataset.mobileTextSize = textSizes[size].mobile;
document.documentElement.dataset.mobileTextSizeLevel = textSizes[size].level;

const missingDiagnostics = params.get('diagnostics') === 'missing';
let fetchAttempts = 0;
window.fetch = async input => {
  if (String(input) !== '/api/calendar/read') {
    throw new Error(`Unexpected external request in calendar review fixture: ${String(input)}`);
  }
  await new Promise<void>(resolve => window.setTimeout(resolve, 50));
  fetchAttempts++;
  const counter = document.querySelector<HTMLElement>('[data-fetch-attempts]');
  if (counter) counter.textContent = String(fetchAttempts);
  if (missingDiagnostics) throw new TypeError('Synthetic network error');
  const headers = new Headers({
    'content-type': 'application/json',
    'cf-ray': '0123456789abcdef-SJC',
    'x-tend-calendar-request-id': '01234567-89ab-4cde-8f01-23456789abcd'
  });
  return new Response(JSON.stringify({
    code: 'reader-http-failed',
    upstreamStatus: 503,
    feedBytes: 1200,
    limitBytes: 1000,
    error: 'Do not expose fixture response details.'
  }), { status: 502, headers });
};

const sources = [{
  id: 'calendar-source-review-fixture',
  name: 'SECRET_CALENDAR_TITLE',
  url: 'https://calendar.example.test/private-path?token=SECRET_QUERY_123'
}];

createRoot(root).render(
  <main className="wrap tend-app-preview calendar-error-review" data-text-size={size}>
    <span data-fetch-attempts hidden>0</span>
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
  </main>
);
