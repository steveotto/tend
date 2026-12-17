import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launchTestBrowser } from './browser-runtime.ts';

const previewDirectory = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const vitePath = path.resolve(previewDirectory, 'node_modules/vite/bin/vite.js');
const screenshotDirectory = path.resolve(
  process.env.TEND_AHEAD_SCREENSHOTS ?? '/tmp/tend-ahead-combined-list'
);
const widths = [320, 375, 390, 430] as const;
const sizes = ['small', 'medium', 'large'] as const;
const palettes = ['soft', 'bright', 'bright-white'] as const;
const snoozeIndigo = 'rgb(78, 78, 142)';
const snoozeIndigoRing = 'rgb(179, 179, 220)';
const priorityGold = 'rgb(220, 201, 143)';

async function availablePort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Could not reserve a combined Ahead preview port.');
  await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  return address.port;
}

async function waitForServer(url: string, process: ReturnType<typeof spawn>): Promise<void> {
  for (let attempt = 0; attempt < 50; attempt += 1) {
    if (process.exitCode !== null) throw new Error(`Vite exited before serving the Ahead fixture (${process.exitCode}).`);
    try {
      const response = await fetch(url);
      if (response.ok) return;
    } catch {
      await new Promise(resolve => setTimeout(resolve, 100));
    }
  }
  throw new Error('Vite did not start the combined Ahead fixture in time.');
}

function contrastRatio(foreground: string, background: string): number {
  const channel = (value: number) => {
    const linear = value / 255;
    return linear <= 0.04045 ? linear / 12.92 : ((linear + 0.055) / 1.055) ** 2.4;
  };
  const luminance = (color: string) => {
    const values = color.match(/\d+/g)?.map(Number);
    assert.ok(values && values.length >= 3, `Expected RGB color, got ${color}`);
    return 0.2126 * channel(values[0]!) + 0.7152 * channel(values[1]!) + 0.0722 * channel(values[2]!);
  };
  const first = luminance(foreground);
  const second = luminance(background);
  return (Math.max(first, second) + 0.05) / (Math.min(first, second) + 0.05);
}

await mkdir(screenshotDirectory, { recursive: true });
const port = await availablePort();
const baseUrl = `http://127.0.0.1:${port}`;
const server = spawn(process.execPath, [vitePath, '--host', '127.0.0.1', '--port', String(port), '--strictPort'], {
  cwd: previewDirectory,
  stdio: 'ignore'
});
const browser = await launchTestBrowser();
const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
page.setDefaultTimeout(8_000);

