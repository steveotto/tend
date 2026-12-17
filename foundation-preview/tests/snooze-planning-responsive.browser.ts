import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { launchTestBrowser } from './browser-runtime.ts';
import { brandPolishFixture } from './brand-polish-fixtures.ts';
import { createPreviewEnvelope, parsePreviewBackup } from '../src/domain/preview-state.ts';
import { createRhythmDraft, saveRhythmDraft } from '../src/domain/rhythm-editor.ts';
import type { SavedRhythm } from '../src/domain/rhythm-editor.ts';
import { createRhythmSnoozePeriod } from '../src/domain/rhythm-snooze.ts';
import { completePersonSpark } from '../src/domain/person-sparks.ts';
import { createFriendshipData } from '../src/domain/friendships.ts';
import { planningPlanKey, savePlanningPlanCommand } from '../src/domain/planning.ts';
import { PREVIEW_ACCOUNT_STORAGE_PREFIX } from '../src/storage/preview-storage.ts';
import type { RhythmSnoozePeriod } from '../src/domain/rhythm-snooze.ts';

const date = '2026-12-13';
const instant = new Date('2026-12-13T17:00:00.000Z');
const personId = 'sample-person-avery';
const longTitle = 'Bedtime Prayer + Chat with Leah about the upcoming family visit and other plans';
const sourceRhythmId = 'user-rhythm-92000000-0000-4000-8000-000000000001';
const indefiniteRhythmId = 'user-rhythm-92000000-0000-4000-8000-000000000002';
const planId = planningPlanKey('rhythm', sourceRhythmId, '2026-12-20');
const accountId = 'a0000000-0000-4000-8000-000000000001';
const storageKey = `${PREVIEW_ACCOUNT_STORAGE_PREFIX}:${accountId}`;
const screenshotDirectory = path.resolve(
  process.env.TEND_SNOOZE_SCREENSHOTS ?? '/tmp/tend-snooze-planning-responsive'
);
const sizes = ['large', 'medium', 'small'] as const;
const palettes = ['soft', 'bright', 'bright-white'] as const;
const widths = [320, 375, 390, 430] as const;

function snoozePeriod(id: string, endDateExclusive: string | null): RhythmSnoozePeriod {
  return createRhythmSnoozePeriod({
    id,
    period: { startDate: date, endDateExclusive },
    timeZone: 'America/New_York',
    now: instant,
    currentDate: date,
    currentTime: '12:00'
  });
}

function addRhythm(
  rhythms: readonly SavedRhythm[],
  input: { id: string; title: string; period: RhythmSnoozePeriod }
): SavedRhythm[] {
  const result = saveRhythmDraft(
    rhythms,
    {
      ...createRhythmDraft(['faith']),
      title: input.title,
      timeLabel: 'Anytime',
      personIds: [personId],
      primaryFoundationId: 'faith-scripture'
    },
    input.id,
    'create',
    { currentDate: date, deviceTimeZone: 'America/New_York' }
  );
  assert.ok(result.savedRhythms, JSON.stringify(result.errors));
  return result.savedRhythms.map(rhythm => rhythm.id === input.id
    ? { ...rhythm, snoozePeriods: [input.period] }
    : rhythm);
}

