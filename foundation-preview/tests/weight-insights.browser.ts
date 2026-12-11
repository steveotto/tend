import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import net from 'node:net';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { chromium } from 'playwright';
import { launchTestBrowser } from './browser-runtime.ts';

const previewDirectory = path.resolve(import.meta.dirname, '..');
const outputDirectory = path.resolve(
  process.env.TEND_WEIGHT_INSIGHTS_SCREENSHOTS ?? '/tmp/tend-weight-insights-preview'
);
const portProbe = net.createServer();
await new Promise<void>(resolve => portProbe.listen(0, '127.0.0.1', resolve));
const address = portProbe.address();
if (!address || typeof address === 'string') throw new Error('Could not reserve a Weight preview port.');
const port = address.port;
await new Promise<void>(resolve => portProbe.close(() => resolve()));

const server = spawn(process.execPath, [
  'node_modules/vite/bin/vite.js',
  '--host',
  '127.0.0.1',
  '--port',
  String(port),
  '--strictPort'
], { cwd: previewDirectory, stdio: 'pipe' });
const baseUrl = `http://127.0.0.1:${port}`;
let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;

async function waitForPreview(url: string): Promise<void> {
  for (let attempt = 0; attempt < 80; attempt += 1) {
    try {
      if ((await fetch(url)).ok) return;
    } catch {
      await delay(250);
    }
  }
  throw new Error(`Weight Insights preview did not start at ${url}.`);
}

