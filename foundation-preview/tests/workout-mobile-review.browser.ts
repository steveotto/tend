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
const states = ['ordinary', 'autofill', 'next', 'superset', 'finish', 'finish-transition', 'warmup', 'paused', 'review'] as const;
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
      if (state === 'review') {
        await page.getByRole('button', { name: /\d+ of \d+/ }).click();
        await page.getByRole('menuitem', { name: 'Finish & review' }).click();
        await page.getByRole('dialog', { name: 'Finish & review' }).waitFor();
        assert.equal(await page.getByRole('heading', { name: 'Session summary' }).count(), 1);
        assert.equal(await page.locator('.strength-guided__review-date-row').getAttribute('aria-expanded'), 'false');
        await page.locator('.strength-guided__review-date-row').click();
        assert.equal(await page.locator('.strength-guided__review-date-row').getAttribute('aria-expanded'), 'true');
        assert.equal(await page.getByLabel('Workout date').inputValue(), '2026-12-10');
        await page.locator('.strength-guided__review-date-row').click();
        const overflow = await page.evaluate(() => {
          const cards = [...document.querySelectorAll('.strength-exercise-results')];
          return cards.some(card => card.scrollWidth > card.clientWidth);
        });
        assert.equal(overflow, false);
        await page.screenshot({ path: path.join(outputDirectory, `review-${size}.png`) });
        await page.setViewportSize({ width: 390, height: 520 });
        await page.screenshot({ path: path.join(outputDirectory, `review-${size}-short.png`) });
        await page.setViewportSize({ width: 390, height: 844 });
      }
      if (state !== 'review') {
        await page.locator('.strength-guided__exercise-heading').waitFor();
      }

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
        const reviewTitleStyle = await page.getByRole('heading', { name: 'Finish & review' }).evaluate(element => {
          const style = getComputedStyle(element);
          return { color: style.color, backgroundColor: style.backgroundColor };
        });
        assert.notEqual(reviewTitleStyle.backgroundColor, 'rgb(28, 88, 68)', 'Finish & review keeps its existing title styling');
        assert.equal(await page.getByLabel('Workout date').count(), 0);
        await page.locator('.strength-guided__review-date-row').click();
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
        const scrollRegion = document.querySelector<HTMLElement>('.strength-guided-dialog .money-goal-dialog__scroll-region');
        const body = document.querySelector<HTMLElement>('.strength-guided-dialog .strength-dialog-body');
        const controls = [
          '.money-goal-dialog__persistent-header h2',
          '.strength-guided__header-menu-trigger',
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
          title: bounds('.money-goal-dialog__persistent-header h2'),
          headerAction: bounds('.strength-guided__header-menu-trigger'),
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
          titleFontSize: (() => {
            const title = document.querySelector<HTMLElement>('.strength-guided__exercise h3');
            return title ? getComputedStyle(title).fontSize : null;
          })(),
          workoutTitleFontSize: (() => {
            const title = document.querySelector<HTMLElement>('.money-goal-dialog__persistent-header h2');
            return title ? getComputedStyle(title).fontSize : null;
          })(),
          workoutTitleStyle: (() => {
            const header = document.querySelector<HTMLElement>('.money-goal-dialog__persistent-header');
            const title = document.querySelector<HTMLElement>('.money-goal-dialog__persistent-header h2');
            const action = document.querySelector<HTMLElement>('.strength-guided__header-menu-trigger');
            if (!title || !header) return null;
            const style = getComputedStyle(title);
            const headerStyle = getComputedStyle(header);
            return {
              color: style.color,
              backgroundColor: headerStyle.backgroundColor,
              borderRadius: headerStyle.borderRadius,
              actionColor: action ? getComputedStyle(action).color : null,
              actionPosition: action ? getComputedStyle(action).position : null,
              actionInHeader: Boolean(action && header.contains(action))
            };
          })(),
          exerciseTitleLayout: (() => {
            const title = document.querySelector<HTMLElement>('.strength-guided__exercise h3');
            const info = document.querySelector<HTMLElement>('.strength-guided__exercise-details-trigger');
            const heading = document.querySelector<HTMLElement>('.strength-guided__exercise-title-row');
            const workoutTitle = document.querySelector<HTMLElement>('.money-goal-dialog__persistent-header h2');
            if (!title || !info || !heading || !workoutTitle) return null;
            const range = document.createRange();
            range.selectNodeContents(title);
            const workoutRange = document.createRange();
            workoutRange.selectNodeContents(workoutTitle);
            return {
              title: bounds('.strength-guided__exercise h3'),
              info: bounds('.strength-guided__exercise-details-trigger'),
              heading: bounds('.strength-guided__exercise-title-row'),
              workoutTextLeft: workoutRange.getBoundingClientRect().left,
              exerciseTextLeft: range.getBoundingClientRect().left,
              headerInlinePadding: Number.parseFloat(getComputedStyle(workoutTitle).paddingLeft),
              exerciseTitleIndent: Number.parseFloat(getComputedStyle(heading).marginInlineStart),
              documentWidth: document.documentElement.scrollWidth,
              viewportWidth: document.documentElement.clientWidth,
              textRects: Array.from(range.getClientRects()).map(rect => ({
                top: rect.top,
                bottom: rect.bottom,
                left: rect.left,
                right: rect.right
              }))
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
          scrollRegionScrolls: Boolean(scrollRegion && scrollRegion.scrollHeight > scrollRegion.clientHeight + 1),
          scrollRegion: scrollRegion ? {
            top: scrollRegion.getBoundingClientRect().top,
            bottom: scrollRegion.getBoundingClientRect().bottom,
            clientHeight: scrollRegion.clientHeight,
            scrollHeight: scrollRegion.scrollHeight,
            scrollTop: scrollRegion.scrollTop,
            overflowY: getComputedStyle(scrollRegion).overflowY
          } : null,
          dialogFitsViewport: Boolean(dialogElement && dialogElement.getBoundingClientRect().height <= innerHeight + 1),
          headerClearance: (() => {
            const header = document.querySelector<HTMLElement>('.money-goal-dialog__persistent-header');
            const body = document.querySelector<HTMLElement>('.strength-guided-dialog .strength-dialog-body');
            return header && body ? body.getBoundingClientRect().top - header.getBoundingClientRect().bottom : null;
          })()
        };
      });

      assert.deepEqual(metrics.viewport, viewport, `${size}/${state} actual phone viewport`);
      assert.ok(metrics.dialogFitsViewport, `${size}/${state} dialog stays within the viewport`);
      if (state !== 'review') {
        assert.ok(metrics.title && metrics.headerAction, `${size}/${state} title and navigation control stay visible`);
        assert.deepEqual(metrics.workoutTitleStyle, {
          color: 'rgb(255, 255, 255)',
          backgroundColor: 'rgb(28, 88, 68)',
          borderRadius: `${12 * (size === 'small' ? 1 : size === 'medium' ? 1.125 : 1.25)}px`,
          actionColor: 'rgb(255, 255, 255)',
          actionPosition: 'static',
          actionInHeader: true
        }, `${size}/${state} active title uses the forest header treatment`);
        assert.equal(metrics.titleFontSize, metrics.workoutTitleFontSize,
          `${size}/${state} exercise and workout titles use the same scalable font size`);
      } else {
        assert.ok(metrics.dialog, `${size}/${state} review dialog is rendered`);
        assert.equal(await page.getByRole('heading', { name: 'Finish & review' }).count(), 1);
      }
      if (state === 'ordinary') {
        const exerciseTitleLayout = metrics.exerciseTitleLayout;
        assert.ok(exerciseTitleLayout, `${size} exercise title controls are measurable`);
        assert.ok(exerciseTitleLayout.textRects.length > 1, `${size} long exercise title wraps naturally`);
        assert.ok(exerciseTitleLayout.textRects.every(rect =>
          rect.left >= exerciseTitleLayout.title!.left
          && rect.right <= exerciseTitleLayout.title!.right
        ), `${size} exercise title text stays within its title box`);
        assert.equal(exerciseTitleLayout.textRects.some(rect =>
          rect.right > exerciseTitleLayout.info!.left
          && rect.left < exerciseTitleLayout.info!.right
          && rect.bottom > exerciseTitleLayout.info!.top
          && rect.top < exerciseTitleLayout.info!.bottom
        ), false, `${size} long exercise title does not overlap its details button`);
        assert.ok(exerciseTitleLayout.title!.bottom <= exerciseTitleLayout.heading!.bottom,
          `${size} exercise heading contains the wrapped title`);
        assert.ok(Math.abs(exerciseTitleLayout.exerciseTextLeft - exerciseTitleLayout.workoutTextLeft) <= 1,
          `${size} exercise title aligns with workout-title text`);
        assert.equal(exerciseTitleLayout.exerciseTitleIndent, exerciseTitleLayout.headerInlinePadding,
          `${size} exercise title reuses the header's scalable horizontal padding`);
        assert.ok(exerciseTitleLayout.documentWidth <= exerciseTitleLayout.viewportWidth,
          `${size} long exercise title causes no horizontal overflow`);
      }
      if (state !== 'review') {
        assert.ok(metrics.headerClearance !== null && metrics.headerClearance >= 0 && metrics.headerClearance <= 20,
          `${size}/${state} content follows the header without a reserved gap`);
        assert.ok(metrics.safetyGap === null || metrics.safetyGap >= 30, `${size}/${state} preserves a distinct input/action gap: ${metrics.safetyGap}px`);
        assert.ok(await page.getByRole('button', { name: 'Notes' }).count(), `${size}/${state} Notes access remains present`);
        assert.ok(metrics.controlsVisible.every(control => control.bounds?.visible), `${size}/${state} controls have measurable visible bounds`);
      } else {
        assert.ok(await page.getByRole('button', { name: 'Return to workout' }).count(), `${size}/${state} return action remains visible`);
        assert.ok(await page.getByRole('button', { name: 'Finish & save' }).count(), `${size}/${state} save action remains visible`);
      }
      if (state === 'ordinary') {
        assert.ok(metrics.logSet?.visible, `${size} Log set remains visible`);
      }
      if (state === 'next') {
        assert.ok(metrics.upNextAlignment && metrics.actions
          && metrics.upNextAlignment.rowWidth >= metrics.actions.width * 0.9);
        assert.equal(metrics.upNextAlignment?.textAlign, 'right');
      }
      if (['small', 'medium'].includes(size) && ['ordinary', 'superset', 'finish', 'finish-transition'].includes(state)) {
        const overflow = metrics.scrollRegion!.scrollHeight - metrics.scrollRegion!.clientHeight;
        assert.ok(overflow <= 3, `390×844 ${state} state has no meaningful overflow at ${size} text: ${JSON.stringify(metrics.scrollRegion)}`);
        assert.ok(metrics.actions!.bottom <= metrics.scrollRegion!.bottom + 3,
          `390×844 ${state} action controls are not clipped at ${size} text`);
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
      if (metrics.scrollRegionScrolls) {
        const flowingHeader = await page.evaluate(() => {
          const region = document.querySelector<HTMLElement>('.strength-guided-dialog .money-goal-dialog__scroll-region')!;
          region.scrollTop = region.scrollHeight;
          const title = document.querySelector<HTMLElement>('.money-goal-dialog__persistent-header h2')!.getBoundingClientRect();
          const action = document.querySelector<HTMLElement>('.strength-guided__header-menu-trigger')!.getBoundingClientRect();
          const notes = document.querySelector<HTMLElement>('.strength-guided__notes-button')!.getBoundingClientRect();
          const bounds = region.getBoundingClientRect();
          return {
            titleTop: title.top,
            actionTop: action.top,
            notesTop: notes.top,
            notesBottom: notes.bottom,
            scrollTop: region.scrollTop,
            regionTop: bounds.top,
            regionBottom: bounds.bottom
          };
        });
        assert.ok(flowingHeader.scrollTop > 0, `${size}/${state} content scrolls when necessary`);
        assert.ok(Math.abs(metrics.title!.top - flowingHeader.titleTop - flowingHeader.scrollTop) < 1,
          `${size}/${state} title moves by the content scroll amount`);
        assert.ok(Math.abs(metrics.headerAction!.top - flowingHeader.actionTop - flowingHeader.scrollTop) < 1,
          `${size}/${state} navigation control moves by the same scroll amount`);
        assert.ok(flowingHeader.notesTop >= flowingHeader.regionTop && flowingHeader.notesBottom <= flowingHeader.regionBottom + 1,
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
      const headerAction = page.getByRole('button', { name: '1 of 1' });
      await title.waitFor();
      await headerAction.waitFor();
      assert.equal(await title.count(), 1, `${size}/${titleCase.name} workout name remains fully accessible`);
      const headerLayout = await page.evaluate(() => {
        const header = document.querySelector<HTMLElement>('.money-goal-dialog__persistent-header')!;
        const title = document.querySelector<HTMLElement>('.money-goal-dialog__persistent-header h2')!;
        const action = document.querySelector<HTMLElement>('.strength-guided__header-menu-trigger')!;
        const scrollRegion = document.querySelector<HTMLElement>('.strength-guided-dialog .money-goal-dialog__scroll-region')!;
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
        const actionRect = action.getBoundingClientRect();
        return {
          title: {
            top: titleRect.top,
            bottom: titleRect.bottom,
            left: titleRect.left,
            right: titleRect.right
          },
          action: { top: actionRect.top, bottom: actionRect.bottom, left: actionRect.left, right: actionRect.right },
          textRects,
          headerTop: header.getBoundingClientRect().top,
          headerBottom: header.getBoundingClientRect().bottom,
          exerciseTop: exercise.getBoundingClientRect().top,
          bodyTop: body.getBoundingClientRect().top,
          scrollRegionScrollHeight: scrollRegion.scrollHeight,
          scrollRegionClientHeight: scrollRegion.clientHeight,
          actionPosition: getComputedStyle(action).position,
          actionColor: getComputedStyle(action).color,
          titleStyle: {
            color: getComputedStyle(title).color,
            backgroundColor: getComputedStyle(header).backgroundColor,
            borderRadius: getComputedStyle(header).borderRadius
          }
        };
      });
      assert.equal(headerLayout.titleStyle.backgroundColor, 'rgb(28, 88, 68)');
      assert.equal(headerLayout.titleStyle.color, 'rgb(255, 255, 255)');
      assert.notEqual(headerLayout.titleStyle.borderRadius, '0px');
      assert.equal(headerLayout.actionPosition, 'static', `${size}/${titleCase.name} navigation control remains in header flow`);
      assert.equal(headerLayout.actionColor, 'rgb(255, 255, 255)');
      assert.ok(headerLayout.exerciseTop >= headerLayout.title.bottom, `${size}/${titleCase.name} exercise content clears the header`);
      assert.ok(headerLayout.bodyTop >= headerLayout.headerBottom, `${size}/${titleCase.name} content follows the complete header`);
      assert.ok(headerLayout.bodyTop - headerLayout.headerBottom <= 20, `${size}/${titleCase.name} has no reserved header spacer`);
      assert.ok(headerLayout.textRects.every(textRect =>
        textRect.left >= headerLayout.title.left
        && textRect.right <= headerLayout.title.right
      ), `${size}/${titleCase.name} title text stays within its header box`);
      assert.equal(headerLayout.textRects.some(textRect =>
        textRect.right > headerLayout.action.left
        && textRect.left < headerLayout.action.right
        && textRect.bottom > headerLayout.action.top
        && textRect.top < headerLayout.action.bottom
      ), false, `${size}/${titleCase.name} title text does not overlap the navigation control`);
      if (titleCase.name === 'long') {
        assert.ok(headerLayout.textRects.length > 1, `${size} long workout title wraps onto multiple lines`);
      }

      const headerTopBeforeScroll = headerLayout.title.top;
      const actionTopBeforeScroll = headerLayout.action.top;
      await page.screenshot({ path: path.join(outputDirectory, `workout-title-${titleCase.name}-${size}.png`) });
      const scrollResult = await page.evaluate(() => {
        const region = document.querySelector<HTMLElement>('.strength-guided-dialog .money-goal-dialog__scroll-region')!;
        region.scrollTop = region.scrollHeight;
        const title = document.querySelector<HTMLElement>('.money-goal-dialog__persistent-header h2')!.getBoundingClientRect();
        const action = document.querySelector<HTMLElement>('.strength-guided__header-menu-trigger')!.getBoundingClientRect();
        return { scrollTop: region.scrollTop, titleTop: title.top, actionTop: action.top };
      });
      if (scrollResult.scrollTop > 0) {
        assert.ok(scrollResult.titleTop < headerTopBeforeScroll, `${size}/${titleCase.name} title scrolls with the page`);
        assert.ok(scrollResult.actionTop < actionTopBeforeScroll, `${size}/${titleCase.name} navigation control scrolls with the title`);
      }
      results.push({ size, state: `workout-title-${titleCase.name}`, ...headerLayout, scrollResult });
      await context.close();
    }
  }

  for (const size of sizes) {
    const context = await browser.newContext({ viewport, deviceScaleFactor: 1 });
    const page = await context.newPage();
    await page.route('**/*', route =>
      new URL(route.request().url()).origin === baseUrl ? route.continue() : route.abort()
    );
    await page.goto(`${baseUrl}/tests/workout-mobile-review.html?size=${size}&state=ordinary&exercise-name=short`);
    await page.getByRole('heading', { name: 'Bench Press' }).waitFor();
    const layout = await page.evaluate(() => {
      const workoutTitle = document.querySelector<HTMLElement>('.money-goal-dialog__persistent-header h2')!;
      const exerciseTitle = document.querySelector<HTMLElement>('.strength-guided__exercise h3')!;
      const titleRow = document.querySelector<HTMLElement>('.strength-guided__exercise-title-row')!;
      const info = document.querySelector<HTMLElement>('.strength-guided__exercise-details-trigger')!;
      const workoutRange = document.createRange();
      const exerciseRange = document.createRange();
      workoutRange.selectNodeContents(workoutTitle);
      exerciseRange.selectNodeContents(exerciseTitle);
      return {
        workoutTextLeft: workoutRange.getBoundingClientRect().left,
        exerciseTextLeft: exerciseRange.getBoundingClientRect().left,
        headerInlinePadding: Number.parseFloat(getComputedStyle(workoutTitle).paddingLeft),
        exerciseTitleIndent: Number.parseFloat(getComputedStyle(titleRow).marginInlineStart),
        infoRight: info.getBoundingClientRect().right,
        viewportWidth: document.documentElement.clientWidth,
        documentWidth: document.documentElement.scrollWidth
      };
    });
    assert.ok(Math.abs(layout.exerciseTextLeft - layout.workoutTextLeft) <= 1,
      `${size} short exercise title aligns with workout-title text`);
    assert.equal(layout.exerciseTitleIndent, layout.headerInlinePadding,
      `${size} short exercise title uses the header's scalable horizontal padding`);
    assert.ok(layout.infoRight <= layout.viewportWidth && layout.documentWidth <= layout.viewportWidth,
      `${size} short exercise title and details button fit without horizontal overflow`);
    await page.screenshot({ path: path.join(outputDirectory, `exercise-title-short-${size}.png`) });
    results.push({ size, state: 'exercise-title-short', ...layout });
    await context.close();
  }

  for (const size of sizes) {
    const scrollViewport = { width: 390, height: 520 };
    const context = await browser.newContext({ viewport: scrollViewport, deviceScaleFactor: 1 });
    const page = await context.newPage();
    await page.route('**/*', route =>
      new URL(route.request().url()).origin === baseUrl ? route.continue() : route.abort()
    );
    await page.goto(`${baseUrl}/tests/workout-mobile-review.html?size=${size}&state=ordinary&workout-name=long`);
    const flowResult = await page.evaluate(() => {
      const region = document.querySelector<HTMLElement>('.strength-guided-dialog .money-goal-dialog__scroll-region')!;
      const title = document.querySelector<HTMLElement>('.money-goal-dialog__persistent-header h2')!;
      const action = document.querySelector<HTMLElement>('.strength-guided__header-menu-trigger')!;
      const exercise = document.querySelector<HTMLElement>('.strength-guided__exercise-heading')!;
      const regionBounds = region.getBoundingClientRect();
      const initialTitleBottom = title.getBoundingClientRect().bottom;
      const initialExerciseTop = exercise.getBoundingClientRect().top;
      region.scrollTop = Math.min(
        region.scrollHeight - region.clientHeight,
        initialTitleBottom - regionBounds.top + 1
      );
      return {
        scrollTop: region.scrollTop,
        regionTop: regionBounds.top,
        titleBottom: title.getBoundingClientRect().bottom,
        actionBottom: action.getBoundingClientRect().bottom,
        exerciseTop: exercise.getBoundingClientRect().top,
        initialExerciseTop
      };
    });
    assert.ok(flowResult.scrollTop > 0, `${size} text scrolls the active workout at ${scrollViewport.width}×${scrollViewport.height}`);
    assert.ok(flowResult.titleBottom <= flowResult.regionTop + 1, `${size} workout title leaves the viewport naturally`);
    assert.ok(flowResult.actionBottom <= flowResult.regionTop + 1, `${size} navigation control leaves with the title`);
    assert.ok(Math.abs(flowResult.initialExerciseTop - flowResult.exerciseTop - flowResult.scrollTop) < 1,
      `${size} exercise content scrolls without a reserved header offset`);
    await context.close();
  }

  console.log(JSON.stringify({ viewport, screenshots: outputDirectory, results }, null, 2));
} finally {
  await browser.close();
  server.kill('SIGTERM');
}