function fixture(size: typeof sizes[number]): string {
  const { data } = brandPolishFixture('populated', size);
  const person = data.people.find(item => item.id === personId);
  assert.ok(person);
  person.displayName = 'Leah Example';
  data.savedRhythms = data.savedRhythms.map(rhythm => rhythm.title === 'Read scripture'
    ? {
        ...rhythm,
        title: 'Read',
        timeLabel: 'Anytime',
        timeOfDay: 'anytime',
        priority: { startDate: date, endDateExclusive: '2026-12-14' }
      }
    : rhythm);
  const rhythms = addRhythm(data.savedRhythms, {
    id: sourceRhythmId,
    title: longTitle,
    period: snoozePeriod('finite-snooze-layout', '2026-12-14')
  });
  data.savedRhythms = addRhythm(rhythms, {
    id: indefiniteRhythmId,
    title: 'Quiet Reflection for Leah',
    period: snoozePeriod('indefinite-snooze-layout', null)
  });
  data.rhythmHistoryIds = [...data.rhythmHistoryIds, indefiniteRhythmId];

  const savedPlan = savePlanningPlanCommand({
    plan: {
      id: planId,
      sourceKind: 'rhythm',
      sourceId: sourceRhythmId,
      occurrenceDate: '2026-12-20',
      firstStep: 'Prepare for family visit',
      revisitDate: date
    },
    leadTime: { kind: 'one-week' },
    mode: 'new',
    plans: data.planningPlans,
    settings: data.planningSettings,
    sparks: data.personSparks,
    ownerId: personId
  });
  if (!savedPlan.ok) throw new Error(savedPlan.error);
  data.planningPlans = savedPlan.plans;
  data.planningSettings = savedPlan.settings;
  data.personSparks = savedPlan.sparks;

  const completedPlanId = planningPlanKey('rhythm', sourceRhythmId, '2026-12-27');
  const completedPlan = savePlanningPlanCommand({
    plan: {
      id: completedPlanId,
      sourceKind: 'rhythm',
      sourceId: sourceRhythmId,
      occurrenceDate: '2026-12-27',
      firstStep: 'Completed preparation step',
      revisitDate: '2026-12-12'
    },
    leadTime: { kind: 'one-week' },
    mode: 'new',
    plans: data.planningPlans,
    settings: data.planningSettings,
    sparks: data.personSparks,
    ownerId: personId
  });
  if (!completedPlan.ok) throw new Error(completedPlan.error);
  data.planningPlans = completedPlan.plans;
  data.planningSettings = completedPlan.settings;
  const completedSparkId = completedPlan.plans.find(plan => plan.id === completedPlanId)?.linkedSparkId;
  if (!completedSparkId) throw new Error('Expected the completed plan to link a Spark.');
  const completed = completePersonSpark(
    completedPlan.sparks,
    data.friendships ?? createFriendshipData(),
    completedSparkId,
    {
      id: 'responsive-completed-planning-step',
      type: 'time-together',
      date: '2026-12-12',
      participantIds: [personId]
    }
  );
  if (!completed.ok) throw new Error(completed.error);
  data.personSparks = completed.value.sparks;
  data.friendships = completed.value.friendships;

  const raw = JSON.stringify(createPreviewEnvelope(data));
  const parsed = parsePreviewBackup(raw, date);
  assert.ok(parsed.valid, parsed.valid ? '' : parsed.message);
  return raw;
}

const socket = net.createServer();
await new Promise<void>(resolve => socket.listen(0, '127.0.0.1', resolve));
const address = socket.address();
if (!address || typeof address === 'string') throw new Error('No preview port');
const port = address.port;
await new Promise<void>(resolve => socket.close(() => resolve()));
const previewDirectory = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const server = spawn(process.execPath, [
  path.join(previewDirectory, 'node_modules/vite/bin/vite.js'),
  '--host',
  '127.0.0.1',
  '--port',
  String(port),
  '--strictPort'
], { stdio: 'pipe', cwd: previewDirectory });
const appUrl = `http://127.0.0.1:${port}`;
const browser = await launchTestBrowser();
const manifest: Array<Record<string, unknown>> = [];

async function assertNoHorizontalOverflow(page: import('playwright').Page, label: string) {
  const metrics = await page.evaluate(() => ({
    viewport: window.innerWidth,
    document: document.documentElement.scrollWidth,
    body: document.body.scrollWidth
  }));
  assert.equal(metrics.document, metrics.viewport, `${label}: document overflow`);
  assert.equal(metrics.body, metrics.viewport, `${label}: body overflow`);
}

function contrastRatio(foreground: string, background: string): number {
  const luminance = (color: string) => {
    const channels = color.match(/\d+(?:\.\d+)?/g)?.slice(0, 3).map(Number);
    if (!channels || channels.length !== 3) throw new Error(`Expected an RGB color, received ${color}.`);
    const linearize = (channel: number) => {
      const linear = channel / 255;
      return linear <= 0.04045 ? linear / 12.92 : ((linear + 0.055) / 1.055) ** 2.4;
    };
    return 0.2126 * linearize(channels[0]!)
      + 0.7152 * linearize(channels[1]!)
      + 0.0722 * linearize(channels[2]!);
  };
  const values = [luminance(foreground), luminance(background)].sort((left, right) => right - left);
  return (values[0]! + 0.05) / (values[1]! + 0.05);
}