try {
  await waitForPreview(`${baseUrl}/tests/weight-insights-preview.html`);
  browser = await launchTestBrowser();
  await mkdir(outputDirectory, { recursive: true });

  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 1,
    timezoneId: 'America/Los_Angeles',
    reducedMotion: 'reduce'
  });
  const page = await context.newPage();
  await page.route('**/*', route =>
    new URL(route.request().url()).origin === baseUrl ? route.continue() : route.abort()
  );
  await page.goto(`${baseUrl}/tests/weight-insights-preview.html`);
  await page.getByRole('heading', { name: 'Latest weigh-in' }).waitFor();
  await page.locator('.weight-insights-chart__plot canvas').first().waitFor();
  await page.getByRole('button', { name: '7d' }).waitFor();

  const sizes = ['small', 'medium', 'large'] as const;
  for (const size of sizes) {
    await page.getByRole('button', { name: size, exact: true }).click();
    await page.waitForFunction(expected =>
      document.documentElement.style.getPropertyValue('--app-text-scale') ===
        ({ small: '0.9', medium: '1', large: '1.2' } as const)[expected as 'small' | 'medium' | 'large'],
    size);
    const layout = await page.evaluate(() => ({
      width: document.documentElement.scrollWidth,
      viewportWidth: window.innerWidth,
      plotWidth: document.querySelector('.weight-insights-chart__plot')?.getBoundingClientRect().width ?? 0
    }));
    assert.equal(layout.width, layout.viewportWidth, `${size} text must not cause horizontal overflow`);
    assert.ok(layout.plotWidth >= 260, `${size} chart should remain usable at 390px`);
    await page.screenshot({
      path: path.join(outputDirectory, `weight-insights-${size}-390.png`),
      fullPage: true
    });
  }

  const range = page.getByRole('group', { name: 'Chart date range' });
  for (const preset of ['7d', '30d', '90d', '180d', 'All']) {
    const button = range.getByRole('button', { name: preset, exact: true });
    await button.click();
    assert.equal(await button.getAttribute('aria-pressed'), 'true', `${preset} should be selected`);
  }
  await page.getByRole('button', { name: '30d', exact: true }).click();
  await page.getByRole('button', { name: 'Zoom in' }).click();
  assert.equal(await range.getByRole('button').evaluateAll(buttons =>
    buttons.every(button => button.getAttribute('aria-pressed') === 'false')
  ), true, 'custom zoom must not leave a preset selected');
  await page.getByRole('button', { name: 'Reset' }).click();
  assert.equal(await range.getByRole('button', { name: 'All', exact: true }).getAttribute('aria-pressed'), 'true');

  const chartCanvas = page.locator('.weight-insights-chart__plot canvas').first();
  await page.getByRole('button', { name: '30d', exact: true }).click();
  await chartCanvas.scrollIntoViewIfNeeded();
  const panBounds = await chartCanvas.boundingBox();
  assert.ok(panBounds, 'interactive chart canvas should be measurable for panning');
  const rangeBeforePan = await page.locator('.weight-insights-visible-dates').textContent();
  await page.mouse.move(panBounds.x + panBounds.width * 0.58, panBounds.y + panBounds.height * 0.42);
  await page.mouse.down();
  await page.mouse.move(panBounds.x + panBounds.width * 0.45, panBounds.y + panBounds.height * 0.42, {
    steps: 6
  });
  await page.mouse.up();
  await page.waitForFunction(previous =>
    document.querySelector('.weight-insights-visible-dates')?.textContent !== previous,
  rangeBeforePan);
  assert.equal(await range.getByRole('button').evaluateAll(buttons =>
    buttons.every(button => button.getAttribute('aria-pressed') === 'false')
  ), true, 'drag panning must clear an inaccurate preset');

  await page.getByRole('button', { name: '30d', exact: true }).click();
  await chartCanvas.scrollIntoViewIfNeeded();
  const sliderBounds = await chartCanvas.boundingBox();
  assert.ok(sliderBounds, 'interactive chart canvas should be measurable for slider controls');
  const rangeBeforeSlider = await page.locator('.weight-insights-visible-dates').textContent();
  const sliderY = sliderBounds.y + sliderBounds.height - 18;
  const sliderStartX = sliderBounds.x + sliderBounds.width * 0.66;
  await page.mouse.move(sliderStartX, sliderY);
  await page.mouse.down();
  await page.mouse.move(sliderStartX + 30, sliderY, { steps: 4 });
  await page.mouse.up();
  await page.waitForFunction(previous =>
    document.querySelector('.weight-insights-visible-dates')?.textContent !== previous,
  rangeBeforeSlider);

  await page.getByRole('checkbox', { name: '7-day average' }).check();
  await page.getByText(/rolling 7-day window/).waitFor();
  await page.getByRole('checkbox', { name: 'Planned path' }).uncheck();
  await page.getByRole('checkbox', { name: 'Planned path' }).check();

  await page.getByRole('button', { name: 'Data table' }).click();
  const readings = page.getByRole('table', { name: 'Recorded weigh-ins in the visible date range' });
  await readings.waitFor();
  const firstReading = readings.locator('tbody button').first();
  const selectedDate = (await firstReading.textContent())?.trim();
  await firstReading.click();
  assert.equal(
    (await page.locator('.weight-insights-inspection span').textContent())?.trim(),
    selectedDate,
    'selecting an actual reading in the accessible table should inspect that reading'
  );

  await page.getByRole('button', { name: 'Expand chart' }).click();
  assert.ok(await page.locator('.weight-insights-chart--expanded').count());
  await page.getByRole('button', { name: 'Collapse chart' }).click();
  await page.getByRole('button', { name: 'View all history' }).click();
  assert.equal(await page.getByRole('tab', { name: 'Weigh-Ins' }).getAttribute('aria-selected'), 'true');
  await page.getByRole('tab', { name: 'Insights' }).click();

  await page.setViewportSize({ width: 320, height: 740 });
  for (const size of sizes) {
    await page.getByRole('button', { name: size, exact: true }).click();
    const layout = await page.evaluate(() => ({
      width: document.documentElement.scrollWidth,
      viewportWidth: window.innerWidth,
      plotWidth: document.querySelector('.weight-insights-chart__plot')?.getBoundingClientRect().width ?? 0
    }));
    assert.equal(layout.width, layout.viewportWidth, `${size} text must fit a 320px viewport`);
    assert.ok(layout.plotWidth >= 250, `${size} chart should remain usable at 320px; got ${layout.plotWidth}px`);
    await page.screenshot({
      path: path.join(outputDirectory, `weight-insights-${size}-320.png`),
      fullPage: true
    });
  }

  const historyGroup = page.getByRole('group', { name: 'Synthetic history' });
  for (const scenario of ['sparse', 'empty'] as const) {
    const scenarioLabel = scenario === 'sparse' ? 'Sparse' : 'Empty';
    await historyGroup.getByRole('button', { name: scenarioLabel, exact: true }).click();
    await range.getByRole('button', { name: 'All', exact: true }).click();
    if (scenario === 'empty') {
      await page.getByText('No valid weigh-in recorded yet.').waitFor();
      await page.getByText('No recorded weigh-ins to show yet.').waitFor();
    } else {
      await page.getByText('2 recorded weigh-ins in view').waitFor();
    }

    for (const size of sizes) {
      await page.getByRole('button', { name: size, exact: true }).click();
      await page.waitForFunction(expected =>
        document.documentElement.style.getPropertyValue('--app-text-scale') ===
          ({ small: '0.9', medium: '1', large: '1.2' } as const)[expected as 'small' | 'medium' | 'large'],
      size);
      const layout = await page.evaluate(() => ({
        width: document.documentElement.scrollWidth,
        viewportWidth: window.innerWidth,
        plotWidth: document.querySelector('.weight-insights-chart__plot')?.getBoundingClientRect().width ?? 0
      }));
      assert.equal(layout.width, layout.viewportWidth, `${scenario} ${size} text must fit a 320px viewport`);
      assert.ok(layout.plotWidth >= 250, `${scenario} ${size} chart should remain usable at 320px`);

      const shortRange = range.getByRole('button', { name: '7d', exact: true });
      await shortRange.click();
      await page.getByText('0 recorded weigh-ins in view').waitFor();
      const tableToggle = page.locator('.weight-insights-chart__toggles')
        .getByRole('button', { name: /data table/i });
      if (await tableToggle.getAttribute('aria-expanded') !== 'true') await tableToggle.click();
      await page.getByRole('button', { name: 'Hide data table' }).waitFor();
      await page.getByText('No recorded weigh-ins in this date range.', { exact: true }).waitFor();
      await page.getByRole('button', { name: 'Hide data table' }).click();
      await page.screenshot({
        path: path.join(outputDirectory, `weight-insights-${scenario}-${size}-320.png`),
        fullPage: true
      });
    }
  }

  await page.getByRole('button', { name: 'Log weight' }).click();
  await page.getByRole('dialog', { name: 'Add weigh-in' }).waitFor();
  await page.getByRole('button', { name: 'Cancel' }).click();
  await context.close();
  console.log(`Weight Insights browser checks and twelve synthetic screenshots passed: ${outputDirectory}`);
} finally {
  await browser?.close();
  server.kill();
}