try {
  await waitForServer(`${baseUrl}/tests/ahead-combined-list.html`, server);
  for (const width of widths) {
    for (const size of sizes) {
      for (const palette of palettes) {
        await page.setViewportSize({ width, height: 844 });
        await page.goto(`${baseUrl}/tests/ahead-combined-list.html?size=${size}&palette=${palette}`);
        await page.getByRole('heading', { name: 'Make room for what matters.' }).waitFor();
        const prefix = `${width}-${size}-${palette}`;
        assert.equal(await page.evaluate(() =>
          document.documentElement.scrollWidth > document.documentElement.clientWidth
        ), false, `${prefix}: combined list does not overflow horizontally`);
        assert.ok(await page.getByRole('heading', { name: /This week/ }).count() === 1,
          `${prefix}: This week is a single section`);
        assert.ok(await page.getByRole('heading', { name: /Coming up/ }).count() === 1,
          `${prefix}: Coming up is a single section`);
        assert.equal(await page.getByRole('heading', { name: 'Date Night', exact: true }).count(), 1,
          `${prefix}: the prioritized Rhythm is not duplicated`);

        const priorityCard = page.locator('.rhythm-card--planning').filter({ hasText: 'Date Night' });
        const priorityDisclosure = priorityCard.getByRole('button', { name: 'Expand Date Night' });
        assert.equal(await priorityDisclosure.getAttribute('aria-expanded'), 'false',
          `${prefix}: Ahead Rhythm cards start collapsed`);
        assert.equal(await priorityCard.locator('.rhythm-card__planning-actions').count(), 1,
          `${prefix}: the action footer is rendered once while collapsed`);
        assert.equal(await priorityCard.getByRole('button', { name: 'Do it' }).count(), 0,
          `${prefix}: future Rhythm cards do not expose Today completion actions`);
        assert.equal(await priorityCard.getByRole('button', {
          name: 'Turn off Priority for Date Night'
        }).count(), 1, `${prefix}: Priority control is present`);
        assert.equal(await priorityCard.getByRole('button', {
          name: 'Snooze Date Night'
        }).count(), 1, `${prefix}: Snooze control is present`);
        assert.equal(await priorityCard.getByRole('button', {
          name: 'Plan Date Night'
        }).count(), 1, `${prefix}: Plan control is present`);
        const calendarCard = page.locator('.ahead-view .calendar-event')
          .filter({ hasText: 'Lexus Oil Change' });
        assert.equal(await calendarCard.count(), 1, `${prefix}: calendar events use the shared event row`);
        const calendarToggle = calendarCard.getByRole('button', {
          name: /Lexus Oil Change, Thu, Dec 17 · 5:00 PM–6:00 PM/
        });
        assert.equal(await calendarToggle.count(), 1,
          `${prefix}: calendar event retains its accessible local date and time`);
        await calendarToggle.click();
        assert.match(await calendarCard.innerText(), /Thu, Dec 17 · 5:00 PM–6:00 PM/,
          `${prefix}: expanded calendar event keeps its local date and time`);
        await calendarToggle.click();
        assert.equal(await calendarCard.getByRole('button', { name: 'Plan Lexus Oil Change' }).count(), 1,
          `${prefix}: calendar Plan action remains compact and available`);
        const actionLayout = await priorityCard.evaluate(card => {
          const title = card.querySelector<HTMLElement>('.rhythm-card__planning-details')!;
          const actions = card.querySelector<HTMLElement>('.rhythm-card__planning-actions')!;
          const rect = card.getBoundingClientRect();
          const titleRect = title.getBoundingClientRect();
          const actionRect = actions.getBoundingClientRect();
          const cardStyle = getComputedStyle(card);
          const textScale = Number.parseFloat(cardStyle.getPropertyValue('--app-text-scale')) || 1;
          const cardContentWidth = rect.width
            - Number.parseFloat(cardStyle.paddingLeft)
            - Number.parseFloat(cardStyle.paddingRight);
          return {
            titleWidth: titleRect.width,
            cardContentWidth,
            titleWhiteSpace: getComputedStyle(title.querySelector<HTMLElement>('[role="heading"]')!).whiteSpace,
            titleTextOverflow: getComputedStyle(title.querySelector<HTMLElement>('[role="heading"]')!).textOverflow,
            actionPaddingTop: Number.parseFloat(getComputedStyle(actions).paddingTop),
            actionBottomGap: rect.bottom - actionRect.bottom,
            textScale,
            actionsBottom: actionRect.bottom,
            cardBottom: rect.bottom,
            actionButtons: [...actions.querySelectorAll<HTMLButtonElement>('button')].map(button => ({
              height: button.getBoundingClientRect().height,
              right: button.getBoundingClientRect().right
            }))
          };
        });
        assert.equal(actionLayout.titleWhiteSpace, 'nowrap', `${prefix}: collapsed Rhythm title stays on one line`);
        assert.equal(actionLayout.titleTextOverflow, 'ellipsis', `${prefix}: long collapsed titles use an ellipsis`);
        assert.ok(actionLayout.titleWidth >= actionLayout.cardContentWidth * 0.7,
          `${prefix}: title receives a full-width text area (${JSON.stringify(actionLayout)})`);
        assert.ok(actionLayout.actionsBottom <= actionLayout.cardBottom + 1,
          `${prefix}: action row remains inside the card`);
        assert.ok(Math.abs(actionLayout.actionPaddingTop - 9 * actionLayout.textScale) <= 1,
          `${prefix}: action footer keeps scalable top padding`);
        assert.ok(actionLayout.actionBottomGap <= 12 * actionLayout.textScale + 1,
          `${prefix}: action footer stays within its card padding`);
        assert.ok(actionLayout.actionButtons.every(button =>
          button.height >= 44 && button.right <= width + 1
        ), `${prefix}: actions remain contained and meet touch-target size`);
        await priorityCard.locator('.rhythm-card__planning-details').click();
        const priorityColors = await priorityCard.evaluate(card => {
          const status = card.querySelector<HTMLElement>('.ahead-view__priority-status')!;
          const action = card.querySelector<HTMLElement>(
            '.rhythm-status-actions__button--priority.is-active'
          )!;
          return {
            border: getComputedStyle(card).borderTopColor,
            text: getComputedStyle(status).color,
            actionBackground: getComputedStyle(action).backgroundColor,
            surface: getComputedStyle(card).backgroundColor
          };
        });
        assert.equal(priorityColors.border, priorityGold, `${prefix}: Priority remains gold`);
        assert.equal(priorityColors.actionBackground, 'rgba(0, 0, 0, 0)',
          `${prefix}: active Priority remains a transparent pill`);
        assert.ok(contrastRatio(priorityColors.text, priorityColors.surface) >= 4.5,
          `${prefix}: Priority status text meets WCAG AA contrast`);
        await priorityCard.locator('.rhythm-card__planning-details').click();

        const snoozedCard = page.locator('.rhythm-card--planning.rhythm-card--snoozed')
          .filter({ hasText: 'Bedtime Prayer + Chat' });
        await snoozedCard.locator('.rhythm-card__planning-details').click();
        if (width === 390 && size === 'medium' && palette === 'soft') {
          await page.mouse.move(0, 0);
          await snoozedCard.screenshot({
            path: path.join(screenshotDirectory, 'ahead-snoozed-expanded.png')
          });
        }
        const snoozeColors = await snoozedCard.evaluate(card => {
          const status = card.querySelector<HTMLElement>('.rhythm-snooze-indicator')!;
          const action = card.querySelector<HTMLElement>(
            '.rhythm-status-actions__button--snooze.is-active'
          )!;
          return {
            surface: getComputedStyle(card).backgroundColor,
            border: getComputedStyle(card).borderTopColor,
            statusColor: getComputedStyle(status).color,
            actionBackground: getComputedStyle(action).backgroundColor,
            divider: getComputedStyle(card.closest('.ahead-view')!)
              .getPropertyValue('--ahead-indigo-ring').trim()
          };
        });
        assert.match(snoozeColors.surface, /^color\(srgb /, `${prefix}: Snooze uses a mixed neutral-indigo surface`);
        assert.equal(snoozeColors.border, snoozeIndigoRing, `${prefix}: Snooze uses its indigo ring`);
        assert.equal(snoozeColors.statusColor, snoozeIndigo, `${prefix}: Snooze status uses its indigo accent`);
        assert.equal(snoozeColors.actionBackground, 'rgba(0, 0, 0, 0)',
          `${prefix}: active Snooze remains a transparent pill`);
        assert.equal(snoozeColors.divider, '#b3b3dc', `${prefix}: Snooze divider token is preserved`);
        assert.ok(contrastRatio(snoozeColors.statusColor, snoozeColors.surface) >= 4.5,
          `${prefix}: Snooze status text meets WCAG AA contrast`);
        await snoozedCard.locator('.rhythm-card__planning-details').click();

        assert.equal(await page.locator('.ahead-view .person-prayer-card').count(), 0,
          `${prefix}: standalone Prayer requests are not rendered in Ahead`);
        assert.equal(await snoozedCard.getByRole('heading', {
          name: 'Bedtime Prayer + Chat'
        }).count(), 1, `${prefix}: Prayer-related Rhythms retain their Rhythm presentation`);

        if (width === 390 && size === 'medium' && palette === 'soft') {
          await page.mouse.move(0, 0);
          await page.screenshot({
            path: path.join(screenshotDirectory, 'combined-list.png'),
            fullPage: true
          });
          await priorityCard.screenshot({
            path: path.join(screenshotDirectory, 'ahead-rhythm-collapsed.png')
          });
          await calendarCard.screenshot({
            path: path.join(screenshotDirectory, 'ahead-calendar-event.png')
          });
          await priorityDisclosure.click();
          assert.equal(await priorityCard.getByRole('button', { name: 'Collapse Date Night' })
            .getAttribute('aria-expanded'), 'true');
          assert.equal(await priorityCard.locator('.rhythm-card__planning-actions').count(), 1,
            'The action footer remains singular when expanded.');
          assert.equal(await priorityCard.getByRole('button', { name: 'Plan Date Night' }).count(), 1);
          await page.mouse.move(0, 0);
          await priorityCard.screenshot({
            path: path.join(screenshotDirectory, 'ahead-rhythm-expanded.png')
          });
          const plannedNudgeCard = page.locator('.rhythm-card--planning')
            .filter({ hasText: 'Hannah Special Outing' });
          await plannedNudgeCard.getByRole('button', { name: 'Expand Hannah Special Outing' }).click();
          await plannedNudgeCard.locator('.ahead-view__tend-nudge[data-state="planned"]').waitFor();
          await page.mouse.move(0, 0);
          await plannedNudgeCard.screenshot({
            path: path.join(screenshotDirectory, 'tend-nudge-planned.png'),
          });
          await plannedNudgeCard.getByRole('button', { name: 'Collapse Hannah Special Outing' }).click();
          const completedNudgeCard = page.locator('.rhythm-card--planning')
            .filter({ hasText: 'Take a quiet walk after dinner' });
          await completedNudgeCard.getByRole('button', {
            name: 'Expand Take a quiet walk after dinner'
          }).click();
          await completedNudgeCard.locator('.ahead-view__tend-nudge[data-state="done"]').waitFor();
          await page.mouse.move(0, 0);
          await completedNudgeCard.screenshot({
            path: path.join(screenshotDirectory, 'tend-nudge-done.png'),
          });
          await completedNudgeCard.getByRole('button', {
            name: 'Collapse Take a quiet walk after dinner'
          }).click();
          await priorityCard.getByRole('button', { name: 'Collapse Date Night' }).click();
          const dateCard = page.locator('.rhythm-card--planning')
            .filter({ hasText: 'Bible Reading' });
          await dateCard.getByRole('button', { name: 'Expand Bible Reading' }).click();
          await dateCard.locator('.ahead-view__date-disclosure').click();
          await page.screenshot({
            path: path.join(screenshotDirectory, 'expanded-dates.png'),
            fullPage: true
          });
          const repeatedCard = page.locator('.rhythm-card--planning')
            .filter({ hasText: 'Bible Reading' });
          await repeatedCard.getByRole('button', { name: 'Plan Bible Reading' }).click();
          const dateChoice = page.getByRole('dialog', { name: 'Bible Reading' });
          await page.waitForFunction(() => {
            const dialog = document.querySelector<HTMLElement>('.planning-plan-dialog--ahead');
            if (!dialog) return false;
            const rect = dialog.getBoundingClientRect();
            return Math.abs(rect.bottom - window.innerHeight) <= 1;
          });
          const sheetGeometry = await dateChoice.evaluate(dialog => {
            const rect = dialog.getBoundingClientRect();
            return {
              bottom: rect.bottom,
              height: rect.height,
              viewportHeight: window.innerHeight
            };
          });
          assert.ok(Math.abs(sheetGeometry.bottom - sheetGeometry.viewportHeight) <= 1,
            'The planning sheet aligns with the mobile viewport bottom.');
          assert.ok(Math.abs(sheetGeometry.height - sheetGeometry.viewportHeight) <= 1,
            'The planning sheet uses the full mobile viewport.');
          await page.screenshot({
            path: path.join(screenshotDirectory, 'occurrence-picker.png'),
          });
          await dateChoice.getByRole('button', { name: 'Cancel' }).click();
          await page.locator('.rhythm-card--planning')
            .filter({ hasText: 'Date Night' })
            .getByRole('button', { name: 'Snooze Date Night' })
            .click();
          await page.locator('.rhythm-period-popover').waitFor();
          await page.screenshot({
            path: path.join(screenshotDirectory, 'snooze-period-picker.png'),
            fullPage: true
          });
          await page.keyboard.press('Escape');
          await page.locator('.rhythm-card--planning')
            .filter({ hasText: 'Hannah Special Outing' })
            .getByRole('button', { name: 'Edit plan for Hannah Special Outing' })
            .click();
            await page.getByRole('dialog').waitFor();
            await page.waitForFunction(() => {
              const dialog = document.querySelector<HTMLElement>('.planning-plan-dialog--ahead');
              if (!dialog) return false;
              const rect = dialog.getBoundingClientRect();
              return Math.abs(rect.bottom - window.innerHeight) <= 1;
            });
            await page.mouse.move(0, 0);
          await page.screenshot({
            path: path.join(screenshotDirectory, 'planning-flow.png'),
          });
        }
        if (width === 320 && size === 'large' && palette === 'bright-white') {
          await page.screenshot({
            path: path.join(screenshotDirectory, 'compact-large-bright-white.png'),
            fullPage: true
          });
        }
      }
    }
  }
  console.log(`Combined Ahead browser checks passed for all 36 viewport, text-size, and palette combinations. Screenshots: ${screenshotDirectory}`);
} finally {
  await browser.close();
  server.kill('SIGTERM');
  await new Promise<void>(resolve => {
    if (server.exitCode !== null) resolve();
    else server.once('exit', () => resolve());
  });
}
