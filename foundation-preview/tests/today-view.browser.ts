import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launchTestBrowser } from './browser-runtime.ts';

const previewDirectory = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const vitePath = path.resolve(previewDirectory, 'node_modules/vite/bin/vite.js');
const viewport = { width: 375, height: 812 };

async function availablePort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Could not reserve a Today review port.');
  await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  return address.port;
}

async function waitForServer(url: string, process: ReturnType<typeof spawn>): Promise<void> {
  for (let attempt = 0; attempt < 50; attempt += 1) {
    if (process.exitCode !== null) throw new Error(`Vite exited before serving the Today fixture (${process.exitCode}).`);
    try {
      const response = await fetch(url);
      if (response.ok) return;
    } catch {
      await new Promise(resolve => setTimeout(resolve, 100));
    }
  }
  throw new Error('Vite did not start the Today review fixture in time.');
}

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
  for (const size of ['small', 'medium', 'large']) {
    for (const [state, expected] of [
      ['current', 'NOW · LUNCH'],
      ['upcoming', 'Nothing due now'],
      ['completed', 'You’re all set for today.'],
      ['unfinished', 'Nothing else scheduled'],
      ['empty', 'No Rhythms scheduled today.']
    ] as const) {
      await page.goto(`${baseUrl}/tests/today-now-full-day-review.html?size=${size}&state=${state}`);
      await page.getByText(expected).waitFor();
      const progress = page.locator('.home-today-plan__progress');
      const beforeCount = await progress.count() === 0 ? null : await progress.textContent();
      const layout = await page.evaluate(() => ({
        viewport: document.documentElement.clientWidth,
        document: document.documentElement.scrollWidth,
        switch: document.querySelector('.home-today-plan__view-switch')?.getBoundingClientRect().toJSON(),
        root: document.querySelector('.home-today-plan')?.getBoundingClientRect().toJSON()
      }));
      assert.equal(layout.document, layout.viewport, `${size}/${state} must not overflow horizontally`);
      assert.ok(layout.switch && layout.root, `${size}/${state} must render the Today controls`);
      assert.ok(layout.switch.left >= 0 && layout.switch.right <= layout.viewport, `${size}/${state} segmented control must fit`);
      const fullDay = page.getByRole('button', { name: 'Full day', exact: true });
      await fullDay.click();
      const afterCount = await progress.count() === 0 ? null : await progress.textContent();
      assert.equal(afterCount, beforeCount,
        `${size}/${state} daily count must not change between views`);
      assert.equal(await fullDay.getAttribute('aria-pressed'), 'true');
      if (state === 'current') {
        assert.ok(await page.locator('.home-today-plan__featured').count() > 0,
          `${size}/${state} featured presentation must remain visible`);
        assert.ok(await page.locator('.home-today-plan__group').count() > 0,
          `${size}/${state} full-day schedule must be visible`);
      }
    }
  }

  await page.goto(`${baseUrl}/tests/today-now-full-day-review.html?size=small&state=current`);
  await page.getByRole('button', { name: 'Tend Lunch reflection with a deliberately long title to exercise wrapping' }).click();
  assert.equal(await page.locator('.home-today-plan__progress').textContent(), '1 of 3 tended');
  await page.getByRole('button', { name: 'Full day', exact: true }).click();
  await page.getByRole('button', { name: /Lunch reflection with a deliberately long title to exercise wrapping, Tended/ }).click();
  await page.getByRole('button', { name: 'Undo completion for Lunch reflection with a deliberately long title to exercise wrapping' }).click();
  assert.equal(await page.locator('.home-today-plan__progress').textContent(), '0 of 3 tended');
  await page.getByRole('button', { name: 'Advance time to evening' }).click();
  await page.getByText('NOW · EVENING').waitFor();
} finally {
  await browser.close();
  server.kill('SIGTERM');
  await new Promise<void>(resolve => {
    if (server.exitCode !== null) resolve();
    else server.once('exit', () => resolve());
  });
}
