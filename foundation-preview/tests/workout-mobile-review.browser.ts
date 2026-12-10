import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { launchTestBrowser } from './browser-runtime.ts';

const previewDirectory = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outputDirectory = path.resolve(process.env.TEND_WORKOUT_SCREENSHOTS ?? '/tmp/tend-workout-mobile-review');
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
const viewport = { width: 390, height: 844 };
const sizes = ['small', 'medium', 'large'] as const;
const states = ['ordinary', 'autofill', 'next', 'superset', 'finish', 'finish-transition', 'warmup', 'paused'] as const;
const results: Array<Record<string, unknown>> = [];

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
    for (const state of states) {
      const context = await browser.newContext({ viewport, deviceScaleFactor: 1 });
      const page = await context.newPage();
      await page.route('**/*', route =>
        new URL(route.request().url()).origin === baseUrl ? route.continue() : route.abort()
      );
      await page.goto(`${baseUrl}/tests/workout-mobile-review.html?size=${size}&state=${state}`);
      const dialog = page.locator('.strength-guided-dialog');
      await dialog.waitFor({ state: 'visible' });
      await page.locator('.strength-guided__exercise-heading').waitFor();

      if (state === 'superset') {
        const summary = page.locator('.strength-guided__superset-info > summary');
        await summary.focus();
        await page.keyboard.press('Enter');
        assert.equal(await page.locator('.strength-guided__superset-info').evaluate(element => (element as HTMLDetailsElement).open), true);
        assert.match(await page.locator('.strength-guided__superset-info').innerText(), /Round 1 of 3 · Next: Weighted Decline Sit-Up/);
        assert.match(await page.locator('.strength-guided__performance-context').innerText(), /Weighted Decline Sit-Up/);
        await page.keyboard.press('Enter');
        assert.equal(await page.locator('.strength-guided__superset-info').evaluate(element => (element as HTMLDetailsElement).open), false);
      }

      if (state === 'paused') {
        assert.match(await page.locator('.strength-rest-timer__clock-status').innerText(), /Paused/);
        await page.locator('.strength-rest-timer__clock-action').click();
        await page.waitForFunction(() => document.querySelector('.strength-rest-timer__clock-status')?.textContent?.includes('Resting'));
      }

      if (state === 'autofill') {
        const weight = page.getByRole('spinbutton', { name: 'Weight (lb)' });
        const reps = page.getByRole('spinbutton', { name: 'Reps' });
        assert.equal(await weight.inputValue(), '70');
        assert.equal(await reps.inputValue(), '8');
        await page.screenshot({ path: path.join(outputDirectory, `autofill-${size}.png`) });
        const timerAction = await page.locator('.strength-rest-timer__clock-action').getAttribute('aria-label');
        await weight.fill('40');
        await reps.fill('5');
        await page.getByRole('button', { name: /Copy values from this workout's last set/ }).click();
        assert.equal(await weight.inputValue(), '70');
        assert.equal(await reps.inputValue(), '8');
        assert.equal(await page.getByRole('button', { name: 'Set 2, pending' }).count(), 1);
        assert.equal(await page.locator('.strength-rest-timer__clock-action').getAttribute('aria-label'), timerAction);
        assert.equal(await page.getByText('Copied').count(), 1);
        await weight.fill('40');
        await reps.fill('5');
        await page.getByRole('button', { name: /Copy values from last workout/ }).click();
        assert.equal(await weight.inputValue(), '50');
        assert.equal(await reps.inputValue(), '12');
        assert.equal(await page.getByRole('button', { name: 'Set 2, pending' }).count(), 1);
        assert.equal(await page.locator('.strength-rest-timer__clock-action').getAttribute('aria-label'), timerAction);
      }

      if (state === 'warmup') {
        assert.equal(await page.getByRole('timer', { name: 'Warmup countdown' }).count(), 1);
        await page.getByRole('button', { name: 'Start warmup' }).click();
        await page.getByRole('button', { name: 'Pause warmup' }).waitFor();
      }

      if (state === 'finish') {
        const finishButton = page.getByRole('button', { name: 'Finish & review' });
        await finishButton.waitFor();
        await page.screenshot({ path: path.join(outputDirectory, `finish-${size}.png`) });
        const finishHeight = await finishButton.evaluate(element => element.getBoundingClientRect().height);
        assert.ok(finishHeight >= 90, `${size} Finish & review button retains its expanded height: ${finishHeight}px`);
        await finishButton.click();
        await page.getByRole('heading', { name: 'Finish & review' }).waitFor();
        assert.equal(await page.locator('.strength-guided-dialog--active').count(), 0);
        const reviewTitleStyle = await page.locator('.money-goal-dialog__surface > h2').evaluate(element => {
          const style = getComputedStyle(element);
          return { color: style.color, backgroundColor: style.backgroundColor };
        });
        assert.notEqual(reviewTitleStyle.backgroundColor, 'rgb(28, 88, 68)', 'Finish & review keeps its existing title styling');
        assert.equal(await page.getByLabel('Workout date').count(), 1);
        assert.equal(await page.getByLabel('Start time').count(), 1);
        await page.getByRole('button', { name: 'Return to workout' }).click();
        await dialog.waitFor();
        assert.equal(await page.locator('.strength-guided-dialog--active').count(), 1);
      }

      if (state === 'finish-transition') {
        const logButton = page.getByRole('button', { name: 'Log set 1' });
        const normalButton = await logButton.boundingBox();
        assert.ok(normalButton, 'normal Log set button is rendered before the final set');
        await logButton.click();
        const finishButton = page.getByRole('button', { name: 'Finish & review' });
        await finishButton.waitFor();
        await page.waitForTimeout(250);
        const finishBounds = await finishButton.boundingBox();
        assert.ok(finishBounds, 'Finish & review button is rendered after the final set');
        assert.ok(Math.abs(finishBounds.height - normalButton.height * 2) < 1, 'Finish & review is twice the normal action height');
        const actionsBounds = await dialog.locator('.strength-guided__actions').boundingBox();
        assert.ok(actionsBounds, 'finish-ready action group is rendered');
        const bottomAlignmentDelta = finishBounds.y + finishBounds.height - actionsBounds.y - normalButton.height;
        assert.ok(Math.abs(bottomAlignmentDelta) < 1,
          `Finish & review expands upward while keeping its bottom aligned with the normal action slot (delta ${bottomAlignmentDelta}px; normal height ${normalButton.height}px, actions ${JSON.stringify(actionsBounds)}, finish ${JSON.stringify(finishBounds)}).`);
        assert.match(await page.locator('.strength-rest-timer__clock-status').innerText(), /Tap to start|Choose a duration/,
          'logging the final required set does not start a rest countdown');
        await page.screenshot({ path: path.join(outputDirectory, `finish-transition-${size}.png`) });
      }

      const metrics = await page.evaluate(() => {
        const bounds = (selector: string) => {
          const element = document.querySelector<HTMLElement>(selector);
          if (!element) return null;
          const rect = element.getBoundingClientRect();
          return {
            top: rect.top,
            bottom: rect.bottom,
            left: rect.left,
            right: rect.right,
            width: rect.width,
            height: rect.height,
            visible: rect.width > 0 && rect.height > 0
          };
        };
        const dialogElement = document.querySelector<HTMLElement>('.strength-guided-dialog');
        const body = document.querySelector<HTMLElement>('.strength-guided-dialog .strength-dialog-body');
        const controls = [
          '.money-goal-dialog__surface > h2',
          '.money-goal-dialog__close',
          '.strength-guided__exercise-heading',
          '.strength-guided__set-strip',
          '.strength-guided__entry',
          '.strength-guided__inputs',
          '.strength-guided__actions',
          '.strength-guided__footer'
        ];
        return {
          viewport: { width: innerWidth, height: innerHeight },
          dialog: bounds('.strength-guided-dialog'),
          title: bounds('.money-goal-dialog__surface > h2'),
          close: bounds('.money-goal-dialog__close'),
          exercise: bounds('.strength-guided__exercise-heading'),
          setStrip: bounds('.strength-guided__set-strip'),
          entry: bounds('.strength-guided__entry'),
          inputs: bounds('.strength-guided__inputs'),
          actions: bounds('.strength-guided__actions'),
          logSet: bounds('.strength-guided__actions > .strength-guided__confirm:not(.strength-guided__confirm--finish)'),
          upNext: bounds('.strength-guided__up-next'),
          secondary: bounds('.strength-guided__secondary-actions'),
          body: body ? {
            top: body.getBoundingClientRect().top,
            bottom: body.getBoundingClientRect().bottom,
            clientHeight: body.clientHeight,
            scrollHeight: body.scrollHeight,
            scrollTop: body.scrollTop,
            overflowY: getComputedStyle(body).overflowY
          } : null,
          controlsVisible: controls
            .map(selector => ({ selector, exists: Boolean(document.querySelector(selector)), bounds: bounds(selector) }))
            .filter(item => item.exists),
          titleFontSize: getComputedStyle(document.querySelector('.strength-guided__exercise h3')!).fontSize,
          workoutTitleStyle: (() => {
            const title = document.querySelector<HTMLElement>('.money-goal-dialog__surface > h2');
            const close = document.querySelector<HTMLElement>('.money-goal-dialog__close');
            if (!title) return null;
            const style = getComputedStyle(title);
            return {
              color: style.color,
              backgroundColor: style.backgroundColor,
              borderRadius: style.borderRadius,
              closeColor: close ? getComputedStyle(close).color : null
            };
          })(),
          weightInput: bounds('#strength-guided-weight'),
          repsInput: bounds('#strength-guided-reps'),
          safetyGap: (() => {
            const inputs = document.querySelector<HTMLElement>('.strength-guided__inputs');
            const action = document.querySelector<HTMLElement>('.strength-guided__actions');
            return inputs && action ? action.getBoundingClientRect().top - inputs.getBoundingClientRect().bottom : null;
          })(),
          upNextAlignment: (() => {
            const entry = document.querySelector<HTMLElement>('.strength-guided__entry');
            const next = document.querySelector<HTMLElement>('.strength-guided__up-next');
            return entry && next ? {
              entryWidth: entry.getBoundingClientRect().width,
              rowWidth: next.getBoundingClientRect().width,
              textAlign: getComputedStyle(next).textAlign
            } : null;
          })(),
          bodyScrolls: Boolean(body && body.scrollHeight > body.clientHeight + 1),
          dialogFitsViewport: Boolean(dialogElement && dialogElement.getBoundingClientRect().height <= innerHeight + 1),
          headerClearance: (() => {
            const title = document.querySelector<HTMLElement>('.money-goal-dialog__surface > h2');
            const body = document.querySelector<HTMLElement>('.strength-guided-dialog .strength-dialog-body');
            return title && body ? body.getBoundingClientRect().top - title.getBoundingClientRect().bottom : null;
          })()
        };
      });

      assert.deepEqual(metrics.viewport, viewport, `${size}/${state} actual phone viewport`);
      assert.ok(metrics.dialogFitsViewport, `${size}/${state} dialog stays within the viewport`);
      assert.ok(metrics.title && metrics.close, `${size}/${state} title and close control stay visible`);
      assert.deepEqual(metrics.workoutTitleStyle, {
        color: 'rgb(255, 255, 255)',
        backgroundColor: 'rgb(28, 88, 68)',
        borderRadius: `${12 * (size === 'small' ? 1 : size === 'medium' ? 1.125 : 1.25)}px`,
        closeColor: 'rgb(255, 255, 255)'
      }, `${size}/${state} active title uses the forest header treatment`);
      assert.ok(metrics.headerClearance !== null && metrics.headerClearance >= 0, `${size}/${state} content clears the pinned header`);
      assert.ok(metrics.safetyGap === null || metrics.safetyGap >= 30, `${size}/${state} preserves a distinct input/action gap: ${metrics.safetyGap}px`);
      assert.ok(await page.getByRole('button', { name: 'Notes' }).count(), `${size}/${state} Notes access remains present`);
      assert.ok(metrics.controlsVisible.every(control => control.bounds?.visible), `${size}/${state} controls have measurable visible bounds`);
      if (state === 'ordinary') {
        assert.ok(metrics.logSet?.visible, `${size} Log set remains visible`);
      }
      if (state === 'next') {
        assert.ok(metrics.upNextAlignment && metrics.actions
          && metrics.upNextAlignment.rowWidth >= metrics.actions.width * 0.9);
        assert.equal(metrics.upNextAlignment?.textAlign, 'right');
      }
      if (['small', 'medium'].includes(size) && ['ordinary', 'superset', 'finish', 'finish-transition'].includes(state)) {
        assert.equal(metrics.bodyScrolls, false, `390×844 ${state} state fits without scrolling at ${size} text: ${JSON.stringify(metrics.body)}`);
      }
      results.push({ size, state, ...metrics });
      const shouldCapture = state === 'ordinary' || state === 'finish' || state === 'superset' || state === 'warmup';
      if (shouldCapture) {
        await page.screenshot({ path: path.join(outputDirectory, `${state}-${size}.png`) });
      }
      if (state === 'ordinary') {
        await page.getByRole('button', { name: 'Notes' }).click();
        await page.getByRole('dialog', { name: 'Workout notes' }).waitFor();
        await page.getByRole('button', { name: 'Done' }).click();
        await dialog.waitFor();
      }
      if (metrics.bodyScrolls) {
        const pinnedHeader = await page.evaluate(() => {
          const body = document.querySelector<HTMLElement>('.strength-guided-dialog .strength-dialog-body')!;
          body.scrollTop = body.scrollHeight;
          const title = document.querySelector<HTMLElement>('.money-goal-dialog__surface > h2')!.getBoundingClientRect();
          const close = document.querySelector<HTMLElement>('.money-goal-dialog__close')!.getBoundingClientRect();
          const notes = document.querySelector<HTMLElement>('.strength-guided__notes-button')!.getBoundingClientRect();
          return {
            titleTop: title.top,
            closeTop: close.top,
            notesTop: notes.top,
            notesBottom: notes.bottom,
            scrollTop: body.scrollTop,
            bodyBottom: body.getBoundingClientRect().bottom
          };
        });
        assert.ok(pinnedHeader.scrollTop > 0, `${size}/${state} content scrolls when necessary`);
        assert.ok(Math.abs(pinnedHeader.titleTop - metrics.title!.top) < 1, `${size}/${state} title stays pinned while scrolling`);
        assert.ok(Math.abs(pinnedHeader.closeTop - metrics.close!.top) < 1, `${size}/${state} close stays pinned while scrolling`);
        assert.ok(pinnedHeader.notesTop >= 0 && pinnedHeader.notesBottom <= pinnedHeader.bodyBottom + 1,
          `${size}/${state} Notes remains reachable by scrolling`);
      }
      await context.close();
    }
  }

  for (const size of sizes) {
    for (const titleCase of [
      { name: 'short', expected: 'Chest & Triceps' },
      { name: 'long', expected: 'Chest, Shoulders, and Triceps Strength and Conditioning Session' }
    ] as const) {
      const context = await browser.newContext({ viewport, deviceScaleFactor: 1 });
      const page = await context.newPage();
      await page.route('**/*', route =>
        new URL(route.request().url()).origin === baseUrl ? route.continue() : route.abort()
      );
      await page.goto(`${baseUrl}/tests/workout-mobile-review.html?size=${size}&state=ordinary&workout-name=${titleCase.name}`);
      const title = page.getByRole('heading', { name: titleCase.expected });
      const close = page.getByRole('button', { name: 'Pause and close workout' });
      await title.waitFor();
      await close.waitFor();
      assert.equal(await title.count(), 1, `${size}/${titleCase.name} workout name remains fully accessible`);
      const headerLayout = await page.evaluate(() => {
        const title = document.querySelector<HTMLElement>('.money-goal-dialog__surface > h2')!;
        const close = document.querySelector<HTMLElement>('.strength-guided-dialog .money-goal-dialog__close')!;
        const body = document.querySelector<HTMLElement>('.strength-guided-dialog .strength-dialog-body')!;
        const exercise = document.querySelector<HTMLElement>('.strength-guided__exercise-heading')!;
        const range = document.createRange();
        range.selectNodeContents(title);
        const textRects = Array.from(range.getClientRects()).map(rect => ({
          top: rect.top,
          bottom: rect.bottom,
          left: rect.left,
          right: rect.right
        }));
        const titleRect = title.getBoundingClientRect();
        const closeRect = close.getBoundingClientRect();
        return {
          title: {
            top: titleRect.top,
            bottom: titleRect.bottom,
            left: titleRect.left,
            right: titleRect.right
          },
          close: { top: closeRect.top, bottom: closeRect.bottom, left: closeRect.left, right: closeRect.right },
          textRects,
          exerciseTop: exercise.getBoundingClientRect().top,
          bodyTop: body.getBoundingClientRect().top,
          bodyScrollHeight: body.scrollHeight,
          bodyClientHeight: body.clientHeight,
          titleStyle: {
            color: getComputedStyle(title).color,
            backgroundColor: getComputedStyle(title).backgroundColor,
            borderRadius: getComputedStyle(title).borderRadius
          }
        };
      });
      assert.equal(headerLayout.titleStyle.backgroundColor, 'rgb(28, 88, 68)');
      assert.equal(headerLayout.titleStyle.color, 'rgb(255, 255, 255)');
      assert.notEqual(headerLayout.titleStyle.borderRadius, '0px');
      assert.ok(headerLayout.exerciseTop >= headerLayout.title.bottom, `${size}/${titleCase.name} exercise content clears the header`);
      assert.ok(headerLayout.bodyTop >= headerLayout.title.bottom, `${size}/${titleCase.name} scrollable content begins below the header`);
      assert.ok(headerLayout.textRects.every(textRect =>
        textRect.left >= headerLayout.title.left
        && textRect.right <= headerLayout.title.right
      ), `${size}/${titleCase.name} title text stays within its header box`);
      assert.equal(headerLayout.textRects.some(textRect =>
        textRect.right > headerLayout.close.left
        && textRect.left < headerLayout.close.right
        && textRect.bottom > headerLayout.close.top
        && textRect.top < headerLayout.close.bottom
      ), false, `${size}/${titleCase.name} title text does not overlap the close button`);
      if (titleCase.name === 'long') {
        assert.ok(headerLayout.textRects.length > 1, `${size} long workout title wraps onto multiple lines`);
      }

      const headerTopBeforeScroll = headerLayout.title.top;
      const closeTopBeforeScroll = headerLayout.close.top;
      await page.screenshot({ path: path.join(outputDirectory, `workout-title-${titleCase.name}-${size}.png`) });
      const scrollResult = await page.evaluate(() => {
        const body = document.querySelector<HTMLElement>('.strength-guided-dialog .strength-dialog-body')!;
        body.scrollTop = body.scrollHeight;
        const title = document.querySelector<HTMLElement>('.money-goal-dialog__surface > h2')!.getBoundingClientRect();
        const close = document.querySelector<HTMLElement>('.strength-guided-dialog .money-goal-dialog__close')!.getBoundingClientRect();
        return { scrollTop: body.scrollTop, titleTop: title.top, closeTop: close.top };
      });
      assert.ok(Math.abs(scrollResult.titleTop - headerTopBeforeScroll) < 1, `${size}/${titleCase.name} title stays pinned`);
      assert.ok(Math.abs(scrollResult.closeTop - closeTopBeforeScroll) < 1, `${size}/${titleCase.name} close stays pinned`);
      results.push({ size, state: `workout-title-${titleCase.name}`, ...headerLayout, scrollResult });
      await context.close();
    }
  }

  console.log(JSON.stringify({ viewport, screenshots: outputDirectory, results }, null, 2));
} finally {
  await browser.close();
  server.kill('SIGTERM');
}
