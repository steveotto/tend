import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdir, readFile } from 'node:fs/promises';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { launchTestBrowser } from './browser-runtime.ts';

const previewDirectory = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outputDirectory = path.resolve(process.env.TEND_CALENDAR_SCREENSHOTS ?? '/tmp/tend-calendar-error-review');
const socket = net.createServer();
await new Promise<void>(resolve => socket.listen(0, '127.0.0.1', resolve));
const address = socket.address();
if (!address || typeof address === 'string') throw new Error('No local preview port available.');
const port = address.port;
await new Promise<void>(resolve => socket.close(() => resolve()));

const server = spawn(process.execPath, [
  'node_modules/vite/bin/vite.js',
  '--host',
  '127.0.0.1',
  '--port',
  String(port),
  '--strictPort'
], { cwd: previewDirectory, stdio: 'pipe' });
const baseUrl = `http://127.0.0.1:${port}`;
const browser = await launchTestBrowser();
const viewport = { width: 320, height: 760 };
const sizes = ['small', 'medium', 'large'] as const;

try {
  let ready = false;
  for (let attempt = 0; attempt < 80; attempt++) {
    try {
      ready = (await fetch(baseUrl)).ok;
      if (ready) break;
    } catch {}
    await delay(250);
  }
  if (!ready) throw new Error('Local Vite review server did not start.');
  await mkdir(outputDirectory, { recursive: true });

  for (const size of sizes) {
    for (const diagnostics of ['long', 'missing'] as const) {
      const context = await browser.newContext({ viewport, deviceScaleFactor: 1 });
      const page = await context.newPage();
      await page.route('**/*', route =>
        new URL(route.request().url()).origin === baseUrl ? route.continue() : route.abort()
      );
      await page.goto(`${baseUrl}/tests/calendar-error-review.html?size=${size}&diagnostics=${diagnostics}`);
      const card = page.getByRole('status').filter({ hasText: 'Calendar events could not be loaded.' });
      await card.waitFor();
      assert.equal(await card.getByText('Calendar events could not be loaded.').count(), 1);
      assert.equal(await card.getByRole('button', { name: 'Retry' }).count(), 1);
      assert.equal(await page.getByText('No upcoming occasions or calendar events in this range.').count(), 0);
      assert.equal(await card.getByText(/The Calendar reader|Code:|HTTP|Ray ID|Request ID/).count(), 0,
        `${size}/${diagnostics} card contains no technical explanation or diagnostics`);
      assert.equal(await page.getByText('Do not expose fixture response details.').count(), 0);
      assert.equal(await page.getByText('Synthetic review source').count(), 0);
      assert.equal(await page.getByText(/private-path/).count(), 0);
      await page.screenshot({ path: path.join(outputDirectory, `card-${diagnostics}-${size}.png`) });

      const infoButton = page.getByRole('button', { name: 'Calendar error details' });
      await infoButton.focus();
      await page.keyboard.press('Enter');
      const dialog = page.getByRole('dialog', { name: 'Calendar error details' });
      await dialog.waitFor();
      assert.equal(await dialog.getByText('The Calendar service returned a temporary server error.').count(), diagnostics === 'long' ? 1 : 0);
      assert.equal(await dialog.getByText('reader-http-failed').count(), diagnostics === 'long' ? 2 : 0);
      assert.equal(await dialog.getByText('HTTP status', { exact: true }).count(), diagnostics === 'long' ? 1 : 0);
      assert.equal(await dialog.getByText('Calendar server HTTP status', { exact: true }).count(), diagnostics === 'long' ? 1 : 0);
      assert.equal(await dialog.getByText('0123456789abcdef-SJC').count(), diagnostics === 'long' ? 1 : 0);
      if (diagnostics === 'long') {
        const statusValues = await dialog.locator('dd').allTextContents();
        assert.ok(statusValues.includes('502'));
        assert.ok(statusValues.includes('503'));
      }
      const requestId = await dialog.getByText(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i).textContent();
      assert.match(requestId ?? '', /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i);
      const modalMetrics = await dialog.evaluate(element => {
        const bounds = element.getBoundingClientRect();
        const body = element.querySelector<HTMLElement>('.calendar-error-details')!;
        const close = element.querySelector<HTMLElement>('.money-goal-dialog__close')!;
        return {
          width: bounds.width,
          scrollWidth: element.scrollWidth,
          bodyScrollWidth: body.scrollWidth,
          bodyClientWidth: body.clientWidth,
          closeVisible: close.getBoundingClientRect().width > 0,
          overflowValues: [...body.querySelectorAll<HTMLElement>('dd')].map(value =>
            value.scrollWidth <= value.clientWidth + 1
          )
        };
      });
      assert.ok(modalMetrics.width <= viewport.width + 1);
      assert.ok(modalMetrics.scrollWidth <= viewport.width + 1);
      assert.ok(modalMetrics.bodyScrollWidth <= modalMetrics.bodyClientWidth + 1,
        `${size}/${diagnostics} long IDs wrap instead of overflowing`);
      assert.ok(modalMetrics.closeVisible);
      assert.ok(modalMetrics.overflowValues.every(Boolean));
      await page.screenshot({ path: path.join(outputDirectory, `details-${diagnostics}-${size}.png`) });
      if (diagnostics === 'long') {
        await dialog.getByRole('button', { name: 'Export calendar diagnostics' }).scrollIntoViewIfNeeded();
        await page.screenshot({ path: path.join(outputDirectory, `details-actions-${size}.png`) });
      }

      const [download] = await Promise.all([
        page.waitForEvent('download'),
        dialog.getByRole('button', { name: 'Export calendar diagnostics' }).click()
      ]);
      assert.equal(download.suggestedFilename(), 'tend-calendar-diagnostics.txt');
      const exportPath = await download.path();
      assert.ok(exportPath, 'export download has a local file');
      const exported = await readFile(exportPath, 'utf8');
      assert.match(exported, /Tend Calendar diagnostics/);
      assert.match(exported, /request_started/);
      assert.doesNotMatch(exported, /SECRET_CALENDAR_TITLE|SECRET_QUERY_123|private-path/);
      assert.doesNotMatch(exported, /Do not expose fixture response details/);

      await dialog.getByRole('button', { name: 'Clear diagnostics' }).click();
      await dialog.getByRole('status').filter({ hasText: 'Calendar diagnostics cleared.' }).waitFor();
      assert.equal(await dialog.getByText('No diagnostic events recorded.').count(), 1);

      const closeButton = dialog.getByRole('button', { name: 'Close Calendar error details' });
      await closeButton.focus();
      await page.keyboard.press('Tab');
      assert.ok(await dialog.evaluate(element => element.contains(document.activeElement)),
        `${size}/${diagnostics} keyboard focus stays in the modal`);
      await page.keyboard.press('Escape');
      await dialog.waitFor({ state: 'detached' });
      await page.waitForFunction(() => document.activeElement?.getAttribute('aria-label') === 'Calendar error details');
      const attemptsBeforeManualRetry = diagnostics === 'missing' ? '2' : '1';
      assert.equal(await page.locator('[data-fetch-attempts]').innerText(), attemptsBeforeManualRetry);
      await page.getByRole('button', { name: 'Retry' }).click();
      await page.waitForFunction(
        () => document.querySelector('.calendar-agenda-content')?.getAttribute('aria-busy') === 'true'
      );
      const attemptsAfterManualRetry = diagnostics === 'missing' ? '4' : '2';
      await page.waitForFunction(expected => document.querySelector('[data-fetch-attempts]')?.textContent === expected,
        attemptsAfterManualRetry);
      await page.waitForFunction(
        () => document.querySelector('.calendar-agenda-content')?.getAttribute('aria-busy') === 'false'
      );
      await card.waitFor();
      await card.getByRole('button', { name: 'Retry' }).waitFor();
      assert.equal(await page.getByText('No upcoming occasions or calendar events in this range.').count(), 0);
      assert.equal(await card.getByRole('button', { name: 'Retry' }).count(), 1);
      await infoButton.click();
      const reopenedDialog = page.getByRole('dialog', { name: 'Calendar error details' });
      await reopenedDialog.getByRole('button', {
        name: 'Close Calendar error details'
      }).click();
      await page.waitForFunction(() => document.activeElement?.getAttribute('aria-label') === 'Calendar error details');
      assert.equal(await reopenedDialog.count(), 0, 'closed dialog controls are removed');
      await context.close();
    }
  }
  console.log(JSON.stringify({ viewport, screenshots: outputDirectory, sizes, diagnostics: ['long', 'missing'] }, null, 2));
} finally {
  await browser.close();
  server.kill('SIGTERM');
}
