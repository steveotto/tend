import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launchTestBrowser } from './browser-runtime.ts';

const previewDirectory = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const vitePath = path.resolve(previewDirectory, 'node_modules/vite/bin/vite.js');
const screenshotDirectory = path.resolve(process.env.TEND_PRIORITY_SCREENSHOTS ?? '/tmp/tend-priority-border-screenshots');
const viewport = { width: 375, height: 812 };
const priorityBorder = 'rgb(138, 106, 36)';

async function availablePort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Could not reserve a priority review port.');
  await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  return address.port;
}

async function waitForServer(url: string, process: ReturnType<typeof spawn>): Promise<void> {
  for (let attempt = 0; attempt < 50; attempt += 1) {
    if (process.exitCode !== null) throw new Error(`Vite exited before serving the priority fixture (${process.exitCode}).`);
    try {
      const response = await fetch(url);
      if (response.ok) return;
    } catch {
      await new Promise(resolve => setTimeout(resolve, 100));
    }
  }
  throw new Error('Vite did not start the priority review fixture in time.');
}

await mkdir(screenshotDirectory, { recursive: true });
const port = await availablePort();
const baseUrl = `http://127.0.0.1:${port}`;
const server = spawn(process.execPath, [vitePath, '--host', '127.0.0.1', '--port', String(port), '--strictPort'], {
  cwd: previewDirectory,
  stdio: 'ignore'
});
const browser = await launchTestBrowser();
const page = await browser.newPage({ viewport });

try {
  await waitForServer(`${baseUrl}/tests/today-now-full-day-review.html`, server);
  for (const size of ['small', 'medium', 'large'] as const) {
    for (const palette of ['soft', 'bright'] as const) {
      const prefix = `${palette}-${size}`;
      await page.goto(`${baseUrl}/tests/today-now-full-day-review.html?size=${size}&palette=${palette}&state=priority`);
      await page.getByRole('heading', { name: 'Date Night' }).waitFor();

      const featured = page.locator('.home-today-plan__featured');
      assert.ok((await featured.getAttribute('class'))?.includes('rhythm-card--prioritized'),
        `${prefix}: featured priority belongs to the outer card`);
      assert.equal(await featured.evaluate(element => getComputedStyle(element).borderTopColor), priorityBorder,
        `${prefix}: featured card uses the shared priority border`);
      const featuredDetails = featured.locator('.today-rhythm-details-dialog--inline');
      assert.equal(await featuredDetails.evaluate(element => getComputedStyle(element).borderTopWidth), '0px',
        `${prefix}: featured content has no inner priority border`);
      assert.equal(await featuredDetails.evaluate(element => getComputedStyle(element).outlineStyle), 'none',
        `${prefix}: featured content has no inner priority outline`);
      await page.screenshot({ path: path.join(screenshotDirectory, `${prefix}-now.png`), fullPage: true });

      await page.getByRole('button', { name: 'Full day', exact: true }).click();
      const row = page.locator('.home-today-plan__row').filter({ hasText: 'Bible Reading' });
      const item = page.locator('[data-tended-rhythm-item="review-afternoon"]');
      assert.ok((await item.getAttribute('class'))?.includes('rhythm-card--prioritized'),
        `${prefix}: collapsed schedule priority belongs to the outer row`);
      assert.equal(await item.evaluate(element => getComputedStyle(element).borderTopColor), priorityBorder);
      const regularItem = page.locator('[data-tended-rhythm-item="review-evening"]');
      assert.equal((await regularItem.getAttribute('class'))?.includes('rhythm-card--prioritized'), false,
        `${prefix}: non-prioritized schedule rows retain their normal border`);
      await page.screenshot({ path: path.join(screenshotDirectory, `${prefix}-collapsed.png`), fullPage: true });

      await page.keyboard.press('Tab');
      await row.focus();
      const focus = await row.evaluate(element => ({
        visible: element.matches(':focus-visible'),
        outlineStyle: getComputedStyle(element).outlineStyle,
        outlineWidth: getComputedStyle(element).outlineWidth
      }));
      assert.equal(focus.visible, true, `${prefix}: keyboard focus remains visible independently of priority`);
      assert.equal(focus.outlineStyle, 'solid');
      assert.equal(focus.outlineWidth, '2px');
      await row.press('Enter');
      const expanded = item.locator('.home-today-plan__expanded');
      await expanded.waitFor();
      const inlineDetails = item.locator('.today-rhythm-details-dialog--inline');
      assert.equal(await inlineDetails.evaluate(element => getComputedStyle(element).borderTopWidth), '0px',
        `${prefix}: expanded content does not add an inner border`);
      assert.equal(await item.evaluate(element => getComputedStyle(element).borderTopColor), priorityBorder,
        `${prefix}: expanded row keeps the shared outer priority border`);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
      assert.equal(overflow, false, `${prefix}: compact phone layout has no horizontal clipping`);
      await page.screenshot({ path: path.join(screenshotDirectory, `${prefix}-expanded.png`), fullPage: true });

      await page.getByRole('button', { name: 'Toggle Bible Reading priority' }).click();
      assert.equal((await item.getAttribute('class'))?.includes('rhythm-card--prioritized'), false,
        `${prefix}: turning priority off removes the outer border`);
      await page.getByRole('button', { name: 'Toggle Bible Reading priority' }).click();
      assert.ok((await item.getAttribute('class'))?.includes('rhythm-card--prioritized'),
        `${prefix}: turning priority on restores the outer border`);

      await item.locator('.today-rhythm-details__actions--inline .rhythm-card__tend').click();
      const completedRow = item.locator('[data-tended-rhythm-done-button="review-afternoon"]');
      await completedRow.waitFor();
      assert.ok((await item.getAttribute('class'))?.includes('rhythm-card--prioritized'),
        `${prefix}: completion preserves the outer priority border`);
      assert.equal(await item.evaluate(element => getComputedStyle(element).borderTopColor), priorityBorder);
      assert.equal(await completedRow.evaluate(element => getComputedStyle(element).backgroundColor), 'rgb(226, 239, 230)',
        `${prefix}: completion preserves the green fill`);
      await page.screenshot({ path: path.join(screenshotDirectory, `${prefix}-completed.png`), fullPage: true });

      await completedRow.click();
      await item.getByRole('button', { name: /Undo/ }).click();
      assert.ok((await item.getAttribute('class'))?.includes('rhythm-card--prioritized'),
        `${prefix}: undo preserves the outer priority border`);
      assert.equal(await item.evaluate(element => getComputedStyle(element).borderTopColor), priorityBorder);
    }
  }
  console.log(`Priority border browser checks passed for all text sizes and Soft/Bright palettes. Screenshots: ${screenshotDirectory}`);
} finally {
  await browser.close();
  server.kill('SIGTERM');
  await new Promise<void>(resolve => {
    if (server.exitCode !== null) resolve();
    else server.once('exit', () => resolve());
  });
}