async function capture(
  page: import('playwright').Page,
  name: string,
  width: number,
  size: typeof sizes[number],
  palette: typeof palettes[number]
) {
  const identityComparison = width === 430
    && (name === 'identity-comparison' || name === 'ahead-identity-comparison');
  const aheadRhythmCard = width === 390
    && size === 'medium'
    && palette === 'soft'
    && (name === 'ahead-rhythm-collapsed' || name === 'ahead-rhythm-expanded');
  if (!(width === 320 && size === 'large'
    || width === 430 && size === 'small' && palette === 'soft'
    || identityComparison
    || aheadRhythmCard)) return;
  const filename = `${width}-${size}-${palette}-${name}.png`;
  await page.screenshot({ path: path.join(screenshotDirectory, filename), fullPage: true });
  manifest.push({ width, size, palette, page: name, filename });
}

try {
  for (let attempt = 0; attempt < 80; attempt += 1) {
    try {
      if ((await fetch(appUrl)).ok) break;
    } catch { /* Wait for the local Vite server to start. */ }
    await delay(250);
  }
  await mkdir(screenshotDirectory, { recursive: true });

  for (const width of widths) {
    for (const size of sizes) {
      for (const palette of palettes) {
        const context = await browser.newContext({
          viewport: { width, height: 844 },
          deviceScaleFactor: 1,
          timezoneId: 'America/New_York',
          reducedMotion: 'reduce'
        });
        const raw = fixture(size);
        await context.addInitScript(({ rawState, key, id, scorePalette }) => {
          window.localStorage.setItem(key, rawState);
          window.localStorage.setItem('tend:appearance:score-colors:v1', JSON.stringify({
            ranges: { redMax: 20, yellowMax: 70 },
            barStyle: 'solid',
            palette: scorePalette
          }));
          const session = { user: { id, email: 'responsive-review@example.test' } };
          Object.assign(window, {
            supabase: {
              createClient: () => ({
                auth: {
                  onAuthStateChange(callback: (event: string, session: unknown) => void) {
                    callback('INITIAL_SESSION', session);
                    return { data: { subscription: { unsubscribe() {} } } };
                  },
                  async signOut() { return { error: null }; }
                }
              })
            }
          });
        }, { rawState: raw, key: storageKey, id: accountId, scorePalette: palette });
        await context.route('**/*', route =>
          new URL(route.request().url()).origin === appUrl ? route.continue() : route.abort());
        const page = await context.newPage();
        page.setDefaultTimeout(8_000);
        await page.clock.setFixedTime(instant);
        await page.goto(`${appUrl}/app-preview.html?identity=dashboard`);
        await page.locator('.home-today-plan').waitFor();
        await page.evaluate(() => window.dispatchEvent(
          new CustomEvent('tend-preview-test-identity', { detail: 'account-a' })
        ));
        await page.waitForFunction(expected =>
          document.querySelector('.app-head-settings-trigger')?.getAttribute('data-text-size') === expected,
        size);

        await page.getByRole('button', { name: 'Full day', exact: true }).click();
        const snoozedGroup = page.locator('.home-today-plan__snoozed-group');
        await snoozedGroup.waitFor();
        if (!(await snoozedGroup.locator('summary').evaluate(node =>
          node.parentElement?.hasAttribute('open')
        ))) {
          await snoozedGroup.locator('summary').click();
        }
        const snoozedRow = page.locator('.home-today-plan__row--snoozed')
          .filter({ hasText: 'Bedtime Prayer + Chat' });
        await snoozedRow.waitFor({ state: 'visible' });
        const snoozeStatus = snoozedRow.locator('.rhythm-snooze-indicator');
        assert.match(await snoozeStatus.innerText(), /Snoozed\s+Resumes Mon, Dec 14/);
        assert.equal(await snoozeStatus.locator('svg').getAttribute('aria-hidden'), 'true');
        const indefiniteRow = page.locator('.home-today-plan__row--snoozed')
          .filter({ hasText: 'Quiet Reflection for Leah' });
        await indefiniteRow.waitFor({ state: 'visible' });
        assert.match(await indefiniteRow.innerText(), /Until you turn it off/);
        const rowLayout = await snoozedRow.evaluate(row => {
          const title = row.querySelector<HTMLElement>('.home-today-plan__title')!;
          const meta = row.querySelector<HTMLElement>('.home-today-plan__row-meta')!;
          const actions = row.querySelector<HTMLElement>('.home-today-plan__row-actions')!;
          const rowRect = row.getBoundingClientRect();
          const titleRect = title.getBoundingClientRect();
          const metaRect = meta.getBoundingClientRect();
          const actionRect = actions.getBoundingClientRect();
          return {
            whiteSpace: getComputedStyle(title).whiteSpace,
            titleWidth: titleRect.width,
            rowWidth: rowRect.width,
            titleBottom: titleRect.bottom,
            metaTop: metaRect.top,
            actionRight: actionRect.right,
            rowRight: rowRect.right,
            flexibleBadges: row.querySelectorAll('.home-today-plan__flexible').length
          };
        });
        assert.equal(rowLayout.whiteSpace, 'normal');
        assert.ok(rowLayout.titleWidth >= 0.45 * rowLayout.rowWidth, 'Snoozed title has a usable text column.');
        assert.ok(rowLayout.metaTop >= rowLayout.titleBottom - 1, 'Snooze status follows the title.');
        assert.ok(rowLayout.actionRight <= rowLayout.rowRight + 1, 'Snoozed controls stay inside the row.');
        assert.equal(rowLayout.flexibleBadges, 1, 'A snoozed Flexible Rhythm keeps one visible badge.');
        const outerCard = snoozedRow.locator('xpath=..');
        const priorityItem = page.locator('.home-today-plan__item.rhythm-card--prioritized')
          .filter({ hasText: 'Read' });
        await priorityItem.waitFor({ state: 'visible' });
        const priorityBorder = await priorityItem.evaluate(element => getComputedStyle(element).borderTopColor);
        assert.equal(priorityBorder, 'rgb(138, 106, 36)', 'Priority retains its existing gold border.');
        const normalFlexibleBadge = page.locator(
          '.home-today-plan__item:not(.rhythm-card--snoozed) .home-today-plan__flexible'
        ).filter({ hasText: 'FLEXIBLE' }).first();
        await normalFlexibleBadge.waitFor({ state: 'visible' });
        const normalFlexibleColors = await normalFlexibleBadge.evaluate(element => {
          const probe = document.createElement('span');
          probe.style.backgroundColor = 'var(--score-soft-yellow-tint)';
          probe.style.color = 'var(--score-soft-yellow-text)';
          document.body.append(probe);
          const expected = {
            background: getComputedStyle(probe).backgroundColor,
            text: getComputedStyle(probe).color
          };
          probe.remove();
          return {
            background: getComputedStyle(element).backgroundColor,
            text: getComputedStyle(element).color,
            expectedBackground: expected.background,
            expectedText: expected.text
          };
        });
        assert.notEqual(normalFlexibleColors.background, 'rgb(69, 72, 120)');
        assert.notEqual(normalFlexibleColors.text, 'rgb(255, 255, 255)');
        assert.equal(normalFlexibleColors.background, normalFlexibleColors.expectedBackground);
        assert.equal(normalFlexibleColors.text, normalFlexibleColors.expectedText);
        const snoozeColors = await outerCard.evaluate(element => ({
          background: getComputedStyle(element).backgroundColor,
          border: getComputedStyle(element).borderTopColor,
          status: getComputedStyle(element.querySelector('.rhythm-snooze-indicator')!).color,
          moon: getComputedStyle(element.querySelector('.rhythm-snooze-indicator svg')!).color,
          flexibleBadge: getComputedStyle(element.querySelector('.home-today-plan__flexible')!).backgroundColor,
          flexibleBadgeText: getComputedStyle(element.querySelector('.home-today-plan__flexible')!).color,
          divider: getComputedStyle(document.documentElement).getPropertyValue('--tend-snooze-border').trim()
        }));
        assert.equal(snoozeColors.background, 'rgb(238, 240, 248)');
        assert.equal(snoozeColors.border, 'rgb(69, 72, 120)');
        assert.equal(snoozeColors.status, 'rgb(69, 72, 120)');
        assert.equal(snoozeColors.moon, 'rgb(69, 72, 120)');
        assert.equal(snoozeColors.flexibleBadge, 'rgb(69, 72, 120)');
        assert.equal(snoozeColors.flexibleBadgeText, 'rgb(255, 255, 255)');
        assert.equal(snoozeColors.divider, '#cdd1e7');
        assert.ok(contrastRatio(snoozeColors.status, snoozeColors.background) >= 4.5,
          'Snooze status meets WCAG AA text contrast.');
        assert.ok(contrastRatio(snoozeColors.flexibleBadgeText, snoozeColors.flexibleBadge) >= 4.5,
          'The snoozed Flexible badge meets WCAG AA text contrast.');
        await capture(page, 'today-collapsed', width, size, palette);

        await snoozedRow.click();
        const expanded = outerCard.locator('.home-today-plan__expanded');
        await expanded.waitFor({ state: 'visible' });
        assert.equal(await expanded.getByRole('heading', { name: longTitle, exact: true }).count(), 0);
        assert.equal(await expanded.locator('.rhythm-snooze-indicator').count(), 0);
        await assertNoHorizontalOverflow(page, `${width}/${size}/${palette} Today expanded`);
        await capture(page, 'today-expanded', width, size, palette);

        const prayer = page.locator('.today-prayer-section .prayer-entry-module').first();
        await prayer.waitFor();
        const prayerSurface = await prayer.evaluate(element => getComputedStyle(element).backgroundColor);
        assert.notEqual(prayerSurface, snoozeColors.background, 'Prayer request keeps its separate surface.');
        await page.getByText('Prepare for family visit', { exact: true }).waitFor();
        await capture(page, 'identity-comparison', width, size, palette);

        await page.getByRole('navigation', { name: 'Tools and navigation' })
          .getByRole('button', { name: 'Focus', exact: true }).click();
        const focusSnoozed = page.getByRole('region', { name: 'Snoozed Rhythms' });
        await focusSnoozed.waitFor();
        await focusSnoozed.getByRole('button', { name: /Snoozed ·/ }).click();
        await focusSnoozed.getByText('Snoozed', { exact: true }).first().waitFor();
        const focusCard = focusSnoozed.locator('.today-rhythm-details-dialog--snoozed').first();
        const focusColors = await focusCard.evaluate(element => ({
          background: getComputedStyle(element).backgroundColor,
          border: getComputedStyle(element).borderTopColor
        }));
        assert.deepEqual(focusColors, {
          background: 'rgb(238, 240, 248)',
          border: 'rgb(69, 72, 120)'
        });
        await assertNoHorizontalOverflow(page, `${width}/${size}/${palette} Focus`);
        await capture(page, 'focus', width, size, palette);

        await page.getByRole('navigation', { name: 'Tools and navigation' })
          .getByRole('button', { name: 'Survey', exact: true }).click();
        await page.getByRole('tab', { name: 'Ahead' }).click();
        const aheadSnoozedGroup = page.locator('.ahead-view__snoozed');
        await aheadSnoozedGroup.waitFor();
        await aheadSnoozedGroup.getByRole('heading', { name: /Snoozed/ }).waitFor();
        const aheadSnoozed = page.locator('.ahead-view .rhythm-card--snoozed')
          .filter({ hasText: 'Bedtime Prayer + Chat' });
        await aheadSnoozed.waitFor({ state: 'visible' });
        const aheadDisclosure = aheadSnoozed.locator('.rhythm-card__planning-details');
        assert.equal(await aheadDisclosure.getAttribute('aria-expanded'), 'false');
        const aheadCardScreenshot = async (state: 'collapsed' | 'expanded') => {
          if (process.env.TEND_SNOOZE_SCREENSHOTS
            && width === 390
            && size === 'medium'
            && palette === 'soft') {
            await page.setViewportSize({ width, height: 1400 });
            await aheadSnoozed.screenshot({
              path: path.join(
                screenshotDirectory,
                `ahead-rhythm-${state}-long-title-unavailable-score.png`
              )
            });
            await page.setViewportSize({ width, height: 844 });
          }
        };
        assert.equal(await aheadSnoozed.locator('.rhythm-snooze-indicator').count(), 0);
        const collapsedMeta = aheadSnoozed.locator('.ahead-view__card-meta');
        assert.equal(await collapsedMeta.count(), 0);
        assert.equal(await aheadSnoozed.getByRole('button', { name: /Details for Bedtime Prayer/ }).count(), 0);
        await aheadCardScreenshot('collapsed');
        await capture(page, 'ahead-rhythm-collapsed', width, size, palette);
        await aheadDisclosure.click();
        assert.equal(await aheadDisclosure.getAttribute('aria-expanded'), 'true');
        assert.equal(await aheadSnoozed.locator('.ahead-view__card-meta').count(), 1);
        assert.match(
          (await aheadSnoozed.locator('.ahead-view__card-meta').innerText()).replace(/\s+/g, ' ').trim(),
          /Today · Anytime/
        );
        const historyButton = aheadSnoozed.getByRole('button', {
          name: /View scores and history for Bedtime Prayer.*Health unavailable/
        });
        assert.equal(await historyButton.count(), 1);
        await aheadCardScreenshot('expanded');
        const aheadStatus = aheadSnoozed.locator('.rhythm-snooze-indicator');
        await aheadStatus.getByText('Resumes Mon, Dec 14', { exact: true }).waitFor();
        assert.ok(await aheadStatus.getAttribute('aria-label'));
        const aheadLayout = await aheadSnoozed.evaluate(card => {
          const heading = card.querySelector<HTMLElement>('.rhythm-card__planning-details [role="heading"]')!;
          const text = document.createTreeWalker(heading, NodeFilter.SHOW_TEXT).nextNode() as Text | null;
          const firstWord = text?.textContent?.split(/\s+/)[0] ?? '';
          const range = document.createRange();
          if (text && firstWord) {
            range.setStart(text, 0);
            range.setEnd(text, firstWord.length);
          }
          const headingRect = heading.getBoundingClientRect();
          const statusRect = card.querySelector('.rhythm-snooze-indicator')!.getBoundingClientRect();
          const detailsHeaderRect = card.querySelector('.today-rhythm-details__header')!.getBoundingClientRect();
          const actionsRect = card.querySelector('.rhythm-card__planning-actions')!.getBoundingClientRect();
          const cardRect = card.getBoundingClientRect();
          return {
            headingWidth: headingRect.width,
            wordLines: range.getClientRects().length,
            statusTop: statusRect.top,
            detailsHeaderTop: detailsHeaderRect.top,
            detailsHeaderBottom: detailsHeaderRect.bottom,
            expandedTitleCopies: card.querySelectorAll('.today-rhythm-details__title-group h3').length,
            actionsRight: actionsRect.right,
            cardRight: cardRect.right,
            whiteSpace: getComputedStyle(heading).whiteSpace,
            wordBreak: getComputedStyle(heading).wordBreak
          };
        });
        assert.ok(aheadLayout.headingWidth >= 120, `Ahead title should have a full-width text area: ${JSON.stringify(aheadLayout)}`);
        assert.equal(aheadLayout.wordLines, 1, `Ahead titles must wrap at word boundaries: ${JSON.stringify(aheadLayout)}`);
        assert.equal(aheadLayout.expandedTitleCopies, 0, 'Expanded Ahead details must not repeat the title.');
        assert.ok(aheadLayout.statusTop >= aheadLayout.detailsHeaderTop - 1
          && aheadLayout.statusTop <= aheadLayout.detailsHeaderBottom,
        'Ahead Snooze status remains inside the shared details header.');
        assert.ok(aheadLayout.actionsRight <= aheadLayout.cardRight + 1, 'Ahead action controls stay inside the card.');
        assert.equal(aheadLayout.whiteSpace, 'normal');
        assert.equal(aheadLayout.wordBreak, 'normal');
        await capture(page, 'ahead-rhythm-expanded', width, size, palette);
        const planCard = page.locator('.ahead-view__planning-card--started')
          .filter({ hasText: 'Prepare for family visit' });
        if (!(await planCard.isVisible())) {
          const olderPlans = page.locator('.ahead-view__older-plans');
          await olderPlans.locator('summary').click();
        }
        await planCard.waitFor({ state: 'visible' });
        await capture(page, 'ahead-plan', width, size, palette);
        const aheadPriority = page.locator('.ahead-view .rhythm-card--prioritized')
          .filter({ hasText: 'Read' });
        await aheadPriority.waitFor({ state: 'visible' });
        assert.equal(await page.locator('.ahead-view .person-prayer-card').count(), 0,
          'Standalone Prayer requests are excluded from Ahead.');
        await capture(page, 'ahead-identity-comparison', width, size, palette);
        const completedPlanCard = page.locator('.ahead-view__planning-card--started')
          .filter({ hasText: 'Completed preparation step' });
        await completedPlanCard.waitFor({ state: 'visible' });
        await completedPlanCard.getByText('Preparation step complete', { exact: true }).waitFor();
        await capture(page, 'ahead-completed-step', width, size, palette);
        await completedPlanCard.getByRole('button', { name: 'Add next step', exact: true }).click();
        const nextStepDialog = page.getByRole('dialog', { name: 'Add next step' });
        await nextStepDialog.waitFor();
        const nextStepGeometry = await nextStepDialog.evaluate(element => {
          const rect = element.getBoundingClientRect();
          return {
            left: rect.left,
            right: rect.right,
            width: rect.width,
            scrollHeight: element.scrollHeight,
            clientHeight: element.clientHeight
          };
        });
        assert.ok(nextStepGeometry.left >= 0 && nextStepGeometry.right <= width,
          'Add next step dialog fits the viewport.');
        await nextStepDialog.getByLabel('First step').fill('Prepare the next part');
        await nextStepDialog.getByLabel('Work on this step').fill('2026-12-14');
        await nextStepDialog.getByRole('button', { name: 'Save plan', exact: true }).scrollIntoViewIfNeeded();
        await capture(page, 'add-next-step-dialog', width, size, palette);
        await nextStepDialog.getByRole('button', { name: 'Save plan', exact: true }).click();
        const updatedCompletedPlan = page.locator('.ahead-view__planning-card--started')
          .filter({ hasText: 'Prepare the next part' });
        await updatedCompletedPlan.waitFor({ state: 'visible' });
        assert.equal(await updatedCompletedPlan.getByText('Preparation step complete', { exact: true }).count(), 0);
        await updatedCompletedPlan.getByText('Dec 27, 2026', { exact: true }).waitFor();
        await updatedCompletedPlan.getByText(/Work on it .*Dec 14, 2026/).waitFor();
        await assertNoHorizontalOverflow(page, `${width}/${size}/${palette} Add next step`);
        await planCard.getByRole('button', { name: 'Edit plan', exact: true }).click();
        const planDialog = page.getByRole('dialog', { name: 'Edit plan' });
        await planDialog.waitFor();
        const periodTrigger = planDialog.getByRole('button', { name: /Start planning:/ });
        await periodTrigger.click();
        await planDialog.getByRole('radio', { name: '2 weeks before' }).waitFor();
        const dialogLayout = await planDialog.evaluate(element => {
          const rect = element.getBoundingClientRect();
          return {
            left: rect.left,
            right: rect.right,
            width: rect.width,
            scrollHeight: element.scrollHeight,
            clientHeight: element.clientHeight
          };
        });
        assert.ok(dialogLayout.left >= 0 && dialogLayout.right <= width, 'Planning dialog fits the viewport.');
        await planDialog.getByRole('radio', { name: '2 weeks before' }).scrollIntoViewIfNeeded();
        await planDialog.getByRole('button', { name: 'Save plan', exact: true }).scrollIntoViewIfNeeded();
        await capture(page, 'planning-period-selector', width, size, palette);
        await planDialog.getByRole('button', { name: 'Cancel', exact: true }).click();
        await assertNoHorizontalOverflow(page, `${width}/${size}/${palette} Ahead`);

        await page.getByRole('navigation', { name: 'Tools and navigation' })
          .getByRole('button', { name: 'Today', exact: true }).click();
        const planningSpark = page.locator('.person-spark-card--planning')
          .filter({ hasText: 'Prepare for family visit' });
        await planningSpark.waitFor({ state: 'visible' });
        const now = page.getByRole('button', { name: 'Now', exact: true });
        await now.click();
        assert.equal(await now.getAttribute('aria-pressed'), 'true');
        const planningMenuTrigger = planningSpark.getByRole('button', {
          name: 'Planning step actions for Prepare for family visit'
        });
        await planningMenuTrigger.click();
        const planningMenu = page.getByRole('menu', {
          name: 'Planning step actions for Prepare for family visit'
        });
        await planningMenu.waitFor({ state: 'visible' });
        await planningMenu.getByRole('menuitem', { name: 'View plan', exact: true }).waitFor();
        await planningMenu.getByRole('menuitem', { name: 'Do later', exact: true }).waitFor();
        await planningMenu.getByRole('menuitem', { name: 'Delete step', exact: true }).waitFor();
        if (width === 375 && size === 'medium' && palette === 'soft') {
          await planningSpark.screenshot({
            path: path.join(screenshotDirectory, 'today-planning-spark-compact.png')
          });
          await page.screenshot({
            path: path.join(screenshotDirectory, 'today-planning-spark-menu.png')
          });
        }
        await page.keyboard.press('Escape');
        assert.equal(await planningMenuTrigger.getAttribute('aria-expanded'), 'false');
        assert.equal(await planningMenuTrigger.evaluate(element => element === document.activeElement),
          true, 'Closing the planning Spark menu restores focus to its trigger.');
        await planningMenuTrigger.click();
        await page.getByRole('menuitem', { name: 'Do later', exact: true }).click();
        const rescheduleDialog = page.getByRole('dialog', { name: 'Edit Spark' });
        await rescheduleDialog.waitFor();
        assert.equal(
          await rescheduleDialog.getByLabel('Title', { exact: true }).inputValue(),
          'Prepare for family visit',
          'Rescheduling a planning Spark preserves its title.'
        );
        await rescheduleDialog.locator('input[type="date"][aria-label="Due date"]').waitFor();
        await rescheduleDialog.getByRole('button', { name: 'Save changes', exact: true }).scrollIntoViewIfNeeded();
        await capture(page, 'today-spark-reschedule', width, size, palette);
        await assertNoHorizontalOverflow(page, `${width}/${size}/${palette} Spark reschedule`);
        await rescheduleDialog.getByRole('button', { name: 'Cancel', exact: true }).click();

        await page.getByRole('navigation', { name: 'Tools and navigation' })
          .getByRole('button', { name: 'People', exact: true }).click();
        await page.getByRole('button', { name: 'Open profile for Leah Example' }).click();
        await page.getByRole('heading', { name: 'Leah Example' }).waitFor();
        await page.locator('.person-profile-page').waitFor();
        const personNameLayout = await page.locator('.person-profile__identity .people-card__name').evaluate(element => {
          const range = document.createRange();
          range.selectNodeContents(element);
          const style = getComputedStyle(element);
          return {
            lines: range.getClientRects().length,
            overflowWrap: style.overflowWrap,
            wordBreak: style.wordBreak
          };
        });
        assert.ok(personNameLayout.lines <= 2, `Person names must wrap at word boundaries: ${JSON.stringify(personNameLayout)}`);
        assert.equal(personNameLayout.overflowWrap, 'normal');
        assert.equal(personNameLayout.wordBreak, 'normal');
        const personSnoozedCard = page.locator(
          '.person-profile-page .today-rhythm-details-dialog--snoozed'
        ).first();
        const personSnoozeColors = await personSnoozedCard.evaluate(element => ({
          background: getComputedStyle(element).backgroundColor,
          border: getComputedStyle(element).borderTopColor
        }));
        assert.deepEqual(personSnoozeColors, {
          background: 'rgb(238, 240, 248)',
          border: 'rgb(69, 72, 120)'
        });
        await assertNoHorizontalOverflow(page, `${width}/${size}/${palette} Person`);
        await capture(page, 'person', width, size, palette);

        const reducedMotion = await page.evaluate(() =>
          matchMedia('(prefers-reduced-motion: reduce)').matches
        );
        assert.equal(reducedMotion, true);
        const metrics = await page.evaluate(() => ({
          viewport: innerWidth,
          scrollWidth: document.documentElement.scrollWidth,
          textSize: document.querySelector('.app-head-settings-trigger')?.getAttribute('data-text-size'),
          scorePalette: document.documentElement.dataset.scorePalette
        }));
        assert.deepEqual(metrics, {
          viewport: width,
          scrollWidth: width,
          textSize: size,
          scorePalette: palette
        });
        manifest.push({
          width,
          size,
          palette,
          checkedViews: [
            'Today collapsed/expanded',
            'Focus',
            'Ahead',
            'planning editor',
            'completed step/Add next step',
            'Today Spark/reschedule',
            'Person'
          ]
        });
        await context.close();
      }
    }
  }
  await writeFile(path.join(screenshotDirectory, 'manifest.json'), JSON.stringify(manifest, null, 2));
  console.log(`PASS: ${widths.length * sizes.length * palettes.length} responsive combinations across Snooze, planning, and shared views; screenshots: ${screenshotDirectory}`);
} finally {
  await browser.close();
  server.kill();
}
