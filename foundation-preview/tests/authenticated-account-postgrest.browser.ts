import assert from 'node:assert/strict';
import { createReadStream } from 'node:fs';
import { mkdir, stat } from 'node:fs/promises';
import { createServer } from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Locator } from 'playwright';
import { launchTestBrowser } from './browser-runtime.ts';
import { todayRhythms } from '../src/domain/preview-data.ts';
import { formatPlanningDateRange } from '../src/domain/planning.ts';
import {
  createPreviewEnvelope,
  parsePreviewBackup
} from '../src/domain/preview-state.ts';
import { createRhythmSeason } from '../src/domain/rhythm-seasons.ts';

const userId = process.env.TEND_E2E_USER_ID;
const token = process.env.TEND_E2E_TOKEN;
const postgrestUrl = process.env.TEND_E2E_POSTGREST_URL;
const olderBackupId = process.env.TEND_E2E_V65_BACKUP_LABEL_ID;
const olderBackupHash = process.env.TEND_E2E_V65_BACKUP_HASH;
if (!userId || !token || !postgrestUrl || !olderBackupId || !olderBackupHash) {
  throw new Error('Authenticated PostgREST browser test requires its synthetic account and backup inputs.');
}

const appDirectory = path.resolve(
  process.env.TEND_PAGES_ARTIFACT_DIR
    ?? path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../dist')
);
const contentTypes: Record<string, string> = {
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.ico': 'image/x-icon',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml'
};

type BrowserSnooze = {
  startDate: string;
  endedAt?: string;
  scoreSnapshot?: { score?: { kind?: string } };
};
type BrowserRhythm = {
  id: string;
  title?: string;
  schedule?: Record<string, unknown>;
  completionHistory?: unknown[];
  planningLeadTime?: string;
  priority?: { startDate?: string };
  snoozePeriods?: BrowserSnooze[];
};
type BrowserCompletion = {
  id: string;
  rhythmId: string;
  effectiveDate: string;
  completedAt?: string;
  recordedAt?: string;
};
type BrowserWorkoutLog = {
  id: string;
  date: string;
  rhythmId?: string;
  rhythmOccurrence?: string;
  completionId?: string;
};
type BrowserSetting = { sourceId: string; leadTime?: { kind?: string } };
type BrowserPlan = {
  id: string;
  sourceId: string;
  firstStep?: string;
  occurrenceDate?: string;
  revisitDate?: string;
  linkedSparkId?: string;
};
type BrowserSpark = {
  id: string;
  title?: string;
  dueDate?: string;
  completed?: boolean;
  archived?: boolean;
  completionHistory?: Array<{ source?: string }>;
};
type BrowserEnvelope = {
  schemaVersion: number;
  data: {
    people: Array<Record<string, unknown>>;
    personSparks: BrowserSpark[];
    savedRhythms: BrowserRhythm[];
    planningSettings: BrowserSetting[];
    planningPlans: BrowserPlan[];
    completedRhythmIds: string[];
    datedRhythmCompletions?: BrowserCompletion[];
    strength?: { workouts: BrowserWorkoutLog[] };
  };
};
type BrowserAccountRow = {
  state: Record<string, unknown>;
  revision: number;
  schema_version: number;
  updated_at: string;
};

async function accountRow(): Promise<BrowserAccountRow> {
  const query = new URLSearchParams({
    select: 'state,revision,schema_version,updated_at',
    user_id: `eq.${userId}`
  });
  const response = await fetch(`${postgrestUrl}/tend_user_state?${query}`, {
    headers: {
      accept: 'application/vnd.pgrst.object+json',
      authorization: `Bearer ${token}`
    }
  });
  if (!response.ok) throw new Error(`Synthetic account read returned HTTP ${response.status}.`);
  return await response.json() as BrowserAccountRow;
}

