import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launchTestBrowser } from './browser-runtime.ts';

const previewDirectory = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const vitePath = path.resolve(previewDirectory, 'node_modules/vite/bin/vite.js');
const screenshotDirectory = process.env.REVIEW_OPEN_SCREENSHOT_DIR;
const widths = [320, 375, 390, 430] as const;
const sizes = ['small', 'medium', 'large'] as const;
const palettes = ['soft', 'bright', 'bright-white'] as const;

async function availablePort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Could not reserve a Review layout port.');
  await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  return address.port;
}

async function waitForServer(url: string, process: ReturnType<typeof spawn>): Promise<void> {
  for (let attempt = 0; attempt < 50; attempt += 1) {
    if (process.exitCode !== null) throw new Error(`Vite exited before serving the Review fixture (${process.exitCode}).`);
    try {
      const response = await fetch(url);
      if (response.ok) return;
    } catch {
      await new Promise(resolve => setTimeout(resolve, 100));
    }
  }
  throw new Error('Vite did not start the Review layout fixture in time.');
}

const port = await availablePort();
const baseUrl = `http://127.0.0.1:${port}`;
const server = spawn(process.execPath, [vitePath, '--host', '127.0.0.1', '--port', String(port), '--strictPort'], {
  cwd: previewDirectory,
  stdio: 'ignore'
});
const browser = await launchTestBrowser();
const page = await browser.newPage({ viewport: { width: 375, height: 900 } });
page.setDefaultTimeout(5000);
page.on('pageerror', error => console.error(`Review fixture page error: ${error.message}`));
page.on('console', message => {
  if (message.type() === 'error') console.error(`Review fixture console error: ${message.text()}`);
});