async function saveSyntheticState(row: BrowserAccountRow, state: Record<string, unknown>): Promise<void> {
  const response = await fetch(`${postgrestUrl}/rpc/tend_save_user_state`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${token}`,
      'content-type': 'application/json'
    },
    body: JSON.stringify({
      p_state: state,
      p_expected_revision: row.revision,
      p_schema_version: 1
    })
  });
  assert.equal(response.status, 200, await response.text());
}

function accountEnvelope(row: BrowserAccountRow): BrowserEnvelope {
  const envelope = row.state.tend2AuthenticatedEnvelope;
  assert.ok(envelope && typeof envelope === 'object' && !Array.isArray(envelope));
  return envelope as BrowserEnvelope;
}

async function waitForAccount(
  predicate: (row: BrowserAccountRow) => boolean,
  description: string
) {
  for (let attempt = 0; attempt < 80; attempt += 1) {
    const row = await accountRow();
    if (predicate(row)) return row;
    await new Promise(resolve => setTimeout(resolve, 250));
  }
  throw new Error(`Timed out waiting for ${description}.`);
}

function browserAuthShim(): string {
  return `
    (() => {
      const userId = ${JSON.stringify(userId)};
      const token = ${JSON.stringify(token)};
      const storageKey = 'tend-postgrest-e2e-session';
      const callbacks = new Set();
      const currentSession = () => {
        try { return JSON.parse(localStorage.getItem(storageKey) || 'null'); }
        catch { return null; }
      };
      const emit = (event, session) => callbacks.forEach(callback => callback(event, session));
      const makeSession = () => ({
        access_token: token,
        refresh_token: 'synthetic-only-refresh-token',
        token_type: 'bearer',
        expires_in: 3600,
        expires_at: Math.floor(Date.now() / 1000) + 3600,
        user: {
          id: userId,
          email: 'backup-compatibility@example.test',
          aud: 'authenticated',
          role: 'authenticated',
          app_metadata: { provider: 'email', providers: ['email'] },
          user_metadata: {}
        }
      });
      async function request(path, body, accept = 'application/json') {
        const response = await fetch('/__test_backend' + path, {
          method: body === undefined ? 'GET' : 'POST',
          headers: {
            authorization: 'Bearer ' + token,
            accept,
            ...(body === undefined ? {} : { 'content-type': 'application/json' })
          },
          ...(body === undefined ? {} : { body: JSON.stringify(body) })
        });
        const data = await response.json().catch(() => null);
        return { data: response.ok ? data : null, error: response.ok ? null : data };
      }
      const client = {
        auth: {
          onAuthStateChange(callback) {
            callbacks.add(callback);
            queueMicrotask(() => callback('INITIAL_SESSION', currentSession()));
            return { data: { subscription: { unsubscribe: () => callbacks.delete(callback) } } };
          },
          async getSession() {
            return { data: { session: currentSession() }, error: null };
          },
          async signInWithPassword() {
            const session = makeSession();
            localStorage.setItem(storageKey, JSON.stringify(session));
            emit('SIGNED_IN', session);
            return { data: { session }, error: null };
          },
          async signOut() {
            localStorage.removeItem(storageKey);
            emit('SIGNED_OUT', null);
            return { error: null };
          },
          async signUp() { return { data: { session: null }, error: null }; },
          async resetPasswordForEmail() { return { error: null }; },
          async updateUser() { return { error: null }; }
        },
        from(table) {
          if (table !== 'tend_user_state') throw new Error('Unexpected synthetic table request.');
          let columns = 'state,revision,schema_version,updated_at';
          return {
            select(value) {
              columns = value;
              return {
                async maybeSingle() {
                  const query = new URLSearchParams({
                    select: columns,
                    user_id: 'eq.' + userId
                  });
                  return request('/tend_user_state?' + query, undefined, 'application/vnd.pgrst.object+json');
                }
              };
            }
          };
        },
        rpc(functionName, parameters) {
          if (!/^tend_[a-z0-9_]+$/.test(functionName)) {
            throw new Error('Unexpected synthetic RPC.');
          }
          return request('/rpc/' + functionName, parameters);
        }
      };
      Object.assign(window, {
        supabase: { createClient: () => client },
        __tendPostgrestE2E: { client }
      });
    })();
  `;
}

const server = createServer(async (request, response) => {
  try {
    const pathname = new URL(request.url ?? '/', 'http://localhost').pathname;
    const relative = pathname === '/' || pathname === '/classic'
      ? 'index.html'
      : pathname === '/classic/'
        ? 'classic/index.html'
        : pathname === '/app-preview'
          ? 'app-preview.html'
          : decodeURIComponent(pathname.slice(1));
    const filename = path.resolve(appDirectory, relative);
    if (!filename.startsWith(appDirectory + path.sep)) {
      response.writeHead(403).end();
      return;
    }
    const file = await stat(filename);
    if (!file.isFile()) {
      response.writeHead(404).end();
      return;
    }
    response.writeHead(200, {
      'cache-control': 'no-store',
      'content-length': file.size,
      'content-type': contentTypes[path.extname(filename)] ?? 'application/octet-stream'
    });
    createReadStream(filename).pipe(response);
  } catch {
    response.writeHead(404).end();
  }
});

await new Promise<void>((resolve, reject) => {
  server.once('error', reject);
  server.listen(0, '127.0.0.1', resolve);
});
const address = server.address();
if (!address || typeof address === 'string') throw new Error('Could not open the synthetic Pages test server.');
const appUrl = `http://127.0.0.1:${address.port}`;
const browser = await launchTestBrowser();
const context = await browser.newContext({ viewport: { width: 375, height: 812 } });
const backendTrace: string[] = [];
await context.addInitScript(browserAuthShim());
await context.route('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.119.0', route => route.abort());
await context.route('**/__test_backend/**', async route => {
  const request = route.request();
  const requestUrl = new URL(request.url());
  const backendPath = requestUrl.pathname.replace(/^\/__test_backend/, '');
  const headers = request.headers();
  const upstream = await fetch(`${postgrestUrl}${backendPath}${requestUrl.search}`, {
    method: request.method(),
    headers: {
      authorization: `Bearer ${token}`,
      ...(headers.accept ? { accept: headers.accept } : {}),
      ...(headers['content-type'] ? { 'content-type': headers['content-type'] } : {})
    },
    ...(request.postData() === null ? {} : { body: request.postData() })
  });
  const upstreamBody = await upstream.text();
  backendTrace.push(upstream.status >= 400
    ? `${request.method()} ${backendPath} ${upstream.status} ${upstreamBody.slice(0, 500)}`
    : `${request.method()} ${backendPath} ${upstream.status}`);
  await route.fulfill({
    status: upstream.status,
    headers: {
      'content-type': upstream.headers.get('content-type') ?? 'application/json'
    },
    body: upstreamBody
  });
});

const page = await context.newPage();
page.setDefaultTimeout(15_000);
page.on('pageerror', error => console.error(`Synthetic browser page error: ${error.message}`));
async function captureScreenshot(name: string): Promise<void> {
  const directory = process.env.TEND_E2E_SCREENSHOT_DIR;
  if (!directory) return;
  const resolvedDirectory = path.resolve(directory);
  await mkdir(resolvedDirectory, { recursive: true });
  await page.screenshot({
    path: path.join(resolvedDirectory, name),
    fullPage: true
  });
}
try {
  await page.clock.install({ time: new Date('2026-12-18T12:00:00.000Z') });
  await page.goto(`${appUrl}/app-preview`);
  try {
    await page.getByRole('heading', { name: 'Sign in with Tend' }).waitFor();
  } catch (error) {
    console.error(`Synthetic page title: ${await page.title()}`);
    console.error(`Synthetic page URL: ${page.url()}`);
    console.error(`Synthetic page text: ${(await page.locator('body').innerText()).slice(0, 1200)}`);
    throw error;
  }
  await page.getByLabel('Email address').fill('backup-compatibility@example.test');
  await page.locator('input[name="password"]').fill('synthetic-only-password');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.getByRole('button', { name: 'Survey' }).waitFor();
  assert.equal(accountEnvelope(await accountRow()).schemaVersion, 68);

  await page.getByRole('button', { name: 'Survey' }).click();
  await page.getByRole('tab', { name: 'Ahead' }).click();
  await page.getByRole('heading', { name: 'Make room for what matters.' }).waitFor();

  let saved = await accountRow();
  let envelope = accountEnvelope(saved);
  const unlinkedPlan = envelope.data.planningPlans.find(plan =>
    plan.firstStep === 'Set aside time together' && !plan.linkedSparkId
  );
  assert.ok(unlinkedPlan, 'The fixture includes an existing plan that requires an explicit Add Spark action.');
  const unlinkedPlanCard = page.locator('.ahead-view__planning-card--started')
    .filter({ hasText: 'Set aside time together' });
  if (!(await unlinkedPlanCard.isVisible())) {
    await page.locator('.ahead-view__older-plans summary').click();
  }
  await unlinkedPlanCard.waitFor({ state: 'visible' });
  await unlinkedPlanCard.getByRole('button', { name: 'Add Spark', exact: true }).click();
  saved = await waitForAccount(row => {
    const data = accountEnvelope(row).data;
    return Boolean(data.planningPlans.find(plan => plan.id === unlinkedPlan.id)?.linkedSparkId);
  }, 'the explicit Add Spark action for the existing unlinked plan');
  envelope = accountEnvelope(saved);
  const explicitlyLinkedPlan = envelope.data.planningPlans.find(plan => plan.id === unlinkedPlan.id)!;
  const explicitlyLinkedSparkId = explicitlyLinkedPlan.linkedSparkId!;
  assert.ok(envelope.data.personSparks.some(spark => spark.id === explicitlyLinkedSparkId));

  const stateWithArchivedSpark = JSON.parse(JSON.stringify(saved.state)) as Record<string, unknown>;
  const archivedEnvelope = stateWithArchivedSpark.tend2AuthenticatedEnvelope as BrowserEnvelope;
  const archivedSpark = archivedEnvelope.data.personSparks.find(item => item.id === explicitlyLinkedSparkId);
  assert.ok(archivedSpark);
  archivedSpark.archived = true;
  await saveSyntheticState(saved, stateWithArchivedSpark);
  await page.reload();
  await page.getByRole('button', { name: 'Survey' }).waitFor();
  await page.getByRole('button', { name: 'Survey' }).click();
  await page.getByRole('tab', { name: 'Ahead' }).click();
  const archivedPlanCard = page.locator('.ahead-view__planning-card--started')
    .filter({ hasText: 'Set aside time together' });
  if (!(await archivedPlanCard.isVisible())) {
    await page.locator('.ahead-view__older-plans summary').click();
  }
  await archivedPlanCard.waitFor({ state: 'visible' });
  await archivedPlanCard.getByRole('button', { name: 'Restore Spark', exact: true }).click();
  saved = await waitForAccount(row => accountEnvelope(row).data.personSparks.some(spark =>
    spark.id === explicitlyLinkedSparkId && spark.archived !== true
  ), 'the explicit restoration of an archived linked Spark');

  await page.getByRole('button', { name: 'Snooze Daily connection' }).first().click();
  const snoozeDialog = page.getByRole('dialog', { name: 'Snooze Daily connection' });
  await snoozeDialog.getByRole('heading', { name: 'Snooze this Rhythm' }).waitFor();
  await snoozeDialog.getByRole('radio', { name: 'Today' }).check();
  await snoozeDialog.getByRole('button', { name: 'Snooze', exact: true }).click();
  await page.clock.runFor(1_000);
  try {
    saved = await waitForAccount(row => {
      const rhythm = accountEnvelope(row).data.savedRhythms.find(item => item.title === 'Daily connection');
      return Array.isArray(rhythm?.snoozePeriods)
        && rhythm.snoozePeriods.some(period => period.startDate === '2026-12-18');
    }, 'the Snooze period to sync');
  } catch (error) {
    console.error(`Synthetic backend request trace: ${backendTrace.join('; ') || 'none'}`);
    const localRaw = await page.evaluate(accountId => {
      return localStorage.getItem(`tend2:preview:account:${accountId}`);
    }, userId);
    if (localRaw) {
      const parsed = parsePreviewBackup(localRaw, '2026-12-18');
      console.error(`Synthetic local envelope parse: ${JSON.stringify(parsed.valid
        ? { valid: true, sourceSchemaVersion: parsed.sourceSchemaVersion }
        : { valid: false, kind: parsed.kind, diagnostic: parsed.diagnostic })}`);
      console.error(`Synthetic local raw length and saved Rhythms: ${JSON.stringify({
        length: localRaw.length,
        rhythms: (JSON.parse(localRaw).data?.savedRhythms ?? []).map((rhythm: { title?: string; snoozePeriods?: unknown[]; priority?: unknown }) =>
          ({ title: rhythm.title, snoozePeriods: rhythm.snoozePeriods, priority: rhythm.priority }))
      })}`);
    }
    await page.getByRole('button', { name: 'Open settings menu' }).click();
    await page.getByRole('button', { name: 'Save & sync' }).click();
    await page.getByRole('heading', { name: 'Save & sync' }).waitFor();
    console.error(`Synthetic account sync status: ${
      await page.locator('.preview-account-sync__status-row').innerText()
    }`);
    await page.getByText('Sync diagnostics', { exact: true }).click();
    console.error(`Synthetic browser save diagnostics: ${
      (await page.locator('.preview-account-sync').innerText()).slice(0, 900)
    }`);
    await page.locator('.preview-diagnostic-report > summary').click();
    console.error(`Synthetic diagnostic summary: ${
      (await page.getByLabel('Diagnostic report preview').inputValue()).slice(0, 500)
    }`);
    throw error;
  }
  envelope = accountEnvelope(saved);
  let rhythm = envelope.data.savedRhythms.find(item => item.title === 'Daily connection')!;
  const newSnooze = (rhythm.snoozePeriods ?? []).find(period => period.startDate === '2026-12-18')!;
  assert.equal(newSnooze.scoreSnapshot?.score?.kind, 'rhythm-score');

  const snoozedGroup = page.locator('.ahead-view__snoozed');
  await snoozedGroup.waitFor();
  await page.getByRole('button', { name: 'Prioritize Daily connection' }).first().click();
  assert.equal(await page.getByRole('dialog', { name: /priority/i }).count(), 0,
    'Replacing an overlapping Snooze with Priority is an immediate transition.');
  await page.clock.runFor(1_000);
  saved = await waitForAccount(row => {
    const current = accountEnvelope(row).data.savedRhythms.find(item => item.title === 'Daily connection');
    return current?.priority?.startDate === '2026-12-18'
      && (current.snoozePeriods ?? []).some(period =>
        period.startDate === '2026-12-18'
        && period.endedAt !== undefined
        && period.scoreSnapshot?.score?.kind === 'rhythm-score'
      );
  }, 'Priority conflict resolution and frozen Snooze snapshot persistence');
  envelope = accountEnvelope(saved);
  rhythm = envelope.data.savedRhythms.find(item => item.title === 'Daily connection')!;

  const stateWithPlanningWindow = JSON.parse(JSON.stringify(saved.state)) as Record<string, unknown>;
  const planningWindowEnvelope = accountEnvelope({ ...saved, state: stateWithPlanningWindow });
  const planningWindowRhythm = planningWindowEnvelope.data.savedRhythms
    .find(item => item.title === 'Daily connection');
  assert.ok(planningWindowRhythm, 'The synthetic planning-window Rhythm should exist.');
  planningWindowRhythm.planningLeadTime = '1-week';
  await saveSyntheticState(saved, stateWithPlanningWindow);
  saved = await waitForAccount(row =>
    accountEnvelope(row).data.savedRhythms.some(item =>
      item.title === 'Daily connection' && item.planningLeadTime === '1-week'
    ),
  'the synthetic Rhythm planning window to sync');
  await page.reload();
  await page.getByRole('button', { name: 'Survey' }).waitFor();
  await page.getByRole('button', { name: 'Survey' }).click();
  await page.getByRole('tab', { name: 'Ahead' }).click();
  envelope = accountEnvelope(saved);
  rhythm = envelope.data.savedRhythms.find(item => item.title === 'Daily connection')!;

  const selectedOccurrenceDate = '2026-12-19';
  await page.getByRole('button', {
    name: /^(?:Edit plan for|Plan|Choose date for) Daily connection$/
  }).first().click();
  const selectedRhythm = envelope.data.savedRhythms.find(item => item.title === 'Daily connection');
  assert.ok(selectedRhythm, 'The selected synthetic plan source should resolve to a saved Rhythm.');
  rhythm = selectedRhythm;
  const selectedSourceName = selectedRhythm.title ?? 'Daily connection';
  const planDialog = page.getByRole('dialog', { name: selectedSourceName });
  await planDialog.waitFor();
  const selectedOccurrenceOption = planDialog.locator('.planning-plan-dialog__date-option')
    .filter({ hasText: /Tomorrow/ });
  await selectedOccurrenceOption.click();
  assert.equal(await selectedOccurrenceOption.getAttribute('aria-pressed'), 'true');
  await planDialog.getByLabel('First step').fill('Synthetic browser-to-PostgREST plan');
  await planDialog.getByLabel('Work on this step').fill('2026-12-18');
  await planDialog.getByRole('button', { name: /Start planning/ }).click();
  await captureScreenshot('planning-period-selector-open.png');
  await planDialog.getByRole('radio', { name: '2 weeks before' }).check();
  await captureScreenshot('planning-editor-filled.png');
  await planDialog.getByRole('button', { name: 'Save plan' }).click();
  await page.clock.runFor(1_000);
  saved = await waitForAccount(row => {
    const data = accountEnvelope(row).data;
    const savedPlan = data.planningPlans.find(plan =>
      plan.sourceId === rhythm.id
        && plan.occurrenceDate === selectedOccurrenceDate
        && plan.firstStep === 'Synthetic browser-to-PostgREST plan'
    );
    return data.planningSettings.some(setting =>
      setting.sourceId === rhythm.id && setting.leadTime?.kind === 'two-weeks'
    ) && Boolean(savedPlan?.linkedSparkId)
      && data.personSparks.some(spark =>
        spark.id === savedPlan?.linkedSparkId
        && spark.title === 'Synthetic browser-to-PostgREST plan'
        && spark.dueDate === '2026-12-18'
      );
  }, 'the planning setting and occurrence plan to sync');
  await captureScreenshot('planning-ahead-plan.png');

  let plansBeforeReload = accountEnvelope(saved).data.planningPlans;
  assert.ok(plansBeforeReload.some(plan => plan.linkedSparkId === 'spark-backup-compatibility'));
  const linkedPlan = plansBeforeReload.find(plan =>
    plan.sourceId === rhythm.id
      && plan.occurrenceDate === selectedOccurrenceDate
      && plan.firstStep === 'Synthetic browser-to-PostgREST plan'
  )!;
  assert.ok(linkedPlan.linkedSparkId);
  assert.equal(linkedPlan.occurrenceDate, selectedOccurrenceDate);
  assert.equal(plansBeforeReload.filter(plan =>
    plan.sourceId === rhythm.id && plan.occurrenceDate === selectedOccurrenceDate
  ).length, 1, 'Planning the selected occurrence creates exactly one plan.');
  const linkedSparkId = linkedPlan.linkedSparkId;
  const plannedRhythmCard = page.locator('.rhythm-card--planning')
    .filter({ has: page.locator(`#rhythm-${rhythm.id}`) });
  await plannedRhythmCard.getByRole('button', { name: `Expand ${selectedSourceName}` }).click();
  const plannedNudge = plannedRhythmCard.getByRole('region', {
    name: `Tend Nudge for ${selectedSourceName}`
  });
  assert.equal(await plannedNudge.getAttribute('data-state'), 'planned');
  assert.match(await plannedNudge.innerText(), /Planned · Today/);
  assert.match(await plannedNudge.innerText(), /Work date · .* · For the Tomorrow occurrence\./);
  await plannedNudge.getByRole('button', { name: 'Open Spark →' }).click();
  await page.locator('.person-spark-card--planning')
    .filter({ hasText: 'Synthetic browser-to-PostgREST plan' })
    .waitFor();
  const openedSpark = page.getByRole('dialog', { name: 'Edit Spark' });
  await openedSpark.waitFor();
  assert.equal(await openedSpark.getByLabel('Title').inputValue(),
    'Synthetic browser-to-PostgREST plan');
  await openedSpark.getByRole('button', { name: 'Cancel' }).click();
  await openedSpark.waitFor({ state: 'detached' });
  const sparkLibrary = page.getByRole('dialog', { name: 'Sparks' });
  if (await sparkLibrary.count()) {
    await sparkLibrary.getByRole('button', { name: 'Close Sparks' }).click();
  }
  const completedRhythmIdsBeforeStep = [...accountEnvelope(saved).data.completedRhythmIds];
  const sourceCompletionHistoryBefore = [
    ...(envelope.data.savedRhythms.find(item => item.id === rhythm.id)?.completionHistory ?? [])
  ];
  await page.getByRole('navigation', { name: 'Tools and navigation' })
    .getByRole('button', { name: 'Today', exact: true }).click();
  const planningSpark = page.locator('.person-spark-card--planning')
    .filter({ hasText: 'Synthetic browser-to-PostgREST plan' });
  await planningSpark.waitFor();
  await planningSpark.getByText(`For: ${selectedSourceName}`, { exact: true }).waitFor();
  await captureScreenshot('planning-today-spark.png');
  await planningSpark.getByRole('button', {
    name: 'Planning step actions for Synthetic browser-to-PostgREST plan'
  }).click();
  await page.getByRole('menuitem', { name: 'Do later', exact: true }).click();
  const sparkEditor = page.getByRole('dialog', { name: 'Edit Spark' });
  await sparkEditor.locator('input[type="date"][aria-label="Due date"]').fill('2026-12-19');
  await captureScreenshot('planning-reschedule.png');
  await sparkEditor.getByRole('button', { name: 'Save changes' }).click();
  await page.clock.runFor(1_000);
  saved = await waitForAccount(row => {
    const data = accountEnvelope(row).data;
    const sameOccurrencePlans = data.planningPlans.filter(plan =>
      plan.sourceId === rhythm.id && plan.occurrenceDate === selectedOccurrenceDate
    );
    return sameOccurrencePlans.length === 1
      && sameOccurrencePlans[0]?.id === linkedPlan.id
      && sameOccurrencePlans[0]?.occurrenceDate === selectedOccurrenceDate
      && sameOccurrencePlans[0]?.revisitDate === '2026-12-19'
      && data.personSparks.filter(spark => spark.id === linkedSparkId).length === 1
      && data.personSparks.some(spark =>
        spark.id === linkedSparkId && spark.dueDate === '2026-12-19'
      );
  }, 'the rescheduled planning Spark and plan date to sync together');
  await page.clock.setFixedTime(new Date('2026-12-19T12:00:00.000Z'));
  await page.reload();
  await page.getByRole('button', { name: 'Survey' }).waitFor();
  await page.clock.setFixedTime(new Date('2026-12-19T12:00:00.000Z'));
  await page.getByRole('navigation', { name: 'Tools and navigation' })
    .getByRole('button', { name: 'Today', exact: true }).click();
  const duePlanningSpark = page.locator('.person-spark-card--planning')
    .filter({ hasText: 'Synthetic browser-to-PostgREST plan' });
  await duePlanningSpark.waitFor();
  await duePlanningSpark.getByRole('button', { name: '✓ Done', exact: true }).click();
  await page.clock.runFor(1_000);
  saved = await waitForAccount(row => {
    const data = accountEnvelope(row).data;
    return data.personSparks.some(spark =>
      spark.id === linkedSparkId
      && spark.completed === true
      && Array.isArray(spark.completionHistory)
      && spark.completionHistory.some(completion => completion.source === 'spark')
    );
  }, 'the planning Spark completion to sync without a Rhythm completion');
  const completedEnvelope = accountEnvelope(saved);
  plansBeforeReload = completedEnvelope.data.planningPlans;
  assert.ok(plansBeforeReload.some(plan =>
    plan.id === linkedPlan.id
      && plan.sourceId === rhythm.id
      && plan.occurrenceDate === selectedOccurrenceDate
      && plan.linkedSparkId === linkedSparkId
  ));
  assert.deepEqual(completedEnvelope.data.completedRhythmIds, completedRhythmIdsBeforeStep);
  assert.deepEqual(
    completedEnvelope.data.savedRhythms.find(item => item.id === rhythm.id)?.completionHistory ?? [],
    sourceCompletionHistoryBefore
  );
  await page.getByRole('button', { name: 'Survey', exact: true }).click();
  await page.getByRole('tab', { name: 'Ahead' }).click();
  const completedRhythmCard = page.locator('.rhythm-card--planning')
    .filter({ has: page.locator(`#rhythm-${rhythm.id}`) });
  const completedRhythmToggle = completedRhythmCard.getByRole('button', {
    name: new RegExp(`^(?:Expand|Collapse) ${selectedSourceName}$`)
  });
  if (await completedRhythmToggle.getAttribute('aria-expanded') !== 'true') {
    await completedRhythmToggle.click();
  }
  const doneNudge = completedRhythmCard.getByRole('region', {
    name: `Tend Nudge for ${selectedSourceName}`
  });
  assert.equal(await doneNudge.getAttribute('data-state'), 'done');
  await doneNudge.getByText('Spark · Done').waitFor();
  await doneNudge.getByText('This step is complete. The Today occurrence remains scheduled.').waitFor();
  await doneNudge.getByRole('button', { name: 'Review Spark →' }).waitFor();
  const planAnotherDate = completedRhythmCard.getByRole('button', {
    name: `Plan another date for ${selectedSourceName}`
  });
  const choosePlanDate = completedRhythmCard.getByRole('button', {
    name: `Choose date for ${selectedSourceName}`
  });
  const planningAction = await planAnotherDate.count() > 0 ? planAnotherDate : choosePlanDate;
  await planningAction.waitFor();
  const revisionBeforePlanAnotherDate = (await accountRow()).revision;
  await planningAction.click();
  const anotherDateDialog = page.getByRole('dialog', { name: selectedSourceName });
  await anotherDateDialog.waitFor();
  assert.equal((await accountRow()).revision, revisionBeforePlanAnotherDate,
    'Opening Plan another date does not write account state.');
  await anotherDateDialog.getByRole('button', { name: 'Cancel' }).click();
  await anotherDateDialog.waitFor({ state: 'detached' });
  assert.equal((await accountRow()).revision, revisionBeforePlanAnotherDate,
    'Opening and dismissing Plan another date does not write account state.');
  await planningAction.click();
  const secondOccurrenceDialog = page.getByRole('dialog', { name: selectedSourceName });
  await secondOccurrenceDialog.waitFor();
  const anotherDateOption = secondOccurrenceDialog.locator('.planning-plan-dialog__date-option')
    .filter({ hasText: /Dec 21/ });
  await anotherDateOption.click();
  assert.equal(await anotherDateOption.getAttribute('aria-pressed'), 'true');
  assert.equal(await anotherDateOption.locator('.planning-plan-dialog__planned').count(), 0);
  await secondOccurrenceDialog.getByLabel('First step').fill('Synthetic second occurrence plan');
  await secondOccurrenceDialog.getByLabel('Work on this step').fill('2026-12-21');
  await secondOccurrenceDialog.getByRole('button', { name: 'Save plan' }).click();
  await page.clock.runFor(1_000);
  saved = await waitForAccount(row => {
    const data = accountEnvelope(row).data;
    return data.planningPlans.some(plan =>
      plan.sourceId === rhythm.id
        && plan.occurrenceDate === '2026-12-21'
        && plan.firstStep === 'Synthetic second occurrence plan'
        && Boolean(plan.linkedSparkId)
    );
  }, 'Plan another date to save a separate occurrence plan');
  const plansAfterAnotherDate = accountEnvelope(saved).data.planningPlans;
  const preservedCompletedPlan = plansAfterAnotherDate.find(plan => plan.id === linkedPlan.id);
  const secondOccurrencePlan = plansAfterAnotherDate.find(plan =>
    plan.sourceId === rhythm.id && plan.occurrenceDate === '2026-12-21'
  );
  assert.equal(preservedCompletedPlan?.firstStep, 'Synthetic browser-to-PostgREST plan');
  assert.equal(preservedCompletedPlan?.occurrenceDate, selectedOccurrenceDate);
  assert.equal(preservedCompletedPlan?.linkedSparkId, linkedSparkId);
  assert.ok(secondOccurrencePlan && secondOccurrencePlan.id !== linkedPlan.id);
  assert.equal(plansAfterAnotherDate.filter(plan =>
    plan.sourceId === rhythm.id && plan.occurrenceDate === '2026-12-21'
  ).length, 1, 'Planning another date creates only one plan for that occurrence.');
  assert.ok(accountEnvelope(saved).data.personSparks.some(spark =>
    spark.id === linkedSparkId
      && spark.completed === true
      && spark.completionHistory?.some(completion => completion.source === 'spark')
  ), 'Planning another date preserves the original completed Spark history.');
  await page.clock.setFixedTime(new Date('2026-12-20T12:00:00.000Z'));
  await page.reload();
  await page.getByRole('button', { name: 'Survey' }).waitFor();
  await page.clock.setFixedTime(new Date('2026-12-20T12:00:00.000Z'));
  await page.getByRole('button', { name: 'Survey', exact: true }).click();
  await page.getByRole('tab', { name: 'Ahead' }).click();
  const completedPlanCard = page.locator('.ahead-view__planning-card--started')
    .filter({ hasText: 'Synthetic browser-to-PostgREST plan' });
  if (!(await completedPlanCard.isVisible())) {
    await page.locator('.ahead-view__older-plans summary').click();
  }
  await completedPlanCard.waitFor();
  await captureScreenshot('planning-completed-step.png');
  await completedPlanCard.getByRole('button', { name: 'Add next step', exact: true }).click();
  const nextStepDialog = page.getByRole('dialog', { name: 'Add next step' });
  await nextStepDialog.getByLabel('First step').fill('Synthetic next preparation step');
  await nextStepDialog.getByLabel('Work on this step').fill('2026-12-20');
  await nextStepDialog.getByRole('button', { name: 'Save plan', exact: true }).click();
  saved = await waitForAccount(row => {
    const data = accountEnvelope(row).data;
    const plan = data.planningPlans.find(item => item.id === linkedPlan.id);
    return plan?.sourceId === rhythm.id
      && plan.occurrenceDate === selectedOccurrenceDate
      && plan.firstStep === 'Synthetic next preparation step'
      && Boolean(plan.linkedSparkId)
      && plan.linkedSparkId !== linkedSparkId
      && data.personSparks.some(spark =>
        spark.id === linkedSparkId
        && spark.completed === true
        && spark.completionHistory?.some(completion => completion.source === 'spark')
      )
      && data.personSparks.some(spark =>
        spark.id === plan.linkedSparkId
        && spark.title === 'Synthetic next preparation step'
        && spark.dueDate === '2026-12-20'
        && spark.completed !== true
      );
  }, 'the next step to create a new linked Spark while retaining completed history');
  const afterNextStep = accountEnvelope(saved);
  assert.equal(afterNextStep.data.planningPlans.find(plan => plan.id === linkedPlan.id)?.occurrenceDate,
    selectedOccurrenceDate, 'Adding the next step preserves the source event date.');
  assert.deepEqual(afterNextStep.data.completedRhythmIds, completedRhythmIdsBeforeStep);
  assert.deepEqual(
    afterNextStep.data.savedRhythms.find(item => item.id === rhythm.id)?.completionHistory ?? [],
    sourceCompletionHistoryBefore
  );
  await page.getByRole('navigation', { name: 'Tools and navigation' })
    .getByRole('button', { name: 'Today', exact: true }).click();
  const nextPlanningSpark = page.locator('.person-spark-card--planning')
    .filter({ hasText: 'Synthetic next preparation step' });
  const nowToggle = page.getByRole('button', { name: 'Now', exact: true });
  await nowToggle.click();
  assert.equal(await nowToggle.getAttribute('aria-pressed'), 'true');
  await nextPlanningSpark.waitFor();
  await page.getByRole('button', { name: 'Full day', exact: true }).click();
  await nextPlanningSpark.waitFor();
  await nowToggle.click();
  await page.reload();
  await page.getByRole('button', { name: 'Survey' }).waitFor();
  const afterNextStepReload = accountEnvelope(await accountRow());
  assert.ok(afterNextStepReload.data.planningPlans.some(plan =>
    plan.id === linkedPlan.id
      && plan.sourceId === rhythm.id
      && plan.occurrenceDate === selectedOccurrenceDate
      && plan.firstStep === 'Synthetic next preparation step'
  ));
  assert.ok(afterNextStepReload.data.personSparks.some(spark =>
    spark.id === linkedSparkId && spark.completed === true
  ));
  assert.deepEqual(afterNextStepReload.data.completedRhythmIds, completedRhythmIdsBeforeStep);
  const reloadedPlanningSpark = page.locator('.person-spark-card--planning')
    .filter({ hasText: 'Synthetic next preparation step' });
  await reloadedPlanningSpark.waitFor();
  const reloaded = await accountRow();
  const reloadedEnvelope = accountEnvelope(reloaded);
  const reloadedRhythm = reloadedEnvelope.data.savedRhythms.find(item => item.title === 'Daily connection')!;
  assert.equal(reloadedRhythm.priority?.startDate, '2026-12-18');
  assert.ok((reloadedRhythm.snoozePeriods ?? []).some(period =>
    period.startDate === '2026-12-18'
    && period.scoreSnapshot?.score?.kind === 'rhythm-score'
  ));
  assert.ok(reloadedEnvelope.data.planningSettings.some(setting =>
    setting.sourceId === reloadedRhythm.id && setting.leadTime?.kind === 'two-weeks'
  ));
  assert.ok(reloadedEnvelope.data.planningPlans.some(plan =>
    plan.id === linkedPlan.id && plan.firstStep === 'Synthetic next preparation step'
  ));
  assert.ok(reloadedEnvelope.data.personSparks.some(spark =>
    spark.id === linkedSparkId && spark.completed === true
  ));
  assert.ok(reloadedEnvelope.data.planningPlans.some(plan =>
    plan.linkedSparkId === 'spark-backup-compatibility'
  ));
  const planBeforeDeletion = reloadedEnvelope.data.planningPlans.find(plan => plan.id === linkedPlan.id);
  assert.ok(planBeforeDeletion?.linkedSparkId);
  const nextStepSparkId = planBeforeDeletion.linkedSparkId;
  const sourceRhythmBeforeDeletion = reloadedEnvelope.data.savedRhythms.find(item => item.id === rhythm.id);
  assert.ok(sourceRhythmBeforeDeletion);

  const reloadedPlanningSparkActions = reloadedPlanningSpark.getByRole('button', {
    name: 'Planning step actions for Synthetic next preparation step'
  });
  await reloadedPlanningSparkActions.click();
  let deletionConfirmation = '';
  page.once('dialog', async dialog => {
    assert.equal(dialog.type(), 'confirm');
    deletionConfirmation = dialog.message();
    await dialog.accept();
  });
  await page.getByRole('menuitem', { name: 'Delete step', exact: true }).click();
  assert.match(deletionConfirmation, /linked planning Spark and its completion history will also be removed/);
  assert.match(deletionConfirmation, /The Rhythm or event, other steps, and unrelated history will remain/);
  saved = await waitForAccount(row => {
    const data = accountEnvelope(row).data;
    return !data.planningPlans.some(plan => plan.id === linkedPlan.id)
      && !data.personSparks.some(spark => spark.id === nextStepSparkId)
      && data.personSparks.some(spark =>
        spark.id === linkedSparkId
        && spark.completed === true
        && spark.completionHistory?.some(completion => completion.source === 'spark')
      )
      && data.planningPlans.some(plan => plan.linkedSparkId === 'spark-backup-compatibility');
  }, 'the deleted planning step and linked Spark to sync without changing the source Rhythm or completed history');
  const afterPlanningDeletion = accountEnvelope(saved).data;
  assert.deepEqual(
    afterPlanningDeletion.savedRhythms.find(item => item.id === rhythm.id),
    sourceRhythmBeforeDeletion
  );
  assert.deepEqual(afterPlanningDeletion.completedRhythmIds, completedRhythmIdsBeforeStep);
  assert.ok(afterPlanningDeletion.personSparks.some(spark =>
    spark.id === linkedSparkId
    && spark.completed === true
    && spark.completionHistory?.some(completion => completion.source === 'spark')
  ));
  await page.reload();
  await page.getByRole('button', { name: 'Survey' }).waitFor();
  await page.locator('.person-spark-card--planning')
    .filter({ hasText: 'Synthetic next preparation step' })
    .waitFor({ state: 'detached' });
  const afterDeletionReload = accountEnvelope(await accountRow()).data;
  assert.equal(afterDeletionReload.planningPlans.some(plan => plan.id === linkedPlan.id), false);
  assert.equal(afterDeletionReload.personSparks.some(spark => spark.id === nextStepSparkId), false);
  assert.deepEqual(
    afterDeletionReload.savedRhythms.find(item => item.id === rhythm.id),
    sourceRhythmBeforeDeletion
  );
  assert.deepEqual(afterDeletionReload.completedRhythmIds, completedRhythmIdsBeforeStep);
  assert.ok(afterDeletionReload.personSparks.some(spark =>
    spark.id === linkedSparkId
    && spark.completed === true
    && spark.completionHistory?.some(completion => completion.source === 'spark')
  ));
  assert.ok(afterDeletionReload.planningPlans.some(plan =>
    plan.linkedSparkId === 'spark-backup-compatibility'
  ));

  await page.clock.setFixedTime(new Date('2026-12-19T12:00:00.000Z'));
  const reviewSeedRow = await accountRow();
  const reviewSeedState = JSON.parse(JSON.stringify(reviewSeedRow.state)) as Record<string, unknown>;
  const reviewRhythmIds = [
    'user-rhythm-00000000-0000-4000-8000-000000000031',
    'user-rhythm-00000000-0000-4000-8000-000000000032'
  ];
  const reviewWorkoutRhythmId = 'user-rhythm-00000000-0000-4000-8000-000000000033';
  const reviewWorkoutId = 'review-workout-synthetic-001';
  const parsedReviewSeed = parsePreviewBackup(
    JSON.stringify(reviewSeedState.tend2AuthenticatedEnvelope),
    '2026-12-19'
  );
  assert.ok(parsedReviewSeed.valid, 'The authenticated review seed is a valid current envelope.');
  const reviewData = parsedReviewSeed.envelope.data;
  reviewData.savedRhythms = reviewRhythmIds.map(id => ({
    id,
    title: 'Synthetic Review completion',
    description: 'Synthetic daily Rhythm for authenticated Review completion checks.',
    cadence: 'Daily',
    timeLabel: 'Morning',
    timeOfDay: 'morning',
    schedule: { frequency: 'daily' },
    scoring: {
      trackingStartDate: '2026-12-01',
      timeZone: 'UTC',
      scheduleHistory: [
        createRhythmSeason(id, '2026-12-01', { frequency: 'daily' }, 'morning')
      ]
    },
    personIds: [],
    categoryIds: [],
    snoozePeriods: []
  }));
  reviewData.savedRhythms.push({
    id: reviewWorkoutRhythmId,
    title: 'Synthetic Review workout Rhythm',
    description: 'Synthetic workout Rhythm for authenticated Review completion checks.',
    cadence: 'Daily',
    timeLabel: 'Morning',
    timeOfDay: 'morning',
    schedule: { frequency: 'daily' },
    scoring: {
      trackingStartDate: '2026-12-01',
      timeZone: 'UTC',
      scheduleHistory: [
        createRhythmSeason(reviewWorkoutRhythmId, '2026-12-01', { frequency: 'daily' }, 'morning')
      ]
    },
    createdLocalDate: '2026-12-01',
    createdTimeZone: 'UTC',
    personIds: [],
    categoryIds: ['health'],
    healthLogCapability: 'workout',
    primaryFoundationId: 'health-strength',
    secondaryFoundationIds: [],
    snoozePeriods: []
  });
  const reviewWorkouts = ['Synthetic Review workout', 'Synthetic Recovery workout'].map((name, index) => ({
    id: `${reviewWorkoutId}-${index + 1}`,
    name,
    muscleIds: ['chest' as const],
    sharedWith: [],
    exercises: [{
      id: `${reviewWorkoutId}-exercise-${index + 1}`,
      name: 'Bench Press',
      muscleIds: ['chest' as const],
      equipment: 'Barbell',
      loadMeaning: 'total' as const,
      restDurationSeconds: 180,
      sets: [{
        id: `${reviewWorkoutId}-set-${index + 1}`,
        targetReps: 8,
        targetLoad: { kind: 'external' as const, meaning: 'total' as const, value: 100, unit: 'lb' as const }
      }]
    }]
  }));
  reviewData.strength.savedWorkouts = reviewWorkouts;
  reviewData.strength.rhythmModes = [{
    rhythmId: reviewWorkoutRhythmId,
    mode: 'specific',
    workoutId: reviewWorkouts[0]!.id
  }];
  reviewData.completedRhythmIds = [];
  reviewData.datedRhythmCompletions = [];
  reviewData.activeRhythmCompletions = [];
  reviewData.rhythmCompletionOverrides = [];
  reviewData.removedSeedCompletionIds = [];
  reviewData.rhythmHistoryIds = [...reviewRhythmIds, reviewWorkoutRhythmId];
  reviewData.archivedRhythmIds = todayRhythms.map(rhythm => rhythm.id);
  reviewSeedState.tend2AuthenticatedEnvelope = createPreviewEnvelope(reviewData);
  await saveSyntheticState(reviewSeedRow, reviewSeedState);
  await page.reload();
  await page.getByRole('button', { name: 'Survey' }).waitFor();
  await page.getByRole('button', { name: 'Survey', exact: true }).click();
  await page.getByRole('tab', { name: 'Review', exact: true }).click();

  const followThroughHelp = page.getByRole('button', { name: 'About Follow-through' });
  await followThroughHelp.click();
  await page.getByText('How often you followed through').waitFor();
  await page.keyboard.press('Escape');

  const trendSection = page.locator('.weekly-review__trend');
  const trendToggle = trendSection.getByRole('button', { name: /^(?:Collapse|Expand) Trends$/ });
  if (await trendToggle.getAttribute('aria-expanded') !== 'true') await trendToggle.click();
  assert.equal(await trendToggle.getAttribute('aria-expanded'), 'true');
  await trendToggle.click();
  assert.equal(await trendToggle.getAttribute('aria-expanded'), 'false');
  assert.equal(await page.locator('#weekly-review-trend-content').isVisible(), false);

  const categorySection = page.locator('.weekly-review__category-overview');
  const categoryToggle = categorySection.getByRole('button', {
    name: /^(?:Collapse|Expand) Category balance$/
  });
  if (await categoryToggle.getAttribute('aria-expanded') !== 'true') await categoryToggle.click();
  assert.equal(await categoryToggle.getAttribute('aria-expanded'), 'true');
  await categoryToggle.click();
  assert.equal(await categoryToggle.getAttribute('aria-expanded'), 'false');
  assert.equal(await page.locator('#weekly-review-category-content').isVisible(), false);

  const reviewResults = page.getByRole('region', { name: 'Rhythm occurrence list' });
  await reviewResults.getByText('Synthetic Review completion', { exact: true }).first().waitFor();
  let openStatusTab = reviewResults.getByRole('tab', { name: /^Open/ });
  await openStatusTab.waitFor();
  await openStatusTab.click();
  assert.equal(await reviewResults.locator('[data-weekly-review-rhythm-id]')
    .filter({ hasText: 'Synthetic Review completion' }).count(), 2,
  'Rhythms with the same title remain separate groups by stable ID.');

  const firstReviewCard = () => reviewResults.locator(
    `[data-weekly-review-rhythm-id="${reviewRhythmIds[0]}"]`
  );
  const secondReviewCard = () => reviewResults.locator(
    `[data-weekly-review-rhythm-id="${reviewRhythmIds[1]}"]`
  );
  await firstReviewCard().getByRole('button', { name: /Show details/ }).click();
  await secondReviewCard().getByRole('button', { name: /Show details/ }).click();
  assert.equal(await reviewResults.locator('[data-review-open-occurrence-date]').count(), 3,
    'The Open list retains each individual occurrence despite grouping by Rhythm.');
  const reviewNextTimeButton = firstReviewCard().getByRole('button', {
    name: 'Plan next time for Synthetic Review completion'
  });
  await reviewNextTimeButton.waitFor();
  const revisionBeforeReviewPlan = (await accountRow()).revision;
  await reviewNextTimeButton.click();
  const reviewPlanDialog = page.getByRole('dialog', { name: 'Make a plan' });
  await reviewPlanDialog.waitFor();
  assert.equal(
    (await reviewPlanDialog.locator('.planning-plan-dialog__source h3').innerText()).trim(),
    'Synthetic Review completion'
  );
  assert.equal(
    (await reviewPlanDialog.locator('.planning-plan-dialog__source p').innerText()).trim(),
    formatPlanningDateRange('2026-12-19')
  );
  await reviewPlanDialog.getByRole('button', { name: 'Cancel' }).click();
  await reviewPlanDialog.waitFor({ state: 'detached' });
  assert.equal((await accountRow()).revision, revisionBeforeReviewPlan,
    'Review Plan next time targets the next eligible occurrence and does not write when dismissed.');
  const openTendButton = firstReviewCard().locator(
    '[data-review-open-occurrence-date="2026-12-19"] + button[data-rhythm-tend-button]'
  );
  assert.equal(await openTendButton.count(), 1, await firstReviewCard().innerText());
  assert.match(await openTendButton.getAttribute('aria-label') ?? '', /Dec 19/);
  await openTendButton.click();
  const openDateInput = page.getByLabel('Date') as Locator;
  assert.equal(await openDateInput.inputValue(), '2026-12-19');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await page.locator('dialog[open]').waitFor({ state: 'detached' });
  await page.getByRole('button', {
    name: 'Dismiss scoring feedback for Synthetic Review completion'
  }).click();
  saved = await waitForAccount(row => accountEnvelope(row).data.datedRhythmCompletions?.some(item =>
    item.rhythmId === reviewRhythmIds[0] && item.effectiveDate === '2026-12-19'
  ) ?? false, 'the Open Review occurrence to sync through authenticated PostgREST');
  let reviewCompletions = accountEnvelope(saved).data.datedRhythmCompletions ?? [];
  const openCompletion = reviewCompletions.find(item =>
    item.rhythmId === reviewRhythmIds[0] && item.effectiveDate === '2026-12-19'
  );
  assert.ok(openCompletion?.completedAt && openCompletion.recordedAt);
  assert.ok(await secondReviewCard().isVisible(),
    'Tending one occurrence does not complete the other Rhythm with the same title.');
  openStatusTab = reviewResults.getByRole('tab', { name: /^Open/ });
  assert.equal(await reviewResults.locator('[data-weekly-review-rhythm-id]')
    .filter({ hasText: 'Synthetic Review completion' }).count(), 1);

  const missedStatusTab = reviewResults.getByRole('tab', { name: /^Missed/ });
  await missedStatusTab.click();
  const missedReviewCard = firstReviewCard();
  const missedExpandButton = missedReviewCard.getByRole('button', { name: /Show details/ });
  if (await missedExpandButton.isVisible()) await missedExpandButton.click();
  const secondMissedExpand = secondReviewCard().getByRole('button', { name: /Show details/ });
  if (await secondMissedExpand.isVisible()) await secondMissedExpand.click();
  assert.equal(await reviewResults.locator('.weekly-review__occurrence').count(), 15,
    'Missed rows count individual occurrences across the selected week.');
  const missedOccurrenceRow = missedReviewCard.locator(
    '.weekly-review__occurrence[data-weekly-review-key$=":2026-12-18"]'
  );
  const missedTendButton = missedOccurrenceRow.locator('.weekly-review__tend-occurrence');
  assert.equal(await missedTendButton.count(), 1, await missedReviewCard.innerText());
  assert.match(await missedTendButton.getAttribute('aria-label') ?? '', /Dec 18, 2026/);
  await missedTendButton.click();
  assert.equal(await (page.getByLabel('Date') as Locator).inputValue(), '2026-12-18');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await page.locator('dialog[open]').waitFor({ state: 'detached' });
  await page.getByRole('button', {
    name: 'Dismiss scoring feedback for Synthetic Review completion'
  }).click();
  saved = await waitForAccount(row => accountEnvelope(row).data.datedRhythmCompletions?.some(item =>
    item.rhythmId === reviewRhythmIds[0]
      && item.effectiveDate === '2026-12-18'
      && item.recordedAt?.startsWith('2026-12-19')
  ) ?? false, 'the historical Missed occurrence and its separate save timestamp to sync');
  reviewCompletions = accountEnvelope(saved).data.datedRhythmCompletions ?? [];
  const historicalCompletion = reviewCompletions.find(item =>
    item.rhythmId === reviewRhythmIds[0] && item.effectiveDate === '2026-12-18'
  );
  assert.ok(historicalCompletion?.completedAt && historicalCompletion.recordedAt);
  assert.equal(historicalCompletion.effectiveDate, '2026-12-18');
  assert.match(historicalCompletion.recordedAt, /^2026-12-19/,
    'A historical occurrence keeps its scheduled date distinct from when it was recorded.');

  const workoutReviewCard = reviewResults.locator(
    `[data-weekly-review-rhythm-id="${reviewWorkoutRhythmId}"]`
  );
  const workoutExpandButton = workoutReviewCard.getByRole('button', { name: /Show details/ });
  if (await workoutExpandButton.isVisible()) await workoutExpandButton.click();
  const missedWorkoutTendButton = workoutReviewCard
    .locator('.weekly-review__occurrence[data-weekly-review-key$=":2026-12-18"]')
    .locator('.weekly-review__tend-occurrence');
  assert.equal(await missedWorkoutTendButton.count(), 1);
  await missedWorkoutTendButton.click();
  const workoutLogDialog = page.getByRole('dialog', { name: 'Log workout' });
  await workoutLogDialog.waitFor();
  assert.equal(await (workoutLogDialog.getByLabel('Workout date') as Locator).inputValue(), '2026-12-18');
  await workoutLogDialog.getByRole('button', { name: 'Save workout' }).click();
  await workoutLogDialog.waitFor({ state: 'detached' });
  await page.getByRole('button', {
    name: 'Dismiss scoring feedback for Synthetic Review workout Rhythm'
  }).click();
  saved = await waitForAccount(row => accountEnvelope(row).data.strength?.workouts.some(log =>
    log.rhythmId === reviewWorkoutRhythmId
      && log.rhythmOccurrence === '2026-12-18'
      && log.completionId !== undefined
  ) ?? false, 'the Review historical workout and linked completion to sync');
  const savedWorkoutLog = accountEnvelope(saved).data.strength?.workouts.find(log =>
    log.rhythmId === reviewWorkoutRhythmId
  );
  assert.ok(savedWorkoutLog);
  assert.equal(savedWorkoutLog.date, '2026-12-18');
  assert.equal(savedWorkoutLog.rhythmOccurrence, '2026-12-18');
  const workoutCompletion = accountEnvelope(saved).data.datedRhythmCompletions?.find(item =>
    item.id === savedWorkoutLog.completionId
  );
  assert.equal(workoutCompletion?.effectiveDate, '2026-12-18');
  assert.match(workoutCompletion?.recordedAt ?? '', /^2026-12-19/,
    'The workout occurrence date remains distinct from its actual save date.');

  await reviewResults.getByRole('tab', { name: /^Tended/ }).click();
  const historicalUndo = firstReviewCard().getByRole('button', {
    name: /Undo Tend for Synthetic Review completion on .*Dec 18, 2026/
  });
  await historicalUndo.click();
  saved = await waitForAccount(row => !(accountEnvelope(row).data.datedRhythmCompletions ?? []).some(item =>
    item.rhythmId === reviewRhythmIds[0] && item.effectiveDate === '2026-12-18'
  ), 'Review Undo to remove only the historical completion');
  assert.ok((accountEnvelope(saved).data.datedRhythmCompletions ?? []).some(item =>
    item.rhythmId === reviewRhythmIds[0] && item.effectiveDate === '2026-12-19'
  ), 'Undoing a historical completion preserves the separate Open completion.');

  await page.reload();
  await page.getByRole('button', { name: 'Survey' }).waitFor();
  const secondClient = await context.newPage();
  await secondClient.clock.install({ time: new Date('2026-12-19T12:00:00.000Z') });
  await secondClient.goto(`${appUrl}/app-preview`);
  await secondClient.getByRole('button', { name: 'Survey' }).waitFor();
  await secondClient.getByRole('button', { name: 'Survey', exact: true }).click();
  await secondClient.getByRole('tab', { name: 'Review', exact: true }).click();
  const secondClientReview = secondClient.getByRole('region', { name: 'Rhythm occurrence list' });
  await secondClientReview.getByRole('tab', { name: /^Tended/ }).waitFor();

  const staleClientRow = await accountRow();
  const staleClientState = JSON.parse(JSON.stringify(staleClientRow.state)) as Record<string, unknown>;
  const secondClientMissed = secondClientReview.getByRole('tab', { name: /^Missed/ });
  await secondClientMissed.click();
  const secondClientCard = secondClient.locator(
    `[data-weekly-review-rhythm-id="${reviewRhythmIds[0]}"]`
  );
  const secondClientExpand = secondClientCard.getByRole('button', { name: /Show details/ });
  if (await secondClientExpand.isVisible()) await secondClientExpand.click();
  await secondClientCard.getByRole('button', {
    name: /Tend Synthetic Review completion occurrence on .*Dec 17, 2026/
  }).click();
  await secondClient.getByRole('button', { name: 'Save', exact: true }).click();
  saved = await waitForAccount(row => accountEnvelope(row).data.datedRhythmCompletions?.some(item =>
    item.rhythmId === reviewRhythmIds[0] && item.effectiveDate === '2026-12-17'
  ) ?? false, 'a second authenticated client completion to sync');

  const staleSave = await fetch(`${postgrestUrl}/rpc/tend_save_user_state`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${token}`,
      'content-type': 'application/json'
    },
    body: JSON.stringify({
      p_state: staleClientState,
      p_expected_revision: staleClientRow.revision,
      p_schema_version: 1
    })
  });
  assert.ok(staleSave.status >= 400 && staleSave.status < 500,
    'A stale authenticated client cannot overwrite a concurrent completion.');
  assert.match(await staleSave.text(), /Stale revision/);
  const afterStaleReviewSave = await accountRow();
  assert.equal(afterStaleReviewSave.revision, saved.revision);
  reviewCompletions = accountEnvelope(afterStaleReviewSave).data.datedRhythmCompletions ?? [];
  assert.ok(reviewCompletions.some(item =>
    item.rhythmId === reviewRhythmIds[0] && item.effectiveDate === '2026-12-17'
  ));
  assert.ok(reviewCompletions.some(item =>
    item.rhythmId === reviewRhythmIds[0] && item.effectiveDate === '2026-12-19'
  ));
  assert.equal(reviewCompletions.some(item =>
    item.rhythmId === reviewRhythmIds[0] && item.effectiveDate === '2026-12-18'
  ), false);
  await secondClient.close();
  await page.reload();
  await page.getByRole('button', { name: 'Survey' }).waitFor();
  await page.getByRole('button', { name: 'Survey', exact: true }).click();
  await page.getByRole('tab', { name: 'Review', exact: true }).click();
  const reloadedReview = page.getByRole('region', { name: 'Rhythm occurrence list' });
  await reloadedReview.getByRole('tab', { name: /^Tended/ }).click();
  const reloadedFirstCard = reloadedReview.locator(
    `[data-weekly-review-rhythm-id="${reviewRhythmIds[0]}"]`
  );
  const reloadedExpand = reloadedFirstCard.getByRole('button', { name: /Show details/ });
  if (await reloadedExpand.isVisible()) await reloadedExpand.click();
  await page.locator(
    `.weekly-review__occurrence[data-weekly-review-key^="${reviewRhythmIds[0]}:2026-12-17"]`
  ).waitFor();
  assert.equal(await page.locator(
    `.weekly-review__occurrence[data-weekly-review-key^="${reviewRhythmIds[0]}:2026-12-18"]`
  ).count(), 0);

  await page.getByRole('button', { name: 'Open settings menu' }).click();
  const settings = page.getByRole('dialog', { name: 'Settings' });
  await settings.getByRole('button', { name: 'Save & sync' }).click();
  await page.getByRole('heading', { name: 'Save & sync' }).waitFor();
  await page.getByRole('button', { name: 'Backup & recovery' }).click();
  await page.getByRole('heading', { name: 'Backup & recovery' }).waitFor();
  await page.getByRole('heading', { name: 'Saved versions' }).waitFor();

  let oldBackupDetail: Locator | null = null;
  await page.getByRole('button', { name: 'View backup' }).first().waitFor({ timeout: 15_000 });
  const viewButtons = page.getByRole('button', { name: 'View backup' });
  const availableBackupDetails: string[] = [];
  for (let index = 0; index < await viewButtons.count(); index += 1) {
    await viewButtons.nth(index).click();
    const detail = page.getByRole('dialog', { name: 'Backup details' });
    await detail.waitFor();
    await page.waitForTimeout(500);
    await detail.getByText('Saved schema', { exact: true }).waitFor({ timeout: 5_000 }).catch(() => undefined);
    const detailText = await detail.innerText();
    availableBackupDetails.push(detailText.replace(/\s+/g, ' ').slice(0, 500));
    if (/Saved schema\s*v65/i.test(detailText) || /Saved schema\s*65/i.test(detailText)) {
      oldBackupDetail = detail;
      break;
    }
    await detail.getByRole('button', { name: 'Close', exact: true }).click();
  }
  assert.ok(
    oldBackupDetail,
    `The saved v65 backup should be available through the authenticated UI. Available details: ${availableBackupDetails.join(' | ')}`
  );
  assert.match(await oldBackupDetail.innerText(), /Snooze history and frozen scores/);
  await oldBackupDetail.getByRole('button', { name: 'Restore this backup' }).click();
  const restoreReview = page.getByRole('dialog', { name: 'Restore this backup?' });
  await restoreReview.waitFor();
  assert.match(await restoreReview.innerText(), /This replaces your account data across devices/);
  assert.match(await restoreReview.innerText(), /The selected saved version stays unchanged/);
  assert.match(await restoreReview.innerText(), /v65 to v68/);
  await restoreReview.getByRole('button', { name: 'Restore this backup', exact: true }).click();
  let restored: BrowserAccountRow;
  try {
    restored = await waitForAccount(row => row.revision > reloaded.revision
      && accountEnvelope(row).schemaVersion === 68
      && accountEnvelope(row).data.savedRhythms.every(item =>
        item.snoozePeriods === undefined
        || (Array.isArray(item.snoozePeriods) && item.snoozePeriods.length === 0)
      )
      && accountEnvelope(row).data.planningPlans.length === 0
      && accountEnvelope(row).data.planningSettings.length === 0,
    'the confirmed older-backup upgrade restore');
  } catch (error) {
    const current = await accountRow();
    console.error(`Synthetic post-restore account: ${JSON.stringify({
      revision: current.revision,
      schemaVersion: accountEnvelope(current).schemaVersion,
      planningPlans: accountEnvelope(current).data.planningPlans.length,
      planningSettings: accountEnvelope(current).data.planningSettings.length,
      rhythms: accountEnvelope(current).data.savedRhythms.map(item => ({
        title: item.title,
        snoozePeriods: item.snoozePeriods?.length ?? null
      }))
    })}`);
    console.error(`Synthetic backup request trace: ${backendTrace.join('; ') || 'none'}`);
    throw error;
  }
  assert.ok(restored.revision > reloaded.revision);
  assert.ok(accountEnvelope(restored).data.people.length > 0);

  const originalBackup = await fetch(`${postgrestUrl}/rpc/tend_preview_account_backup`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${token}`,
      'content-type': 'application/json'
    },
    body: JSON.stringify({ p_label_id: olderBackupId })
  });
  assert.equal(originalBackup.status, 200);
  const originalPreview = await originalBackup.json() as { sourcePayloadHash: string };
  assert.equal(originalPreview.sourcePayloadHash, olderBackupHash, 'The original backup remains immutable.');
  const backupListResponse = await fetch(`${postgrestUrl}/rpc/tend_list_account_backups`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${token}`,
      'content-type': 'application/json'
    },
    body: '{}'
  });
  assert.equal(backupListResponse.status, 200);
  const backupList = await backupListResponse.json() as {
    labels: Array<{ kind: string; restoreSourceLabelId?: string; protected: boolean }>;
  };
  assert.ok(backupList.labels.some(label =>
    label.kind === 'pre-restore'
    && label.restoreSourceLabelId === olderBackupId
    && label.protected
  ), 'The confirmed restore creates a protected safety copy.');

  const oldClientWrite = await fetch(`${postgrestUrl}/rpc/tend_save_user_state`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${token}`,
      'content-type': 'application/json'
    },
    body: JSON.stringify({
      p_state: {
        ...restored.state,
        tend2AuthenticatedEnvelope: {
          ...accountEnvelope(restored),
          schemaVersion: 66
        }
      },
      p_expected_revision: restored.revision,
      p_schema_version: 1
    })
  });
  assert.ok(oldClientWrite.status >= 400 && oldClientWrite.status < 500);
  const rejectedBody = await oldClientWrite.text();
  assert.match(rejectedBody, /TEND_COMPATIBILITY:/);
  assert.equal((await accountRow()).revision, restored.revision, 'Rejected older-client writes do not advance revision.');

  console.log('PASS: synthetic authenticated Review Open/Missed and specialized workout completion, occurrence counts and stable-ID grouping, scheduled versus recorded dates, Undo, cross-tab reload, stale-client rejection without history overwrite, plus PostgREST Snooze, Priority, planning/Spark lifecycle, linked-step deletion, backup restore, immutable source, safety copy, and old-client compatibility.');
} finally {
  await context.close();
  await browser.close();
  await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
}