try {
  if (screenshotDirectory) mkdirSync(screenshotDirectory, { recursive: true });
  await waitForServer(`${baseUrl}/tests/review-open-layout.html`, server);

  for (const width of widths) {
    for (const size of sizes) {
      for (const palette of palettes) {
        await page.setViewportSize({ width, height: 900 });
        await page.goto(`${baseUrl}/tests/review-open-layout.html?view=review&size=${size}&palette=${palette}&longTitle=true`);
        const card = page.locator('.weekly-review__rhythm-card');
        const toggle = card.locator('.weekly-review__rhythm-toggle');
        await toggle.waitFor();
        assert.equal(await toggle.getAttribute('aria-label'),
          'Morning reflection with a deliberately long title to check wrapping at narrow widths. Show details');
        assert.equal(await toggle.getAttribute('aria-expanded'), 'false', `${width}/${size}/${palette} starts collapsed`);
        assert.equal(await toggle.getAttribute('aria-controls'), await card.locator('.weekly-review__rhythm-expanded').getAttribute('id'));
        const collapsedText = await toggle.innerText();
        assert.ok(!collapsedText.includes('Mar 2') && !collapsedText.includes('Mar 8'),
          `${width}/${size}/${palette} collapsed header hides occurrence dates`);
        const collapsedOverflow = await page.evaluate(() => ({
          viewport: document.documentElement.clientWidth,
          document: document.documentElement.scrollWidth,
          card: document.querySelector('.weekly-review__rhythm-card')?.scrollWidth,
          cardClient: document.querySelector('.weekly-review__rhythm-card')?.clientWidth
        }));
        assert.equal(collapsedOverflow.document, collapsedOverflow.viewport,
          `${width}/${size}/${palette} collapsed page has no horizontal overflow`);
        assert.ok(
          collapsedOverflow.card !== undefined && collapsedOverflow.card <= collapsedOverflow.cardClient!,
          `${width}/${size}/${palette} collapsed card has no horizontal overflow`
        );
        if (width === 375 && size === 'small' && palette === 'soft' && screenshotDirectory) {
          await card.screenshot({ path: path.join(screenshotDirectory, 'review-open-collapsed.png') });
        }

        if (width === 320 && size === 'small' && palette === 'soft') {
          await toggle.focus();
          await page.keyboard.press('Enter');
          assert.equal(await toggle.evaluate(element => element.matches(':focus-visible')), true,
            'keyboard-expanded card retains visible focus');
        } else {
          await toggle.click();
        }
        assert.equal(await toggle.getAttribute('aria-expanded'), 'true', `${width}/${size}/${palette} expands`);
        assert.equal(await card.locator('[data-review-open-occurrence-date]').count(), 2);
        assert.equal(await card.locator('button[data-rhythm-tend-button="review-open-fixture"]').count(), 2);
        assert.ok(await card.getByText('Take a few minutes to reflect before the day begins.').isVisible());
        const expandedOverflow = await page.evaluate(() => ({
          viewport: document.documentElement.clientWidth,
          document: document.documentElement.scrollWidth,
          card: document.querySelector('.weekly-review__rhythm-card')?.scrollWidth,
          cardClient: document.querySelector('.weekly-review__rhythm-card')?.clientWidth,
          tendButtons: [...document.querySelectorAll('.weekly-review__rhythm-expanded--open button.rhythm-card__tend')]
            .map(button => {
              const rect = button.getBoundingClientRect();
              return { left: rect.left, right: rect.right, width: rect.width, height: rect.height };
            })
        }));
        assert.equal(expandedOverflow.document, expandedOverflow.viewport,
          `${width}/${size}/${palette} expanded page has no horizontal overflow`);
        assert.ok(
          expandedOverflow.card !== undefined && expandedOverflow.card <= expandedOverflow.cardClient!,
          `${width}/${size}/${palette} expanded card has no horizontal overflow`
        );
        assert.equal(expandedOverflow.tendButtons.length, 2);
        for (const button of expandedOverflow.tendButtons) {
          assert.ok(button.left >= 0 && button.right <= width,
            `${width}/${size}/${palette} Tend stays within the viewport`);
          assert.ok(button.height >= 44, `${width}/${size}/${palette} Tend retains its touch target`);
        }
        if (width === 375 && size === 'small' && palette === 'soft' && screenshotDirectory) {
          await card.screenshot({ path: path.join(screenshotDirectory, 'review-open-expanded.png') });
        }
      }
    }
  }

  await page.setViewportSize({ width: 375, height: 900 });
  await page.goto(`${baseUrl}/tests/review-open-layout.html?view=review&size=small&palette=soft&people=none&description=none`);
  const optionalCard = page.locator('.weekly-review__rhythm-card');
  const optionalToggle = optionalCard.locator('.weekly-review__rhythm-toggle');
  await optionalToggle.click();
  assert.equal(await optionalCard.locator('.rhythm-person-badge-list').count(), 0);
  assert.equal(await optionalCard.locator('.today-rhythm-details__description').count(), 0);
  await optionalCard.getByRole('button', { name: 'View period details for Morning reflection' }).click();
  assert.equal(await optionalToggle.getAttribute('aria-expanded'), 'true',
    'period details navigation does not collapse the Open card');

  await page.goto(`${baseUrl}/tests/review-open-layout.html?view=review&size=small&palette=soft`);
  const keyboardToggle = page.locator('.weekly-review__rhythm-toggle');
  await keyboardToggle.focus();
  await page.keyboard.press('Space');
  assert.equal(await keyboardToggle.getAttribute('aria-expanded'), 'true',
    'Space expands the Open card');
  await page.keyboard.press('Space');
  assert.equal(await keyboardToggle.getAttribute('aria-expanded'), 'false',
    'Space collapses the Open card');

  await page.goto(`${baseUrl}/tests/review-open-layout.html?view=review&size=small&palette=soft`);
  const reviewToggle = page.locator('.weekly-review__rhythm-toggle');
  await reviewToggle.click();
  await page.getByRole('button', { name: 'Tend Morning reflection, Sun, Mar 8 · Morning' }).click();
  assert.equal(await page.locator('[data-review-fixture-tended-target]').textContent(), 'review-open-fixture:2026-03-08');
  assert.equal(await reviewToggle.getAttribute('aria-expanded'), 'true',
    'Tend affects its occurrence without toggling expansion');
  await page.getByRole('button', { name: 'Open synthetic profile for Amy Chen' }).click();
  assert.equal(await page.locator('[data-review-fixture-selected-person]').textContent(), 'review-person-amy');
  assert.equal(await reviewToggle.getAttribute('aria-expanded'), 'true',
    'person navigation does not toggle expansion');
  await page.getByRole('button', { name: 'Faith' }).click();
  assert.equal(await page.locator('[data-review-fixture-selected-category]').textContent(), 'faith');
  assert.equal(await reviewToggle.getAttribute('aria-expanded'), 'true',
    'category navigation does not toggle expansion');
  await page.getByRole('button', { name: /View scores and history for Morning reflection/ }).click();
  assert.equal(await reviewToggle.getAttribute('aria-expanded'), 'true',
    'score navigation does not toggle expansion');

  await page.goto(`${baseUrl}/tests/review-open-layout.html?view=today&size=small&palette=soft`);
  await page.getByRole('button', { name: 'Full day', exact: true }).click();
  const todayRow = page.locator('.home-today-plan__row').filter({ hasText: 'Morning reflection' });
  await todayRow.click();
  const todayCard = page.locator('.home-today-plan__expanded .today-rhythm-details-dialog--full-card');
  await todayCard.waitFor();
  assert.equal(await todayCard.locator('h3').textContent(), 'Morning reflection');
  assert.equal(await todayCard.locator('.today-rhythm-details__association-people button').count(), 2,
    'Today Full Day uses the same linked people fixture');
  if (screenshotDirectory) {
    await page.locator('.home-today-plan__item').filter({ hasText: 'Morning reflection' })
      .screenshot({ path: path.join(screenshotDirectory, 'today-full-day-expanded.png') });
  }

  await page.goto(`${baseUrl}/tests/review-open-layout.html?view=review&size=small&palette=soft`);
  await page.locator('.weekly-review__rhythm-toggle').click();
  const reviewMetrics = await page.locator(
    '.weekly-review__rhythm-expanded--open .today-rhythm-details-dialog--full-card'
  ).evaluate(element => {
    const heading = element.querySelector('h3');
    const tend = element.querySelector('.rhythm-card__tend');
    if (!(heading instanceof HTMLElement) || !(tend instanceof HTMLElement)) {
      throw new Error('Review Open is missing the shared title or Tend action.');
    }
    return {
      headingSize: getComputedStyle(heading).fontSize,
      tendBackground: getComputedStyle(tend).backgroundColor,
      tendWidth: tend.getBoundingClientRect().width,
      cardWidth: element.closest('.weekly-review__rhythm-card')?.getBoundingClientRect().width ?? 0
    };
  });
  await page.goto(`${baseUrl}/tests/review-open-layout.html?view=today&size=small&palette=soft`);
  await page.getByRole('button', { name: 'Full day', exact: true }).click();
  await page.locator('.home-today-plan__row').filter({ hasText: 'Morning reflection' }).click();
  const todayMetrics = await page.locator(
    '.home-today-plan__expanded .today-rhythm-details-dialog--full-card'
  ).evaluate(element => {
    const heading = element.querySelector('h3');
    const tend = element.querySelector('.rhythm-card__tend');
    if (!(heading instanceof HTMLElement) || !(tend instanceof HTMLElement)) {
      throw new Error('Today Full Day is missing the shared title or Tend action.');
    }
    return {
      headingSize: getComputedStyle(heading).fontSize,
      tendBackground: getComputedStyle(tend).backgroundColor,
      tendWidth: tend.getBoundingClientRect().width,
      cardWidth: element.closest('.home-today-plan__item')?.getBoundingClientRect().width ?? 0
    };
  });
  assert.equal(reviewMetrics.headingSize, todayMetrics.headingSize,
    'Review Open title typography matches Today Full Day');
  assert.equal(reviewMetrics.tendBackground, todayMetrics.tendBackground,
    'Review Open Tend paint matches Today Full Day');
  const reviewInset = (reviewMetrics.cardWidth - reviewMetrics.tendWidth) / 2;
  const todayInset = (todayMetrics.cardWidth - todayMetrics.tendWidth) / 2;
  assert.ok(Math.abs(reviewInset - todayInset) <= 1,
    'Review Open Tend width and horizontal padding match Today Full Day');

  console.log(`Review Open browser contract passed at ${widths.join('/')}px, ${sizes.join('/')} text sizes, and ${palettes.join('/')} palettes.`);
} finally {
  await browser.close();
  server.kill('SIGTERM');
  await new Promise<void>(resolve => {
    if (server.exitCode !== null) resolve();
    else server.once('exit', () => resolve());
  });
}
