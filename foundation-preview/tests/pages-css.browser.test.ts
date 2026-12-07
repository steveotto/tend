import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import type { Browser, Locator, Page } from 'playwright';
import {
  createEmptyPreviewData,
  createPreviewEnvelope,
  createSamplePreviewData,
  parsePreviewBackup
} from '../src/domain/preview-state.ts';
import { localDateString } from '../src/domain/money-goals.ts';
import type { CategoryId } from '../src/domain/preview-data.ts';
import { localDateTimeInZone } from '../src/domain/rhythm-completion.ts';
import { addCalendarDays } from '../src/domain/rhythm-occurrences.ts';
import { createRhythmSeason } from '../src/domain/rhythm-seasons.ts';
import type { RhythmSchedule } from '../src/domain/rhythm-schedule.ts';
import {
  PREVIEW_ACCOUNT_STORAGE_PREFIX,
  PREVIEW_STORAGE_KEY
} from '../src/storage/preview-storage.ts';

const previewDirectory = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const viteCli = path.resolve(previewDirectory, 'node_modules/vite/bin/vite.js');

async function run(command: string, args: string[], options: { cwd: string; env?: NodeJS.ProcessEnv }) {
  await new Promise<void>((resolve, reject) => {
    const child = spawn(command, args, { ...options, stdio: 'inherit' });
    child.once('error', reject);
    child.once('exit', code => {
      if (code === 0) resolve();
      else reject(new Error(`${command} exited with code ${code ?? 'unknown'}`));
    });
  });
}

async function availablePort(): Promise<number> {
  const server = net.createServer();
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Could not allocate a browser-test port.');
  await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  return address.port;
}

async function waitForPreview(url: string, server: ReturnType<typeof spawn>): Promise<void> {
  for (let attempt = 0; attempt < 80; attempt += 1) {
    if (server.exitCode !== null) throw new Error(`Vite preview exited early with code ${server.exitCode}.`);
    try {
      const response = await fetch(url);
      if (response.ok) return;
    } catch {
      await delay(250);
    }
  }
  throw new Error(`Vite preview did not become available at ${url}.`);
}

async function verifyClassicSparkPalette(browser: Browser): Promise<void> {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  try {
    const [tokens, styles] = await Promise.all([
      readFile(path.resolve(previewDirectory, '..', 'brand/tend-tokens.css'), 'utf8'),
      readFile(path.resolve(previewDirectory, '..', 'tend.css'), 'utf8')
    ]);
    await page.setContent(`
      <article class="spark-card">
        <div class="pi-main">
          <div class="plan-item-copy">
            <div class="plan-item-heading">
              <span class="spark-card__title-line"><span class="tend-type-title">Beach Dinner</span></span>
              <span class="spark-card__title-edit">
                <button id="classic-spark-edit" type="button" aria-label="Edit Beach Dinner"><svg></svg></button>
              </span>
            </div>
            <div class="plan-item-description">in Punta Cana</div>
            <div class="plan-item-meta-people">
              <span class="prayer-person"><span class="avatar init">AB</span>Avery Brooks</span>
            </div>
            <div class="plan-item-action"><button id="classic-spark-do-it" class="btn sparkbtn">Do it</button></div>
          </div>
        </div>
        <div class="dashboard-spark-footer">
          <span class="spark-card__meta-item"><svg class="plan-detail-icon"></svg>Someday</span>
        </div>
      </article>
    `);
    await page.addStyleTag({ content: tokens });
    await page.addStyleTag({ content: styles });
    await page.addStyleTag({ content: '.spark-card .plan-item-action>.btn { transition: none !important; }' });
    const colors = await page.locator('.spark-card').evaluate(card => {
      const style = (selector: string) => {
        const element = card.querySelector<HTMLElement>(selector);
        if (!element) throw new Error(`Classic Spark fixture is missing ${selector}.`);
        return getComputedStyle(element);
      };
      return {
        surface: getComputedStyle(card).backgroundColor,
        border: getComputedStyle(card).borderTopColor,
        title: style('.tend-type-title').color,
        description: style('.plan-item-description').color,
        badgeSurface: style('.prayer-person').backgroundColor,
        badgeBorder: style('.prayer-person').borderTopColor,
        avatarSurface: style('.avatar.init').backgroundColor,
        avatarText: style('.avatar.init').color,
        actionSurface: style('.sparkbtn').backgroundColor,
        actionText: style('.sparkbtn').color,
        footerText: style('.dashboard-spark-footer').color
      };
    });
    assert.deepEqual(colors, {
      surface: 'rgb(254, 251, 230)',
      border: 'rgb(230, 228, 164)',
      title: 'rgb(32, 39, 35)',
      description: 'rgb(79, 78, 20)',
      badgeSurface: 'rgb(255, 255, 255)',
      badgeBorder: 'rgb(230, 228, 164)',
      avatarSurface: 'rgb(229, 242, 235)',
      avatarText: 'rgb(36, 107, 82)',
      actionSurface: 'rgb(36, 107, 82)',
      actionText: 'rgb(255, 255, 255)',
      footerText: 'rgb(79, 78, 20)'
    });
    const action = page.locator('#classic-spark-do-it');
    await action.hover();
    assert.equal(await action.evaluate(button => getComputedStyle(button).backgroundColor), 'rgb(28, 88, 68)');
    const bounds = await action.boundingBox();
    assert.ok(bounds);
    await page.mouse.move(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
    await page.mouse.down();
    assert.equal(await action.evaluate(button => getComputedStyle(button).backgroundColor), 'rgb(28, 88, 68)');
    await page.mouse.up();
    await page.locator('#classic-spark-edit').focus();
    await page.keyboard.press('Tab');
    const focus = await action.evaluate(button => ({
      visible: button.matches(':focus-visible'),
      outlineColor: getComputedStyle(button).outlineColor
    }));
    assert.deepEqual(focus, { visible: true, outlineColor: 'rgb(36, 107, 82)' });
  } finally {
    await page.close();
  }
}

async function verifyRhythmConnectionCheckboxPalette(browser: Browser): Promise<void> {
  const [tokens, styles] = await Promise.all([
    readFile(path.resolve(previewDirectory, 'public/brand/tend-tokens.css'), 'utf8'),
    readFile(path.resolve(previewDirectory, 'src/styles.css'), 'utf8')
  ]);
  for (const viewportWidth of [375, 390, 430]) {
    const page = await browser.newPage({ viewport: { width: viewportWidth, height: 844 } });
    try {
      await page.setContent(`
        <div class="rhythm-editor__association">
          <label class="rhythm-editor__association-checkbox">
            <input type="checkbox" checked>
            <span>
              <strong>Also log a connection</strong>
              <small>When you Tend this Rhythm, record a connection with the people selected.</small>
            </span>
          </label>
        </div>
      `);
      await page.addStyleTag({ content: tokens });
      await page.addStyleTag({ content: styles });

      const unchecked = page.locator('.rhythm-editor__association-checkbox input');
      const row = page.locator('.rhythm-editor__association-checkbox');
      const checkedState = await unchecked.evaluate(input => {
        const label = input.closest('label')!;
        const style = getComputedStyle(input);
        const labelStyle = getComputedStyle(label);
        return {
          checked: (input as HTMLInputElement).checked,
          accentColor: style.accentColor,
          width: style.width,
          height: style.height,
          rowBackground: labelStyle.backgroundColor,
          rowBorder: labelStyle.borderTopColor
        };
      });
      assert.equal(checkedState.checked, true);
      assert.equal(checkedState.accentColor, 'rgb(112, 73, 173)');
      assert.equal(checkedState.width, '18px');
      assert.equal(checkedState.height, '18px');
      assert.equal(checkedState.rowBackground, 'rgb(255, 255, 255)');
      assert.equal(checkedState.rowBorder, 'rgb(220, 228, 222)');

      await unchecked.uncheck();
      assert.equal(await unchecked.isChecked(), false);
      assert.equal(await unchecked.evaluate(input => getComputedStyle(input).accentColor),
        'rgb(112, 73, 173)');

      await page.keyboard.press('Tab');
      await unchecked.focus();
      await page.keyboard.press('Tab');
      await page.keyboard.press('Shift+Tab');
      const focus = await unchecked.evaluate(input => {
        const style = getComputedStyle(input);
        return {
          active: document.activeElement === input,
          visible: input.matches(':focus-visible'),
          outlineStyle: style.outlineStyle,
          outlineWidth: style.outlineWidth,
          outlineColor: style.outlineColor
        };
      });
      assert.equal(focus.active, true);
      assert.equal(focus.visible, true);
      assert.equal(focus.outlineStyle, 'solid');
      assert.equal(focus.outlineWidth, '3px');
      assert.equal(focus.outlineColor, 'rgb(112, 73, 173)');

      const layout = await row.evaluate(label => {
        const rect = label.getBoundingClientRect();
        return {
          viewportWidth: document.documentElement.clientWidth,
          documentWidth: document.documentElement.scrollWidth,
          left: rect.left,
          right: rect.right
        };
      });
      assert.equal(layout.viewportWidth, viewportWidth);
      assert.equal(layout.documentWidth, viewportWidth);
      assert.ok(layout.left >= 0 && layout.right <= viewportWidth);
    } finally {
      await page.close();
    }
  }
}

async function verifyAheadResponsiveLayout(
  browser: Browser,
  baseUrl: string,
  previewData: ReturnType<typeof createSamplePreviewData>,
  storageKey: string,
  currentDate: string
): Promise<void> {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await context.addInitScript(({ key, value }) => {
    const session = {
      user: { id: 'c0000000-0000-4000-8000-000000000003', email: 'browser-test@example.test' }
    };
    window.localStorage.setItem(key, value);
    Object.assign(window, {
      supabase: {
        createClient: () => ({
          auth: {
            onAuthStateChange(callback: (event: string, value: typeof session) => void) {
              callback('INITIAL_SESSION', session);
              return { data: { subscription: { unsubscribe() {} } } };
            },
            async signInWithPassword() { return { error: null, data: { session } }; },
            async resetPasswordForEmail() { return { error: null }; },
            async updateUser() { return { error: null }; },
            async signOut() { return { error: null }; }
          }


        })
      }
    });
  }, {
    key: storageKey,
    value: JSON.stringify(createPreviewEnvelope(previewData))
  });
  const page = await context.newPage();
  try {
    await page.clock.install({ time: new Date(`${currentDate}T12:00:00.000Z`) });
    await page.route('https://cdn.jsdelivr.net/**', route => route.abort());
    await page.route('https://fonts.googleapis.com/**', route => route.abort());
    await page.route('https://fonts.gstatic.com/**', route => route.abort());
    await page.goto(`${baseUrl}/app-preview.html?identity=dashboard`);
    await page.locator('.home-dashboard').waitFor();
    await page.getByRole('button', { name: 'Survey', exact: true }).click();
    await page.getByRole('tab', { name: 'Ahead' }).click();
    await page.locator('.ahead-view').waitFor();
    const planningSection = page.getByRole('region', { name: /Coming up · Time to plan/ });
    const planningItem = planningSection.locator('.ahead-view__item').filter({
      hasText: 'Double Date with Hannah & Lucas'
    });
    await planningItem.waitFor();

    for (const textSize of ['small', 'medium', 'large'] as const) {
      await setPreviewTextSize(page, textSize);
      for (const { width, height } of [
        { width: 320, height: 800 },
        { width: 375, height: 812 },
        { width: 390, height: 844 },
        { width: 430, height: 900 },
        { width: 844, height: 390 },
        { width: 1280, height: 800 }
      ]) {
        await page.setViewportSize({ width, height });
        const layout = await page.evaluate(titleText => {
          const view = document.querySelector<HTMLElement>('.ahead-view');
          const rows = [...(view?.querySelectorAll<HTMLElement>('.ahead-view__item') ?? [])];
          const row = rows.find(item => item.textContent?.includes(titleText));
          const card = row?.querySelector<HTMLElement>('.rhythm-card--planning');
          const title = card?.querySelector<HTMLElement>('.rhythm-card__planning-details');
          const header = card?.querySelector<HTMLElement>('.rhythm-card__planning-header');
          const star = card?.querySelector<HTMLElement>('.ahead-view__priority-action');
          const metadata = card?.querySelector<HTMLElement>('.today-rhythm-details__association-metadata-row');
          const footer = card?.querySelector<HTMLElement>('.rhythm-card__planning-footer');
          const routineRow = [...(view?.querySelectorAll<HTMLElement>('.rhythm-card--planning') ?? [])]
            .find(item => item.textContent?.includes('A compact daily routine for responsive layout'));
          const routineDisclosure = routineRow?.querySelector<HTMLElement>('.ahead-view__date-disclosure');
          const routineStar = routineRow?.querySelector<HTMLElement>('.ahead-view__priority-action');
          const prayerCard = [...(view?.querySelectorAll<HTMLElement>('.person-prayer-card') ?? [])]
            .find(item => item.textContent?.includes('Bedtime Prayer'));
          const prayerFooter = prayerCard?.querySelector<HTMLElement>('.rhythm-card__planning-footer');
          const prayerTitle = prayerCard?.querySelector<HTMLElement>('.person-prayer-card__planning-title');
          if (!view || !row || !card || !title || !header || !star || !metadata || !footer) {
            throw new Error('Ahead responsive fixture is missing the long planning card, metadata, footer, or priority star.');
          }
          if (!routineRow || !routineDisclosure || !routineStar) {
            throw new Error(`Ahead responsive fixture is missing the multi-date Rhythm disclosure or star: ${
              JSON.stringify({
                routineRow: Boolean(routineRow),
                routineDisclosure: Boolean(routineDisclosure),
                routineStar: Boolean(routineStar),
                currentDate: view?.getAttribute('data-current-date')
              })
            }`);
          }
          if (!prayerCard || !prayerFooter || !prayerTitle) {
            throw new Error('Ahead responsive fixture is missing the purple Prayer planning card or full-width footer.');
          }
          const rect = (element: Element) => element.getBoundingClientRect();
          const bounds = {
            row: rect(row),
            card: rect(card),
            header: rect(header),
            title: rect(title),
            star: rect(star),
            metadata: rect(metadata),
            footer: rect(footer),
            prayerCard: rect(prayerCard),
            prayerTitle: rect(prayerTitle),
            prayerFooter: rect(prayerFooter),
            routine: rect(routineRow),
            routineDisclosure: rect(routineDisclosure)
          };
          const cardStyle = getComputedStyle(card);
          const innerWidth = card.clientWidth
            - Number.parseFloat(cardStyle.paddingLeft)
            - Number.parseFloat(cardStyle.paddingRight);
          const titleRange = document.createRange();
          const titleTextNode = title.querySelector('[role="heading"]')?.firstChild;
          if (!titleTextNode) throw new Error('Ahead long title has no rendered text.');
          titleRange.selectNodeContents(titleTextNode);
          const titleLines = new Set([...titleRange.getClientRects()].map(line => Math.round(line.top))).size;
          const titleStarOverlap = bounds.title.left < bounds.star.right
            && bounds.title.right > bounds.star.left
            && bounds.title.top < bounds.star.bottom
            && bounds.title.bottom > bounds.star.top;
          const routineTitle = routineRow.querySelector<HTMLElement>('.rhythm-card__planning-details');
          const routineTitleBounds = routineTitle ? rect(routineTitle) : null;
          if (!routineTitleBounds) throw new Error('Daily routine row has no Rhythm title.');
          const routineTitleDisclosureOverlap = routineTitleBounds.left < bounds.routineDisclosure.right
            && routineTitleBounds.right > bounds.routineDisclosure.left
            && routineTitleBounds.top < bounds.routineDisclosure.bottom
            && routineTitleBounds.bottom > bounds.routineDisclosure.top;
          const prayerStyle = getComputedStyle(prayerCard);
          const prayerContent = prayerCard.querySelector<HTMLElement>('.person-prayer-card__content');
          const prayerContentWidth = prayerContent?.getBoundingClientRect().width ?? 0;
          return {
            viewportWidth: document.documentElement.clientWidth,
            documentWidth: document.documentElement.scrollWidth,
            textSize: document.querySelector('.tend-app-preview')?.getAttribute('data-text-size'),
            titleFontSize: Number.parseFloat(getComputedStyle(title).fontSize),
            titleLines,
            titleScrolls: title.scrollHeight > title.clientHeight + 1,
            titleWidth: bounds.title.width,
            titleStarOverlap,
            headerFullWidth: bounds.header.width >= innerWidth - 1,
            metadataFullWidth: bounds.metadata.width >= innerWidth - 1,
            metadataBelowHeader: bounds.metadata.top >= bounds.header.bottom,
            metadataHasNoHorizontalOverflow: metadata.scrollWidth <= metadata.clientWidth + 1,
            personLinkCount: metadata.querySelectorAll('.rhythm-person-badge').length,
            categoryIconCount: metadata.querySelectorAll('.rhythm-area-badge').length,
            footerFullWidth: bounds.footer.width >= innerWidth - 1,
            footerBelowMetadata: bounds.footer.top >= bounds.metadata.bottom,
            cardDirectChildrenFullWidth: [...card.children].every(child =>
              Math.abs(rect(child).width - innerWidth) <= 1
            ),
            rowInsideViewport: bounds.row.left >= 0 && bounds.row.right <= document.documentElement.clientWidth,
            starVisible: bounds.star.width >= 44 && bounds.star.height >= 44,
            starActive: star.classList.contains('is-prioritized'),
            routineInsideViewport: bounds.routine.left >= 0 && bounds.routine.right <= document.documentElement.clientWidth,
            routineDisclosureVisible: bounds.routineDisclosure.width >= 44 && bounds.routineDisclosure.height >= 44,
            routineStarInactive: !routineStar.classList.contains('is-prioritized'),
            routineTitleDisclosureOverlap,
            hasDateNight: rows.some(item => item.textContent?.includes('Date Night')),
            hasBedtimePrayerRhythm: rows.some(item => item.textContent?.includes('Bedtime Prayer + Chat')),
            hasPurplePrayer: Boolean(prayerCard),
            prayerDisplay: prayerStyle.display,
            prayerTitleWidth: bounds.prayerTitle.width,
            prayerContentWidth,
            prayerFooterWidth: bounds.prayerFooter.width,
            prayerFooterFullWidth: bounds.prayerFooter.width >= prayerContentWidth - 1
          };
        }, 'Double Date with Hannah & Lucas');
        assert.equal(layout.viewportWidth, width);
        assert.equal(layout.documentWidth, width, `Ahead must not overflow horizontally at ${width}px / ${textSize}.`);
        assert.equal(layout.textSize, textSize);
        assert.ok(layout.titleLines > 0 && layout.titleLines < 8,
          `The long Rhythm title should wrap naturally rather than one character per line at ${width}px / ${textSize}.`);
        assert.ok(layout.titleWidth >= layout.titleFontSize * 5,
          `The title must receive the available header width at ${width}px / ${textSize}.`);
        assert.equal(layout.titleScrolls, false, `The Rhythm title must not be clipped at ${width}px / ${textSize}.`);
        assert.equal(layout.titleStarOverlap, false, `The title and priority star must not overlap at ${width}px / ${textSize}.`);
        assert.equal(layout.headerFullWidth, true);
        assert.equal(layout.metadataFullWidth, true);
        assert.equal(layout.metadataBelowHeader, true);
        assert.equal(layout.metadataHasNoHorizontalOverflow, true);
        assert.ok(layout.personLinkCount > 0);
        assert.ok(layout.categoryIconCount > 0);
        assert.equal(layout.footerFullWidth, true);
        assert.equal(layout.footerBelowMetadata, true);
        assert.equal(layout.cardDirectChildrenFullWidth, true);
        assert.equal(layout.rowInsideViewport, true);
        assert.equal(layout.starVisible, true);
        assert.equal(layout.starActive, true);
        assert.equal(layout.routineInsideViewport, true);
        assert.equal(layout.routineDisclosureVisible, true);
        assert.equal(layout.routineStarInactive, true);
        assert.equal(layout.routineTitleDisclosureOverlap, false);
        assert.equal(layout.hasDateNight, true);
        assert.equal(layout.hasBedtimePrayerRhythm, true);
        assert.equal(layout.hasPurplePrayer, true);
        assert.equal(layout.prayerDisplay, 'block');
        assert.ok(layout.prayerTitleWidth >= layout.prayerContentWidth * 0.8);
        assert.equal(layout.prayerFooterFullWidth, true);
      }
    }
  } finally {
    await context.close();
  }
}

async function verifySurveyReviewResponsiveLayout(
  browser: Browser,
  baseUrl: string,
  previewData: ReturnType<typeof createSamplePreviewData>,
  storageKey: string
): Promise<void> {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await context.addInitScript(({ key, value }) => {
    const session = {
      user: { id: 'c0000000-0000-4000-8000-000000000003', email: 'browser-test@example.test' }
    };
    window.localStorage.setItem(key, value);
    Object.assign(window, {
      supabase: {
        createClient: () => ({
          auth: {
            onAuthStateChange(callback: (event: string, value: typeof session) => void) {
              callback('INITIAL_SESSION', session);
              return { data: { subscription: { unsubscribe() {} } } };
            },
            async signInWithPassword() { return { error: null, data: { session } }; },
            async resetPasswordForEmail() { return { error: null }; },
            async updateUser() { return { error: null }; },
            async signOut() { return { error: null }; }
          }
        })
      }
    });
  }, {
    key: storageKey,
    value: JSON.stringify(createPreviewEnvelope(previewData))
  });
  const page = await context.newPage();
  try {
    await page.route('https://cdn.jsdelivr.net/**', route => route.abort());
    await page.route('https://fonts.googleapis.com/**', route => route.abort());
    await page.route('https://fonts.gstatic.com/**', route => route.abort());
    await page.goto(`${baseUrl}/app-preview.html?identity=dashboard`);
    await page.locator('.home-dashboard').waitFor();
    await page.getByRole('button', { name: 'Survey', exact: true }).click();
    await page.getByRole('tab', { name: 'Review' }).waitFor();
    const reviewTab = page.getByRole('tab', { name: 'Review' });
    const aheadTab = page.getByRole('tab', { name: 'Ahead' });
    await reviewTab.focus();
    await reviewTab.press('ArrowRight');
    assert.equal(await aheadTab.getAttribute('aria-selected'), 'true');
    assert.equal(await aheadTab.evaluate(element => element === document.activeElement), true);
    await aheadTab.press('ArrowLeft');
    assert.equal(await reviewTab.getAttribute('aria-selected'), 'true');
    assert.equal(await reviewTab.evaluate(element => element === document.activeElement), true);
    for (const textSize of ['small', 'medium', 'large'] as const) {
      await setPreviewTextSize(page, textSize);
      for (const viewport of [
        { width: 320, height: 844 },
        { width: 375, height: 812 },
        { width: 390, height: 844 },
        { width: 430, height: 932 },
        { width: 844, height: 390 },
        { width: 1280, height: 900 }
      ]) {
        await page.setViewportSize(viewport);
        await page.evaluate(() => {
          const placeholders = [...document.querySelectorAll<HTMLElement>(
            '.weekly-review__category-grid .weekly-review__delta-placeholder'
          )];
          for (const [index, label] of ['↑ +30 pts', '↓ −4 pts'].entries()) {
            const placeholder = placeholders[index];
            if (!placeholder) continue;
            placeholder.className = `weekly-review__category-delta ${index === 0 ? 'is-up' : 'is-down'}`;
            placeholder.textContent = label;
          }
        });
        const layout = await page.evaluate(() => {
        const view = document.querySelector<HTMLElement>('.weekly-review');
        const grid = view?.querySelector<HTMLElement>('.weekly-review__category-grid');
        const rows = [...(view?.querySelectorAll<HTMLElement>('.weekly-review__period-row') ?? [])];
        const surveyTabs = [...(document.querySelectorAll<HTMLElement>(
          '.survey-view > [role="tablist"] [role="tab"]'
        ) ?? [])];
        if (!view || !grid || rows.length === 0) {
          throw new Error('Review responsive fixture is missing its category grid or Rhythm rows.');
        }
        const boundsWithinViewport = (element: HTMLElement) => {
          const rect = element.getBoundingClientRect();
          return rect.left >= 0 && rect.right <= document.documentElement.clientWidth;
        };
        const metricCards = [...(view?.querySelectorAll<HTMLElement>('.weekly-review__metric') ?? [])];
        const metricLabels = metricCards.map(element => element.querySelector<HTMLElement>('span')?.getBoundingClientRect());
        const categoryScoreColumns = new Map<number, number[]>();
        const categoryScoreWidths: number[] = [];
        for (const card of grid.querySelectorAll<HTMLElement>('.weekly-review__category-card')) {
          const score = card.querySelector<HTMLElement>('.weekly-review__category-score');
          if (!score) continue;
          const cardLeft = Math.round(card.getBoundingClientRect().left);
          const scoreRect = score.getBoundingClientRect();
          categoryScoreColumns.set(cardLeft, [...(categoryScoreColumns.get(cardLeft) ?? []), scoreRect.left]);
          categoryScoreWidths.push(scoreRect.width);
        }
        return {
          viewportWidth: document.documentElement.clientWidth,
          documentWidth: document.documentElement.scrollWidth,
          textSize: document.querySelector('.tend-app-preview')?.getAttribute('data-text-size'),
          gridInsideViewport: boundsWithinViewport(grid),
          surveyTabsShareRow: surveyTabs.length === 2
            && Math.abs(surveyTabs[0]!.getBoundingClientRect().top - surveyTabs[1]!.getBoundingClientRect().top) < 1,
          categoryColumnCount: getComputedStyle(grid).gridTemplateColumns.split(' ').length,
          expectedColumnCount: document.documentElement.clientWidth <= 560 ? 1 : 2,
          categoryCardsInsideViewport: [...grid.querySelectorAll<HTMLElement>('.weekly-review__category-card')]
            .every(boundsWithinViewport),
          categoryScoreColumnsAligned: [...categoryScoreColumns.values()].every(positions =>
            Math.max(...positions) - Math.min(...positions) < 1),
          categoryScoreWidthsMatch: categoryScoreWidths.length > 0
            && Math.max(...categoryScoreWidths) - Math.min(...categoryScoreWidths) < 1,
          categoryDeltasAvoidExpanders: [...grid.querySelectorAll<HTMLElement>('.weekly-review__category-card')]
            .every(card => {
              const delta = card.querySelector<HTMLElement>('.weekly-review__category-delta');
              const expander = card.querySelector<HTMLElement>('.weekly-review__expand-icon');
              return !delta || !expander
                || delta.getBoundingClientRect().right <= expander.getBoundingClientRect().left + 1;
            }),
          rhythmRowsInsideViewport: rows.every(boundsWithinViewport),
          metricHeightsMatch: metricCards.length === 2
            && Math.abs(metricCards[0]!.getBoundingClientRect().height
              - metricCards[1]!.getBoundingClientRect().height) < 1,
          metricLabelsAlign: metricLabels.length === 2
            && Math.abs(metricLabels[0]!.top - metricLabels[1]!.top) < 1,
          categoryNames: [...grid.querySelectorAll('.weekly-review__category-name')]
            .map(element => element.textContent?.trim() ?? '')
        };
        });
        assert.equal(layout.viewportWidth, viewport.width);
        assert.equal(layout.documentWidth, viewport.width,
          `Review must not overflow horizontally at ${viewport.width}px and ${textSize} text.`);
        assert.equal(layout.textSize, textSize);
        assert.equal(layout.gridInsideViewport, true);
        assert.equal(layout.surveyTabsShareRow, true, 'Review and Ahead must stay in the shared segmented control.');
        assert.equal(layout.categoryColumnCount, layout.expectedColumnCount);
        assert.equal(layout.categoryCardsInsideViewport, true);
        assert.equal(layout.categoryScoreColumnsAligned, true,
          `Category score boxes must align by card column at ${viewport.width}px and ${textSize} text.`);
        assert.equal(layout.categoryScoreWidthsMatch, true,
          `Category score boxes must share a width at ${viewport.width}px and ${textSize} text.`);
        assert.equal(layout.categoryDeltasAvoidExpanders, true,
          `Category change badges must not overlap expand controls at ${viewport.width}px and ${textSize} text.`);
        assert.equal(layout.rhythmRowsInsideViewport, true);
        assert.equal(layout.metricHeightsMatch, true, 'Tended and Missed tiles must have matching heights.');
        assert.equal(layout.metricLabelsAlign, true, 'Tended and Missed labels must share a vertical position.');
        assert.ok(layout.categoryNames.includes('Health & Fitness'));
      }
    }

    await page.getByRole('tab', { name: 'Month' }).click();
    const categoryToggle = page.locator('.weekly-review__category-toggle').first();
    await categoryToggle.waitFor();
    assert.equal(await categoryToggle.getAttribute('aria-expanded'), 'false');
    await categoryToggle.click();
    assert.equal(await categoryToggle.getAttribute('aria-expanded'), 'true');
    assert.equal(await page.locator('.weekly-review__foundation-results:not([hidden])').count(), 1);
    assert.ok(await page.locator('.weekly-review__foundation-name').first().isVisible());
    const expandedScoreLayout = await page.locator('.weekly-review__category-card').first().evaluate(card => {
      const scores = [...card.querySelectorAll<HTMLElement>(
        '.weekly-review__category-score, .weekly-review__foundation-score'
      )]
        .map(score => score.getBoundingClientRect());
      return {
        count: scores.length,
        lefts: scores.map(score => score.left),
        centers: scores.map(score => score.left + score.width / 2),
        widths: scores.map(score => score.width)
      };
    });
    assert.ok(expandedScoreLayout.count > 1, 'Expanded Foundations should render their scores beside the Category score.');
    assert.ok(Math.max(...expandedScoreLayout.centers) - Math.min(...expandedScoreLayout.centers) < 1,
      'Foundation and Category score text should align in the same score column.');
    const firstMonth = await page.locator('.weekly-review__week-range').innerText();
    await page.getByRole('button', { name: 'Previous month', exact: true }).click();
    assert.notEqual(await page.locator('.weekly-review__week-range').innerText(), firstMonth);
    await page.getByRole('button', { name: 'Next month', exact: true }).click();
    assert.equal(await page.locator('.weekly-review__week-range').innerText(), firstMonth);
    assert.match(await page.locator('.weekly-review__scheduled-total').innerText(), /\d+ scheduled occurrences?/);
    const longPeriodTitle = 'A deliberately long monthly Review Rhythm name that wraps';
    const longPeriodRow = page.getByRole('button', { name: new RegExp(`${longPeriodTitle} period details`) });
    await longPeriodRow.waitFor();
    assert.ok(await longPeriodRow.isVisible());
    assert.ok(await page.locator('.weekly-review__foundation-name').count() > 1,
      'Expanded Category results should show multiple Foundations.');
    await longPeriodRow.focus();
    await page.keyboard.press('Enter');
    const sheet = page.getByRole('dialog', { name: longPeriodTitle });
    await sheet.waitFor({ state: 'visible' });
    assert.ok(await sheet.getByText('What this Rhythm feeds').isVisible());
    assert.ok(await sheet.getByRole('button', { name: 'Rhythm Details' }).isVisible());
    assert.equal(await sheet.evaluate(element => element.contains(document.activeElement)), true);
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => document.querySelector('.survey-period-sheet') === null);
    await page.waitForFunction(title =>
      document.activeElement?.getAttribute('aria-label') === `View ${title} period details`,
    longPeriodTitle);

    await reviewTab.focus();
    await page.keyboard.press('ArrowRight');
    assert.equal(await page.getByRole('tab', { name: 'Ahead' }).evaluate(element =>
      document.activeElement === element
    ), true);
    await page.keyboard.press('Enter');
    await page.getByRole('heading', { name: 'Ahead', level: 1 }).waitFor();
    await page.getByRole('tab', { name: 'Ahead' }).focus();
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('Enter');
    await page.getByRole('heading', { name: 'Review', level: 1 }).waitFor();
    assert.equal(await page.getByRole('tab', { name: 'Month' }).getAttribute('aria-selected'), 'true');
  } finally {
    await context.close();
  }
}

async function verifyScoringFeedbackResponsiveLayout(browser: Browser, baseUrl: string): Promise<void> {
  const previewData = createSamplePreviewData();
  previewData.textSize = 'large';
  const rhythmId = 'user-rhythm-72000000-0000-4000-8000-000000000006';
  const title = 'A deliberately long synthetic Rhythm title for narrow viewports';
  const schedule = { frequency: 'daily' } as const;
  previewData.savedRhythms = [{
    id: rhythmId,
    title,
    cadence: 'Daily',
    timeLabel: 'Morning',
    timeOfDay: 'morning',
    personIds: [],
    categoryIds: ['faith'],
    schedule,
    primaryFoundationId: 'faith-scripture',
    secondaryFoundationIds: []
  }];
  const userId = 'c0000000-0000-4000-8000-000000000003';
  const storageKey = `${PREVIEW_ACCOUNT_STORAGE_PREFIX}:${userId}`;
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await context.addInitScript(({ key, value }) => {
    const session = { user: { id: 'c0000000-0000-4000-8000-000000000003', email: 'browser-test@example.test' } };
    window.localStorage.setItem(key, value);
    Object.assign(window, {
      supabase: {
        createClient: () => ({
          auth: {
            onAuthStateChange(callback: (event: string, value: typeof session) => void) {
              callback('INITIAL_SESSION', session);
              return { data: { subscription: { unsubscribe() {} } } };
            },
            async signInWithPassword() { return { error: null, data: { session } }; },
            async resetPasswordForEmail() { return { error: null }; },
            async updateUser() { return { error: null }; },
            async signOut() { return { error: null }; }
          }
        })
      }
    });
  }, {
    key: storageKey,
    value: JSON.stringify(createPreviewEnvelope(previewData))
  });
  const page = await context.newPage();
  try {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.addStyleTag({
      content: ':root { --tend-mobile-safe-area-bottom: 20px; --tend-mobile-nav-height: 92px; }'
    });
    await page.route('https://cdn.jsdelivr.net/**', route => route.abort());
    await page.route('https://fonts.googleapis.com/**', route => route.abort());
    await page.route('https://fonts.gstatic.com/**', route => route.abort());
    await page.goto(`${baseUrl}/app-preview.html?identity=dashboard`);
    await page.getByRole('tab', { name: 'All today' }).click();
    const morningGroup = page.getByRole('button', { name: /Morning/ });
    if (await morningGroup.getAttribute('aria-expanded') === 'false') await morningGroup.click();
    await page.getByRole('button', { name: new RegExp(`^Tend ${title}`) }).click();
    const completionDialog = page.getByRole('dialog', { name: 'When did you tend it?' });
    await completionDialog.getByRole('button', { name: 'Save' }).click();
    const bubble = page.getByRole('button', { name: `Dismiss scoring feedback for ${title}` });
    await bubble.waitFor({ state: 'visible' });
    assert.equal(await bubble.evaluate(element => element === document.activeElement), false,
      'Showing feedback must not move keyboard focus.');
    await bubble.focus();
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('Tab');
    assert.notEqual(await bubble.evaluate(element => getComputedStyle(element).outlineStyle), 'none',
      'The notification action retains a visible keyboard focus indicator.');
    await bubble.focus();
    assert.equal(await bubble.evaluate(element => element === document.activeElement), true,
      'The notification remains keyboard reachable without moving focus automatically.');
    await page.waitForFunction(() => document.querySelector('.scoring-feedback-bubble')
      ?.getAttribute('data-phase') === 'visible');

    const announcement = await page.locator(
      '.scoring-feedback-bubble-anchor [role="status"]'
    ).textContent();
    assert.ok(announcement?.includes(title));
    assert.ok(announcement?.includes('Rhythm Health'));
    assert.equal(await page.locator('dialog[open]').count(), 0);
    assert.equal(await page.locator('body').evaluate(body => ({
      position: getComputedStyle(body).position,
      overflow: getComputedStyle(body).overflow
    })).then(lock => lock.position === 'fixed' || lock.overflow === 'hidden'), false,
    'Scoring feedback must not lock page scrolling.');

    for (const viewport of [
      { width: 320, height: 667 },
      { width: 375, height: 812 },
      { width: 390, height: 844 },
      { width: 430, height: 932 },
      { width: 320, height: 568 },
      { width: 667, height: 375 },
      { width: 1280, height: 900 }
    ]) {
      await page.setViewportSize(viewport);
      for (const textSize of ['small', 'medium', 'large'] as const) {
        await page.locator('.tend-app-preview').evaluate((element, size) => {
          element.setAttribute('data-text-size', size);
          document.documentElement.dataset.mobileTextSize = size === 'small'
            ? 'normal'
            : size === 'medium'
              ? 'large'
              : 'larger';
          document.documentElement.dataset.mobileTextSizeLevel = size === 'large' ? 'larger' : size;
        }, textSize);
        await page.waitForFunction(anchorRhythmId => {
          const bubbleAnchor = document.querySelector<HTMLElement>('.scoring-feedback-bubble-anchor');
          const bubble = document.querySelector<HTMLButtonElement>('.scoring-feedback-bubble');
          const target = [...document.querySelectorAll<HTMLElement>(
            '[data-scoring-feedback-view="today"] [data-tended-rhythm-item]'
          )].find(element => element.dataset.tendedRhythmItem === anchorRhythmId);
          if (!bubbleAnchor || !bubble || !target) return false;
          const bubbleBounds = bubble.getBoundingClientRect();
          const targetBounds = target.getBoundingClientRect();
          const targetVisible = targetBounds.bottom > 0 && targetBounds.top < window.innerHeight;
          if (bubbleAnchor.dataset.placement === 'hidden') return !targetVisible;
          if (bubbleAnchor.dataset.placement === 'bottom') return true;
          const pointer = bubble.querySelector<HTMLElement>('.scoring-feedback-bubble__pointer');
          if (!pointer) return false;
          const pointerCenter = bubbleBounds.left + Number.parseFloat(pointer.style.left) + 1;
          const targetCenter = (targetBounds.left + targetBounds.right) / 2;
          const attachmentGap = Math.min(
            Math.abs(targetBounds.top - bubbleBounds.bottom),
            Math.abs(bubbleBounds.top - targetBounds.bottom)
          );
          if (bubbleAnchor.dataset.placement === 'anchored') {
            return Math.abs(pointerCenter - targetCenter) <= 1
              && Math.abs(attachmentGap - 8) <= 1;
          }
          return false;
        }, rhythmId);
        const layout = await page.evaluate(anchorRhythmId => {
          const anchor = document.querySelector<HTMLElement>('.scoring-feedback-bubble-anchor');
          const bubble = document.querySelector<HTMLButtonElement>('.scoring-feedback-bubble');
          const title = bubble?.querySelector<HTMLElement>('.scoring-feedback-bubble__title');
          const scoreRow = bubble?.querySelector<HTMLElement>('.scoring-feedback-bubble__score-row');
          const pointer = bubble?.querySelector<HTMLElement>('.scoring-feedback-bubble__pointer');
          const scores = bubble ? [...bubble.querySelectorAll<HTMLElement>('.scoring-feedback__scorebox')] : [];
          const nav = document.querySelector<HTMLElement>('.sticky-nav');
          const rhythmAnchor = [...document.querySelectorAll<HTMLElement>(
            '[data-scoring-feedback-view="today"] [data-tended-rhythm-item]'
          )].find(element => element.dataset.tendedRhythmItem === anchorRhythmId);
          if (!anchor || !bubble || !title || !scoreRow || scores.length !== 2 || !rhythmAnchor) {
            throw new Error('Scoring feedback bubble fixture is incomplete.');
          }
          const bubbleBounds = bubble.getBoundingClientRect();
          const titleBounds = title.getBoundingClientRect();
          const rhythmBounds = rhythmAnchor.getBoundingClientRect();
          const scoreBounds = scores.map(score => score.getBoundingClientRect());
          const navBounds = nav?.getBoundingClientRect();
          const scoreStyles = scores.map(score => getComputedStyle(score));
          const bottomEdge = navBounds && navBounds.bottom > window.innerHeight - 200
            ? navBounds.top
            : window.innerHeight;
          const anchorStyle = getComputedStyle(anchor);
          return {
            width: document.documentElement.clientWidth,
            documentWidth: document.documentElement.scrollWidth,
            bubbleLeft: bubbleBounds.left,
            bubbleRight: bubbleBounds.right,
            bubbleCenter: (bubbleBounds.left + bubbleBounds.right) / 2,
            rhythmCenter: (rhythmBounds.left + rhythmBounds.right) / 2,
            bubbleTop: bubbleBounds.top,
            bubbleBottom: bubbleBounds.bottom,
            rhythmTop: rhythmBounds.top,
            rhythmBottom: rhythmBounds.bottom,
            rhythmVisible: rhythmBounds.bottom > 0 && rhythmBounds.top < window.innerHeight,
            pointerPresent: Boolean(pointer),
            pointerSide: pointer?.dataset.side,
            pointerCenter: pointer
              ? bubbleBounds.left + Number.parseFloat(pointer.style.left) + 1
              : null,
            anchorGap: Math.min(
              Math.abs(rhythmBounds.top - bubbleBounds.bottom),
              Math.abs(bubbleBounds.top - rhythmBounds.bottom)
            ),
            placement: anchor.dataset.placement,
            bubbleWidth: bubbleBounds.width,
            bubbleHeight: bubbleBounds.height,
            anchorPointerEvents: anchorStyle.pointerEvents,
            bubblePointerEvents: getComputedStyle(bubble).pointerEvents,
            titleHeight: titleBounds.height,
            titleLineHeight: Number.parseFloat(getComputedStyle(title).lineHeight),
            bubbleFits: bubble.scrollWidth <= bubble.clientWidth + 1,
            scoreRowFits: scoreRow.scrollWidth <= scoreRow.clientWidth + 1,
            scoreHeights: scoreBounds.map(bounds => bounds.height),
            scoreTexts: scores.map(score => score.textContent?.trim()),
            scoreTones: scores.map(score => ['green', 'yellow', 'red', 'neutral']
              .find(tone => score.classList.contains(tone))),
            scoreFits: scores.every(score => score.scrollWidth <= score.clientWidth + 1),
            scoreFontSizes: scoreStyles.map(style => style.fontSize),
            scorePadding: scoreStyles.map(style => `${style.paddingTop}/${style.paddingBottom}`),
            centered: Math.abs((bubbleBounds.left + bubbleBounds.right) / 2 - window.innerWidth / 2) <= 1,
            sideGutters: bubbleBounds.left >= 16 && bubbleBounds.right <= window.innerWidth - 16,
            navClearance: bottomEdge - bubbleBounds.bottom,
            textSize: document.querySelector('.tend-app-preview')?.getAttribute('data-text-size'),
            reducedMotionDuration: (() => {
              bubble.setAttribute('data-phase', 'entering');
              const duration = getComputedStyle(bubble).animationDuration;
              bubble.setAttribute('data-phase', 'visible');
              return Number.parseFloat(duration);
            })(),
            focusOutline: getComputedStyle(bubble).outlineStyle
          };
        }, rhythmId);
        assert.equal(layout.width, viewport.width);
        assert.equal(layout.documentWidth, viewport.width,
          `Bubble must not cause horizontal page overflow at ${viewport.width}px with ${textSize} text.`);
        assert.equal(layout.textSize, textSize);
        if (layout.placement === 'anchored') {
          assert.equal(layout.pointerPresent, true);
          assert.ok(Math.abs((layout.pointerCenter ?? 0) - layout.rhythmCenter) <= 1,
            `Pointer should remain aimed at its Rhythm card at ${viewport.width}px with ${textSize} text: ${JSON.stringify(layout)}.`);
          assert.ok(Math.abs(layout.anchorGap - 8) <= 1,
            `Pointer should bridge the 8px between bubble and card at ${viewport.width}px with ${textSize} text.`);
        } else if (layout.placement === 'hidden') {
          assert.equal(layout.rhythmVisible, false,
            'An offscreen originating card hides its bubble instead of showing it at the screen edge.');
        } else {
          assert.equal(layout.placement, 'bottom');
          assert.equal(layout.centered, true);
          assert.equal(layout.pointerPresent, false,
            'A fallback bubble has no pointer implying a connection to another card.');
        }
        assert.equal(layout.sideGutters, true);
        assert.equal(layout.anchorPointerEvents, 'none');
        assert.equal(layout.bubblePointerEvents, 'auto');
        assert.ok(layout.navClearance >= 8,
          `Bubble must clear bottom navigation/safe edge at ${viewport.width}px with ${textSize} text.`);
        assert.equal(layout.bubbleFits, true);
        assert.equal(layout.scoreRowFits, true);
        assert.equal(layout.scoreFits, true);
        assert.ok(Math.max(...layout.scoreHeights) - Math.min(...layout.scoreHeights) <= 1);
        assert.equal(new Set(layout.scoreFontSizes).size, 1);
        assert.equal(new Set(layout.scorePadding).size, 1);
        assert.ok(layout.scoreTexts.includes('100'), 'Three-digit scores must remain fully visible.');
        assert.ok(layout.scoreTones.includes('neutral') && layout.scoreTones.includes('green'),
          'Unavailable and newly scored values retain their semantic score colors.');
        assert.ok(layout.reducedMotionDuration <= 0.001,
          'Reduced-motion preference must shorten the bubble animation.');

        if (viewport.width <= 375 && textSize === 'large') {
          assert.ok(layout.titleHeight > layout.titleLineHeight,
            'Long bubble titles wrap instead of clipping on narrow screens.');
        }
      }
    }

    const scrollBefore = await page.evaluate(() => {
      const target = [...document.querySelectorAll<HTMLElement>(
        '[data-scoring-feedback-view="today"] [data-tended-rhythm-item]'
      )].find(element => element.dataset.tendedRhythmItem === document
        .querySelector<HTMLElement>('.scoring-feedback-bubble-anchor')?.dataset.anchorRhythmId);
      if (!target) throw new Error('The originating Rhythm card is missing.');
      const ancestors: HTMLElement[] = [];
      let current = target.parentElement;
      while (current && current !== document.body) {
        ancestors.push(current);
        current = current.parentElement;
      }
      const scrollableAncestor = ancestors.find(element => {
        const overflowY = getComputedStyle(element).overflowY;
        return (overflowY === 'auto' || overflowY === 'scroll')
          && element.scrollHeight > element.clientHeight;
      });
      const scroller = scrollableAncestor ?? document.scrollingElement;
      if (!scroller || scroller.scrollHeight <= scroller.clientHeight) {
        throw new Error('The synthetic Today page has no independently scrollable container.');
      }
      const previousTop = scroller.scrollTop;
      const maxTop = scroller.scrollHeight - scroller.clientHeight;
      scroller.scrollTop = previousTop < maxTop
        ? Math.min(previousTop + 40, maxTop)
        : Math.max(0, previousTop - 40);
      scroller.dispatchEvent(new Event('scroll'));
      return {
        moved: scroller.scrollTop !== previousTop,
        previousTop,
        scrollTop: scroller.scrollTop,
        maxTop,
        scroller: `${scroller.tagName}.${scroller.className}`,
        targetTop: target.getBoundingClientRect().top
      };
    });
    assert.equal(scrollBefore.moved, true, 'The fixture must exercise actual scrolling.');
    const scrollAfter = await page.evaluate(async anchorRhythmId => {
      await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
      const bubbleAnchor = document.querySelector<HTMLElement>('.scoring-feedback-bubble-anchor');
      const bubble = document.querySelector<HTMLButtonElement>('.scoring-feedback-bubble');
      const target = [...document.querySelectorAll<HTMLElement>(
        '[data-scoring-feedback-view="today"] [data-tended-rhythm-item]'
      )].find(element => element.dataset.tendedRhythmItem === anchorRhythmId);
      if (!bubbleAnchor || !bubble || !target) throw new Error('The anchored bubble fixture is incomplete.');
      const bubbleBounds = bubble.getBoundingClientRect();
      const targetBounds = target.getBoundingClientRect();
      const pointer = bubble.querySelector<HTMLElement>('.scoring-feedback-bubble__pointer');
      return {
        placement: bubbleAnchor.dataset.placement,
        pointer: pointer?.style.left,
        pointerSide: bubble.dataset.pointerPlacement,
        pointerCenter: pointer
          ? bubbleBounds.left + Number.parseFloat(pointer.style.left) + 1
          : null,
        targetCenter: (targetBounds.left + targetBounds.right) / 2,
        targetTop: targetBounds.top,
        targetBottom: targetBounds.bottom,
        bubbleTop: bubbleBounds.top,
        bubbleBottom: bubbleBounds.bottom,
        targetVisible: targetBounds.bottom > 0 && targetBounds.top < window.innerHeight,
        gap: Math.min(
          Math.abs(targetBounds.top - bubbleBounds.bottom),
          Math.abs(bubbleBounds.top - targetBounds.bottom)
        )
      };
    }, rhythmId);
    assert.ok(
      (scrollAfter.placement === 'anchored' && Math.abs(scrollAfter.gap - 8) <= 1
        && Math.abs((scrollAfter.pointerCenter ?? 0) - scrollAfter.targetCenter) <= 1)
        || (scrollAfter.placement === 'hidden' && !scrollAfter.targetVisible)
        || (scrollAfter.placement === 'bottom' && scrollAfter.targetVisible),
      `The bubble should follow its card, hide when the card is offscreen, or use a pointer-free fallback when needed: ${JSON.stringify({ scrollBefore, scrollAfter })}`
    );

    await page.setViewportSize({ width: 390, height: 500 });
    await page.evaluate(anchorRhythmId => {
      const target = [...document.querySelectorAll<HTMLElement>(
        '[data-scoring-feedback-view="today"] [data-tended-rhythm-item]'
      )].find(element => element.dataset.tendedRhythmItem === anchorRhythmId);
      if (!target) throw new Error('The originating Rhythm card is missing.');
      const ancestors: HTMLElement[] = [];
      let current = target.parentElement;
      while (current && current !== document.body) {
        ancestors.push(current);
        current = current.parentElement;
      }
      const scrollableAncestor = ancestors.find(element => {
        const overflowY = getComputedStyle(element).overflowY;
        return (overflowY === 'auto' || overflowY === 'scroll')
          && element.scrollHeight > element.clientHeight;
      });
      const scroller = scrollableAncestor ?? document.scrollingElement;
      if (!scroller) throw new Error('The page scroll container is missing.');
      scroller.scrollTop = 0;
      if (target.getBoundingClientRect().bottom > 0
        && target.getBoundingClientRect().top < window.innerHeight) {
        scroller.scrollTop = scroller.scrollHeight;
      }
      scroller.dispatchEvent(new Event('scroll'));
    }, rhythmId);
    const offscreenLayout = await page.evaluate(async anchorRhythmId => {
      await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
      const wrapper = document.querySelector<HTMLElement>('.scoring-feedback-bubble-anchor');
      const target = [...document.querySelectorAll<HTMLElement>(
        '[data-scoring-feedback-view="today"] [data-tended-rhythm-item]'
      )].find(element => element.dataset.tendedRhythmItem === anchorRhythmId);
      if (!wrapper || !target) throw new Error('The originating card fixture is incomplete.');
      const bounds = target.getBoundingClientRect();
      return {
        placement: wrapper.dataset.placement,
        top: bounds.top,
        bottom: bounds.bottom,
        viewportHeight: window.innerHeight,
        scrollY: window.scrollY,
        documentScrollTop: document.scrollingElement?.scrollTop
      };
    }, rhythmId);
    assert.ok(
      (offscreenLayout.bottom <= 0 || offscreenLayout.top >= offscreenLayout.viewportHeight)
        && offscreenLayout.placement === 'hidden',
      `An offscreen card should hide its bubble instead of falling back to the screen edge: ${JSON.stringify(offscreenLayout)}`
    );
    await page.evaluate(anchorRhythmId => {
      const target = [...document.querySelectorAll<HTMLElement>(
        '[data-scoring-feedback-view="today"] [data-tended-rhythm-item]'
      )].find(element => element.dataset.tendedRhythmItem === anchorRhythmId);
      target?.scrollIntoView({ block: 'center' });
    }, rhythmId);
    await page.waitForFunction(anchorRhythmId => {
      const wrapper = document.querySelector<HTMLElement>('.scoring-feedback-bubble-anchor');
      const target = [...document.querySelectorAll<HTMLElement>(
        '[data-scoring-feedback-view="today"] [data-tended-rhythm-item]'
      )].find(element => element.dataset.tendedRhythmItem === anchorRhythmId);
      if (!wrapper || !target) return false;
      const bounds = target.getBoundingClientRect();
      return wrapper.dataset.placement !== 'hidden'
        && bounds.bottom > 0
        && bounds.top < window.innerHeight;
    }, rhythmId);

    await page.getByRole('button', { name: 'Survey' }).click();
    assert.equal(await page.getByRole('button', { name: 'Survey' }).count(), 1);
    assert.equal(await page.locator('dialog[open]').count(), 0);
    const bodyLock = await page.locator('body').evaluate(body => ({
      position: getComputedStyle(body).position,
      overflow: getComputedStyle(body).overflow
    }));
    assert.notEqual(bodyLock.position, 'fixed');
    assert.notEqual(bodyLock.overflow, 'hidden');
  } finally {
    await context.close();
  }
}

async function verifySeasonImpactResponsiveLayout(
  browser: Browser,
  baseUrl: string,
  previewData: ReturnType<typeof createSamplePreviewData>,
  storageKey: string
): Promise<void> {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await context.addInitScript(({ key, value }) => {
    const session = {
      user: { id: 'c0000000-0000-4000-8000-000000000003', email: 'browser-test@example.test' }
    };
    window.localStorage.setItem(key, value);
    Object.assign(window, {
      supabase: {
        createClient: () => ({
          auth: {
            onAuthStateChange(callback: (event: string, value: typeof session) => void) {
              callback('INITIAL_SESSION', session);
              return { data: { subscription: { unsubscribe() {} } } };
            },
            async signInWithPassword() { return { error: null, data: { session } }; },
            async resetPasswordForEmail() { return { error: null }; },
            async updateUser() { return { error: null }; },
            async signOut() { return { error: null }; }
          }
        })
      }
    });
  }, {
    key: storageKey,
    value: JSON.stringify(createPreviewEnvelope(previewData))
  });
  const page = await context.newPage();
  try {
    await page.route('https://cdn.jsdelivr.net/**', route => route.abort());
    await page.route('https://fonts.googleapis.com/**', route => route.abort());
    await page.route('https://fonts.gstatic.com/**', route => route.abort());
    await page.goto(`${baseUrl}/app-preview.html?identity=dashboard`);
    await page.locator('.home-dashboard').waitFor();
    await setPreviewTextSize(page, 'large');
    await page.getByRole('tab', { name: 'All today' }).click();
    await page.locator('.today-timeframe-header__disclosure[aria-expanded="false"]').evaluateAll(buttons => {
      for (const button of buttons) (button as HTMLButtonElement).click();
    });
    await page.getByRole('button', { name: /View scores and history for Responsive season review/ })
      .click({ timeout: 3000 });
    const history = page.getByRole('region', { name: 'History for Responsive season review' });
    await history.getByRole('button', { name: /Seasons/ }).click();
    const editorOpener = history.getByRole('button', { name: 'Edit Middle Season' });
    await editorOpener.click({ timeout: 3000 });
    const dialog = page.getByRole('dialog', { name: 'Edit season' });
    await dialog.getByRole('region', { name: 'Score impact preview' }).waitFor();
    await page.getByText('Why the scores change').click();

    for (const width of [320, 390]) {
      await page.setViewportSize({ width, height: 844 });
      const layout = await dialog.evaluate(element => {
        const scroll = element.querySelector<HTMLElement>('.rhythm-season-correction__scroll');
        const table = element.querySelector<HTMLElement>('.rhythm-season-impact__comparison--with-change');
        const consistency = [...element.querySelectorAll<HTMLElement>('.rhythm-season-impact__metric')]
          .find(metric => metric.textContent?.trim() === 'Consistency');
        const rows = [...element.querySelectorAll<HTMLElement>('.rhythm-season-impact__row--change')];
        const panels = [...element.querySelectorAll<HTMLElement>('.rhythm-season-impact__explanation-panel')];
        if (!scroll || !table || !consistency || rows.length !== 3 || panels.length !== 4) {
          throw new Error('Season impact layout is missing its scroll area, table, metrics, or detail cards.');
        }
        const metricStyle = getComputedStyle(consistency);
        const metricLineHeight = Number.parseFloat(metricStyle.lineHeight);
        const tableBounds = table.getBoundingClientRect();
        const scrollBounds = scroll.getBoundingClientRect();
        return {
          clientWidth: scroll.clientWidth,
          scrollWidth: scroll.scrollWidth,
          tableLeft: tableBounds.left,
          tableRight: tableBounds.right,
          scrollLeft: scrollBounds.left,
          scrollRight: scrollBounds.right,
          consistencyHeight: consistency.getBoundingClientRect().height,
          consistencyLineHeight: Number.isFinite(metricLineHeight) ? metricLineHeight : 0,
          rows: rows.map(row => [...row.children].map(cell => {
            const rect = cell.getBoundingClientRect();
            return { left: rect.left, right: rect.right };
          })),
          detailsText: panels.map(panel => panel.textContent ?? '')
        };
      });
      assert.equal(layout.scrollWidth, layout.clientWidth, `season review must not overflow at ${width}px`);
      assert.ok(layout.tableLeft >= layout.scrollLeft - 1);
      assert.ok(layout.tableRight <= layout.scrollRight + 1);
      assert.ok(layout.consistencyHeight <= layout.consistencyLineHeight * 1.4,
        `Consistency must stay on one line at ${width}px`);
      for (const cells of layout.rows) {
        for (let index = 0; index < cells.length - 1; index += 1) {
          assert.ok(cells[index]!.right <= cells[index + 1]!.left + 1,
            `metric table cells must remain aligned at ${width}px`);
        }
      }
      assert.ok(layout.detailsText.every(text => text.includes('Weekly') && text.includes('Morning')));
      assert.ok(layout.detailsText.slice(0, 2).every(text =>
        /\d+ of \d+/.test(text)
          && text.includes('scheduled')
          && text.includes('completed')
          && text.includes('Measured')
      ));
      assert.ok(layout.detailsText.slice(2).every(text =>
        text.includes('Last tended:')
          && (text.includes('incomplete') || text.includes('complete'))
      ));
      assert.ok(await dialog.getByRole('button', { name: 'Apply' }).isVisible());
      assert.ok(await dialog.getByRole('button', { name: 'Cancel', exact: true }).isVisible());
    }

    await dialog.locator('.rhythm-season-correction__action-bar')
      .getByRole('button', { name: 'Cancel' }).click();
    await editorOpener.waitFor({ state: 'visible' });
    assert.equal(await page.evaluate(() => (document.activeElement as HTMLElement | null)?.getAttribute('aria-label')),
      'Edit Middle Season');
  } finally {
    await context.close();
  }
}

async function verifyRhythmLogDialogResponsiveLayout(browser: Browser): Promise<void> {
  const [tokens, styles] = await Promise.all([
    readFile(path.resolve(previewDirectory, 'public/brand/tend-tokens.css'), 'utf8'),
    readFile(path.resolve(previewDirectory, 'src/styles.css'), 'utf8')
  ]);
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  try {
    await page.setContent(`
      <button id="log-opener" type="button">+ Log a moment</button>
      <dialog class="money-goal-dialog money-goal-dialog--scrollable-body dialog--phone-fullscreen rhythm-history-view__log-dialog"
        aria-labelledby="log-title" aria-modal="true" open>
        <div class="money-goal-dialog__surface">
          <header class="money-goal-dialog__persistent-header">
            <div class="money-goal-dialog__heading"><h2 id="log-title">Log a moment</h2></div>
            <button type="button" class="money-goal-dialog__close" aria-label="Close Log a moment">×</button>
          </header>
          <div class="money-goal-dialog__scroll-region" role="region">
            <form class="rhythm-completion-form rhythm-completion-form--embedded rhythm-completion-form--dialog-layout">
              <h3>When did you tend it?</h3>
              <div style="height: 900px">Scrollable completion fields</div>
              <div class="money-goal-dialog__actions rhythm-completion-form__actions">
                <button type="submit">Save</button>
                <button type="button">Cancel</button>
              </div>
            </form>
          </div>
        </div>
      </dialog>
    `);
    await page.addStyleTag({ content: tokens });
    await page.addStyleTag({ content: styles });

    await page.setViewportSize({ width: 390, height: 430 });
    const phone = await page.locator('.rhythm-history-view__log-dialog').evaluate(dialog => {
      const bounds = dialog.getBoundingClientRect();
      const header = dialog.querySelector('.money-goal-dialog__persistent-header')!;
      const region = dialog.querySelector<HTMLElement>('.money-goal-dialog__scroll-region')!;
      const actions = dialog.querySelector('.money-goal-dialog__actions')!;
      const surface = dialog.querySelector<HTMLElement>('.money-goal-dialog__surface')!;
      region.scrollTop = region.scrollHeight;
      const headerBounds = header.getBoundingClientRect();
      const regionBounds = region.getBoundingClientRect();
      const actionsBounds = actions.getBoundingClientRect();
      return {
        width: bounds.width,
        height: bounds.height,
        viewportWidth: window.innerWidth,
        viewportHeight: window.innerHeight,
        surfacePaddingBottom: Number.parseFloat(getComputedStyle(surface).paddingBottom),
        regionScrolls: region.scrollHeight > region.clientHeight,
        headerRemainsVisible: headerBounds.top >= bounds.top && headerBounds.bottom <= regionBounds.top,
        actionsReachable: actionsBounds.top >= regionBounds.top && actionsBounds.bottom <= regionBounds.bottom
      };
    });
    assert.equal(phone.width, 390);
    assert.equal(phone.height, 430);
    assert.equal(phone.viewportWidth, 390);
    assert.equal(phone.viewportHeight, 430);
    assert.ok(phone.surfacePaddingBottom >= 12);
    assert.equal(phone.regionScrolls, true);
    assert.equal(phone.headerRemainsVisible, true);
    assert.equal(phone.actionsReachable, true);

    await page.setViewportSize({ width: 1024, height: 768 });
    const desktop = await page.locator('.rhythm-history-view__log-dialog').evaluate(dialog => {
      const bounds = dialog.getBoundingClientRect();
      return {
        width: bounds.width,
        height: bounds.height,
        borderRadius: getComputedStyle(dialog).borderRadius
      };
    });
    assert.equal(desktop.width, 440);
    assert.ok(desktop.height <= 760);
    assert.equal(desktop.borderRadius, '20px');
  } finally {
    await page.close();
  }
}

async function verifyRecommendedWorkoutChooserLayout(browser: Browser): Promise<void> {
  const [tokens, styles] = await Promise.all([
    readFile(path.resolve(previewDirectory, 'public/brand/tend-tokens.css'), 'utf8'),
    readFile(path.resolve(previewDirectory, 'src/styles.css'), 'utf8')
  ]);
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  try {
    const workoutCards = Array.from({ length: 14 }, (_, index) => `
      <article class="strength-rhythm-workout-choice">
        <div class="strength-rhythm-workout-choice__content">
          <h3>Workout ${index + 1} — upper body strength and mobility</h3>
          <p>Chest · Back · Biceps · Shoulders</p>
          <p class="strength-rhythm-workout-choice__metadata">
            7 exercises · 18 sets <span class="strength-workout-duration-badge">35 min</span>
          </p>
          <button type="button" class="btn mini">Choose workout</button>
        </div>
      </article>
    `).join('');
    await page.setContent(`
      <!doctype html>
      <html lang="en">
        <head><meta name="viewport" content="width=device-width, initial-scale=1"></head>
        <body>
          <dialog class="money-goal-dialog money-goal-dialog--scrollable-body dialog--phone-fullscreen money-goal-dialog--strength-rhythm-workout-picker"
            aria-labelledby="chooser-title" aria-modal="true" open>
            <div class="money-goal-dialog__surface">
              <header class="money-goal-dialog__persistent-header">
                <div class="money-goal-dialog__heading"><h2 id="chooser-title">Choose Recommended Workout</h2></div>
                <button type="button" class="money-goal-dialog__close" aria-label="Close recommended workout chooser">×</button>
              </header>
              <div class="money-goal-dialog__scroll-region" role="region" aria-label="Choose Recommended Workout content" tabindex="0">
                <div class="strength-rhythm-workout-choices" aria-label="Current workout recommendations">${workoutCards}</div>
              </div>
            </div>
          </dialog>
        </body>
      </html>
    `);
    await page.addStyleTag({ content: tokens });
    await page.addStyleTag({ content: styles });

    for (const [width, height] of [[320, 568], [390, 844], [844, 390]] as const) {
      await page.setViewportSize({ width, height });
      for (const textScale of [1, 1.5]) {
        const layout = await page.locator('.money-goal-dialog--strength-rhythm-workout-picker').evaluate(
          (dialog, scale) => {
            dialog.style.setProperty('--app-text-scale', String(scale));
            const header = dialog.querySelector<HTMLElement>('.money-goal-dialog__persistent-header')!;
            const region = dialog.querySelector<HTMLElement>('.money-goal-dialog__scroll-region')!;
            const actions = region.querySelectorAll<HTMLButtonElement>('.strength-rhythm-workout-choice button');
            const lastAction = actions.item(actions.length - 1)!;
            region.scrollTop = 0;
            const dialogBounds = dialog.getBoundingClientRect();
            const headerBounds = header.getBoundingClientRect();
            const regionBounds = region.getBoundingClientRect();
            const lastActionBeforeScroll = lastAction.getBoundingClientRect();
            region.scrollTop = region.scrollHeight;
            const lastActionAfterScroll = lastAction.getBoundingClientRect();
            return {
              dialog: {
                top: dialogBounds.top,
                bottom: dialogBounds.bottom,
                width: dialogBounds.width,
                height: dialogBounds.height
              },
              headerVisible: headerBounds.top >= dialogBounds.top
                && headerBounds.bottom <= regionBounds.top,
              regionScrolls: region.scrollHeight > region.clientHeight,
              regionOverflowY: getComputedStyle(region).overflowY,
              scrollStaysInside: getComputedStyle(region).overscrollBehaviorY === 'contain',
              touchScrollsVertically: getComputedStyle(region).touchAction === 'pan-y',
              lastActionWasScrollable: lastActionBeforeScroll.bottom > regionBounds.bottom,
              lastActionReachable: lastActionAfterScroll.top >= regionBounds.top
                && lastActionAfterScroll.bottom <= regionBounds.bottom,
              noHorizontalClipping: region.scrollWidth <= region.clientWidth + 1
            };
          },
          textScale
        );
        assert.ok(layout.dialog.top >= -1 && layout.dialog.bottom <= height + 1, `${width}x${height}, text ${textScale}: dialog stays in viewport`);
        assert.ok(layout.dialog.width <= width + 1, `${width}x${height}, text ${textScale}: dialog fits width`);
        assert.equal(layout.headerVisible, true, `${width}x${height}, text ${textScale}: header and Close stay visible`);
        assert.equal(layout.regionScrolls, true, `${width}x${height}, text ${textScale}: chooser body scrolls`);
        assert.equal(layout.regionOverflowY, 'auto', `${width}x${height}, text ${textScale}: chooser body uses native scrolling`);
        assert.equal(layout.scrollStaysInside, true, `${width}x${height}, text ${textScale}: scroll is contained`);
        assert.equal(layout.touchScrollsVertically, true, `${width}x${height}, text ${textScale}: touch scrolling remains enabled`);
        assert.equal(layout.lastActionWasScrollable, true, `${width}x${height}, text ${textScale}: later workout is below the fold`);
        assert.equal(layout.lastActionReachable, true, `${width}x${height}, text ${textScale}: final choice is reachable`);
        assert.equal(layout.noHorizontalClipping, true, `${width}x${height}, text ${textScale}: content does not clip horizontally`);
      }
    }
  } finally {
    await page.close();
  }
}

type PreviewTextSize = 'small' | 'medium' | 'large';

async function measureHeroHeader(page: Page, selector: string) {
  const header = page.locator(selector).last();
  await header.waitFor({ state: 'visible' });
  return header.evaluate(element => {
    const rect = element.getBoundingClientRect();
    const text = [...element.querySelectorAll<HTMLElement>('h2, p')];
    const copy = element.querySelector<HTMLElement>('.page-hero-header__copy');
    const icon = element.querySelector<HTMLElement>('.page-hero-header__icon');
    const style = getComputedStyle(element);
    const copyRect = copy?.getBoundingClientRect();
    const iconRect = icon?.getBoundingClientRect();
    const contentBounds = [
      ...text.map(item => item.getBoundingClientRect()),
      ...(iconRect ? [iconRect] : [])
    ];
    const pixels = (value: string) => Number.parseFloat(value) || 0;
    const naturalHeight = Math.max(copyRect?.height ?? 0, iconRect?.height ?? 0)
      + pixels(style.paddingTop)
      + pixels(style.paddingBottom)
      + pixels(style.borderTopWidth)
      + pixels(style.borderBottomWidth);
    const verticalInsets = pixels(style.paddingTop)
      + pixels(style.paddingBottom)
      + pixels(style.borderTopWidth)
      + pixels(style.borderBottomWidth);
    return {
      left: rect.left + window.scrollX,
      top: rect.top + window.scrollY,
      width: rect.width,
      height: rect.height,
      minHeight: style.minHeight,
      paddingTop: style.paddingTop,
      paddingBottom: style.paddingBottom,
      verticalInsets,
      naturalHeight,
      textLineCounts: text.map(item => {
        const lineHeight = Number.parseFloat(getComputedStyle(item).lineHeight);
        return Math.round(item.getBoundingClientRect().height / lineHeight);
      }),
      contentFits: contentBounds.every(bounds =>
        bounds.left >= rect.left - 1
        && bounds.right <= rect.right + 1
        && bounds.top >= rect.top - 1
        && bounds.bottom <= rect.bottom + 1
      ) && text.every(item =>
        item.scrollWidth <= item.clientWidth + 1
        && item.scrollHeight <= item.clientHeight + 1
      ),
      iconBesideCopy: Boolean(
        copyRect && iconRect
        && iconRect.left >= copyRect.right - 1
        && iconRect.right <= rect.right + 1
        && iconRect.top < copyRect.bottom
        && iconRect.bottom > copyRect.top
      ),
      documentWidth: document.documentElement.scrollWidth,
      viewportWidth: document.documentElement.clientWidth
    };
  });
}

function assertNaturalCompactHeroHeader(
  geometry: { height: number; minHeight: string; naturalHeight: number },
  label: string
): void {
  assert.equal(geometry.minHeight, 'auto', `${label} should not reserve extra height.`);
  assert.ok(Math.abs(geometry.height - geometry.naturalHeight) <= 1,
    `${label} should match the compact content-driven Foundation header baseline: `
      + `${geometry.height}px vs ${geometry.naturalHeight}px.`);
}

function assertCategoryCompactHeroHeader(
  geometry: { height: number; minHeight: string; naturalHeight: number },
  label: string
): void {
  const minimumHeight = geometry.minHeight === 'auto' ? 0 : Number.parseFloat(geometry.minHeight);
  assert.ok(Number.isFinite(minimumHeight), `${label} should have a valid minimum height.`);
  assert.ok(Math.abs(geometry.height - Math.max(geometry.naturalHeight, minimumHeight)) <= 1,
    `${label} should use the compact Category baseline without clipping content: `
      + `${geometry.height}px vs max(${geometry.naturalHeight}px, ${minimumHeight}px).`);
}

function contrastRatio(foreground: string, background: string): number {
  const luminance = (color: string) => {
    const srgbMatch = color.match(/color\(srgb\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)/);
    const channels = srgbMatch
      ? srgbMatch.slice(1).map(Number)
      : color.match(/\d+(?:\.\d+)?/g)?.slice(0, 3).map(value => Number(value) / 255);
    assert.ok(channels && channels.length >= 3, `Expected an RGB color, got ${color}.`);
    const linearChannel = (index: number) => {
      const value = channels[index];
      if (value === undefined) throw new Error(`Missing RGB channel in ${color}.`);
      return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
    };
    return 0.2126 * linearChannel(0) + 0.7152 * linearChannel(1) + 0.0722 * linearChannel(2);
  };
  const foregroundLuminance = luminance(foreground);
  const backgroundLuminance = luminance(background);
  return (Math.max(foregroundLuminance, backgroundLuminance) + 0.05)
    / (Math.min(foregroundLuminance, backgroundLuminance) + 0.05);
}

async function colorsRenderIdentically(page: Page, first: string, second: string): Promise<boolean> {
  return page.evaluate(({ first, second }) => {
    if (!CSS.supports('color', first) || !CSS.supports('color', second)) return false;
    const canvas = document.createElement('canvas');
    canvas.width = 1;
    canvas.height = 1;
    const context = canvas.getContext('2d', { willReadFrequently: true });
    if (!context) throw new Error('Canvas 2D is unavailable for color comparison.');
    const pixel = (color: string) => {
      context.clearRect(0, 0, 1, 1);
      context.fillStyle = color;
      context.fillRect(0, 0, 1, 1);
      return [...context.getImageData(0, 0, 1, 1).data];
    };
    const firstPixel = pixel(first);
    const secondPixel = pixel(second);
    return firstPixel.every((channel, index) => channel === secondPixel[index]);
  }, { first, second });
}

const textSizeLabels: Record<PreviewTextSize, string> = {
  small: 'Small',
  medium: 'Medium',
  large: 'Large'
};

const nextTextSize: Record<PreviewTextSize, PreviewTextSize> = {
  small: 'medium',
  medium: 'large',
  large: 'small'
};

async function setPreviewTextSize(page: Page, target: PreviewTextSize): Promise<void> {
  const originalViewport = page.viewportSize() ?? { width: 375, height: 812 };
  try {
    await page.setViewportSize({ width: 375, height: 812 });
    const trigger = page.getByRole('button', { name: 'Open settings menu' });
    await trigger.waitFor({ state: 'visible' });
    if (await trigger.getAttribute('data-text-size') !== target) {
      await trigger.click();
      const control = page.locator('.settings-text-size__cycle-button');
      await control.waitFor({ state: 'visible' });
      for (let step = 0; step < 3; step += 1) {
        const current = await control.getAttribute('data-text-size') as PreviewTextSize | null;
        if (current === target) break;
        if (current !== 'small' && current !== 'medium' && current !== 'large') {
          throw new Error('The settings panel has no recognized text-size preference.');
        }
        await page.getByRole('button', {
          name: `Text size: ${textSizeLabels[current]}. Activate to change to ${textSizeLabels[nextTextSize[current]]}.`
        }).click();
      }
      await page.keyboard.press('Escape');
    }
    await page.waitForFunction(
      expected => document.querySelector('.app-head-settings-trigger')?.getAttribute('data-text-size') === expected,
      target
    );
  } finally {
    await page.setViewportSize(originalViewport);
  }
}

async function verifyHeaderSettingsMenuLayout(page: Page): Promise<void> {
  const originalViewport = page.viewportSize() ?? { width: 375, height: 812 };
  const trigger = page.getByRole('button', { name: 'Open settings menu' });
  const originalSize = await trigger.getAttribute('data-text-size');
  if (originalSize !== 'small' && originalSize !== 'medium' && originalSize !== 'large') {
    throw new Error('The shared settings menu has no recognized text-size preference.');
  }

  try {
    await setPreviewTextSize(page, 'large');
    const scrollPosition = await page.evaluate(() => {
      const maximum = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
      window.scrollTo(0, Math.min(160, maximum));
      return window.scrollY;
    });
    assert.ok(scrollPosition > 0, 'The originating Today page should have a restorable scroll position.');
    await trigger.evaluate(button => {
      if (!(button instanceof HTMLButtonElement)) throw new Error('Settings trigger is not a button.');
      button.click();
    });
    const scrollLockedPanel = page.getByRole('dialog', { name: 'Settings' });
    await scrollLockedPanel.waitFor({ state: 'visible' });
    assert.equal(await page.locator('body').evaluate(body => getComputedStyle(body).position), 'fixed',
      'Opening the panel should lock background scrolling.');
    assert.equal(await page.locator('body').evaluate(body => body.style.top), `-${scrollPosition}px`,
      'The scroll lock should retain the originating page offset.');
    await page.keyboard.press('Escape');
    await scrollLockedPanel.waitFor({ state: 'hidden' });
    assert.ok(Math.abs((await page.evaluate(() => window.scrollY)) - scrollPosition) <= 1,
      'Closing the panel should restore the originating page scroll position.');
    assert.equal(await trigger.evaluate(button => document.activeElement === button),
      true,
      'Closing the panel should restore focus to the gear.');

    for (const viewport of [
      { width: 320, height: 568 },
      { width: 375, height: 812 },
      { width: 390, height: 844 },
      { width: 430, height: 932 },
      { width: 844, height: 390 },
      { width: 1280, height: 900 }
    ]) {
      await page.setViewportSize(viewport);
      await trigger.evaluate(button => {
        if (!(button instanceof HTMLButtonElement)) throw new Error('Settings trigger is not a button.');
        button.click();
      });
      const panel = page.getByRole('dialog', { name: 'Settings' });
      await panel.waitFor({ state: 'visible' });
      const closeControl = panel.getByRole('button', { name: 'Close settings' });
      const textSizeControl = panel.locator('.settings-text-size__cycle-button');
      const lastAction = panel.locator('.settings-panel__sign-out, .settings-panel__row').last();
      await page.keyboard.press('Tab');
      assert.equal(await closeControl.evaluate(button => document.activeElement === button),
        true,
        'Keyboard navigation should move from the heading to Close.');

      if (viewport.width === 320) {
        let textSizeControlFocused = false;
        for (let tab = 0; tab < 20 && !textSizeControlFocused; tab += 1) {
          textSizeControlFocused = await textSizeControl.evaluate(button => document.activeElement === button);
          if (!textSizeControlFocused) await page.keyboard.press('Tab');
        }
        assert.equal(textSizeControlFocused, true, 'Keyboard navigation should reach the compact text-size control.');
        const focusRing = await panel.evaluate(element => {
          const control = element.querySelector<HTMLElement>('.settings-text-size__cycle-button');
          const scrollRegion = element.querySelector<HTMLElement>('.money-goal-dialog__scroll-region');
          if (!control || !scrollRegion) throw new Error('Settings panel is missing the text-size control or scroll region.');
          const controlBounds = control.getBoundingClientRect();
          const regionBounds = scrollRegion.getBoundingClientRect();
          const style = getComputedStyle(control);
          return {
            focused: document.activeElement === control,
            visible: control.matches(':focus-visible'),
            outlineStyle: style.outlineStyle,
            outlineWidth: Number.parseFloat(style.outlineWidth),
            outlineOffset: Number.parseFloat(style.outlineOffset),
            leftClearance: controlBounds.left - regionBounds.left,
            rightClearance: regionBounds.right - controlBounds.right
          };
        });
        assert.equal(focusRing.focused, true);
        assert.equal(focusRing.visible, true);
        assert.equal(focusRing.outlineStyle, 'solid');
        const outlineClearance = focusRing.outlineWidth + focusRing.outlineOffset;
        assert.ok(focusRing.leftClearance >= outlineClearance,
          `The text-size focus ring must remain inside the scroll region: ${JSON.stringify(focusRing)}.`);
        assert.ok(focusRing.rightClearance >= outlineClearance,
          `The text-size focus ring must remain inside the scroll region: ${JSON.stringify(focusRing)}.`);

        for (const expected of ['small', 'medium', 'large'] as const) {
          await page.keyboard.press('Enter');
          assert.equal(await textSizeControl.getAttribute('data-text-size'), expected,
            `Keyboard activation should cycle to ${expected}.`);
          const ariaLabel = `Text size: ${textSizeLabels[expected]}. Activate to change to ${textSizeLabels[nextTextSize[expected]]}.`;
          assert.equal(await textSizeControl.getAttribute('aria-label'), ariaLabel);
          const appearance = await textSizeControl.evaluate(button => ({
            background: getComputedStyle(button).backgroundColor,
            color: getComputedStyle(button).color,
            markCount: button.querySelectorAll('.settings-text-size__cycle-bars i').length
          }));
          assert.equal(appearance.markCount, 3);
          if (expected === 'small') assert.equal(appearance.background, 'rgb(255, 255, 255)');
          if (expected === 'medium') assert.equal(appearance.background, 'rgb(229, 242, 235)');
          if (expected === 'large') assert.equal(appearance.color, 'rgb(255, 255, 255)');
        }
      }

      let lastActionFocused = false;
      for (let tab = 0; tab < 20 && !lastActionFocused; tab += 1) {
        lastActionFocused = await lastAction.evaluate(button => document.activeElement === button);
        if (!lastActionFocused) await page.keyboard.press('Tab');
      }
      assert.equal(lastActionFocused, true, 'Keyboard navigation should reach the final panel action.');
      await page.keyboard.press('Tab');
      const focusAfterLastAction = await panel.evaluate(element => ({
        contained: element.contains(document.activeElement),
        modal: element.matches(':modal'),
        activeTag: document.activeElement?.tagName,
        activeClass: document.activeElement instanceof HTMLElement ? document.activeElement.className : ''
      }));
      assert.equal(focusAfterLastAction.contained, true,
        `Keyboard focus should remain within the modal after the final action: ${JSON.stringify(focusAfterLastAction)}.`);
      const layout = await panel.evaluate(element => {
        const bounds = element.getBoundingClientRect();
        const style = getComputedStyle(element);
        const surface = element.querySelector<HTMLElement>('.money-goal-dialog__surface');
        const header = element.querySelector<HTMLElement>('.money-goal-dialog__persistent-header');
        const scrollRegion = element.querySelector<HTMLElement>('.money-goal-dialog__scroll-region');
        if (!surface || !header || !scrollRegion) throw new Error('Settings panel is missing its shared dialog layout.');
        return {
          left: bounds.left,
          right: bounds.right,
          top: bounds.top,
          bottom: bounds.bottom,
          width: bounds.width,
          height: bounds.height,
          viewportWidth: document.documentElement.clientWidth,
          viewportHeight: document.documentElement.clientHeight,
          position: style.position,
          overflowY: style.overflowY,
          scrollHeight: scrollRegion.scrollHeight,
          clientHeight: scrollRegion.clientHeight,
          scrollTop: scrollRegion.scrollTop,
          scrollWidth: scrollRegion.scrollWidth,
          scrollClientWidth: scrollRegion.clientWidth,
          panelScrollWidth: element.scrollWidth,
          panelClientWidth: element.clientWidth,
          bodyPaddingTop: Number.parseFloat(getComputedStyle(surface).paddingTop),
          bodyPaddingLeft: Number.parseFloat(getComputedStyle(surface).paddingLeft),
          bodyPaddingRight: Number.parseFloat(getComputedStyle(surface).paddingRight),
          scrollPaddingLeft: Number.parseFloat(getComputedStyle(scrollRegion).paddingLeft),
          scrollPaddingRight: Number.parseFloat(getComputedStyle(scrollRegion).paddingRight),
          headerTop: header.getBoundingClientRect().top,
          headerHeight: header.getBoundingClientRect().height,
          textSizeButtonCount: element.querySelectorAll('.settings-text-size__cycle-button').length,
          textSize: (() => {
            const button = element.querySelector<HTMLElement>('.settings-text-size__cycle-button');
            const label = element.querySelector<HTMLElement>('.settings-text-size__cycle-label');
            if (!button || !label) return null;
            return {
              size: button.dataset.textSize,
              label: label.textContent?.trim(),
              ariaLabel: button.getAttribute('aria-label'),
              background: getComputedStyle(button).backgroundColor,
              color: getComputedStyle(button).color,
              marks: button.querySelectorAll('.settings-text-size__cycle-bars i').length
            };
          })()
        };
      });
      assert.ok(layout.left >= 0 && layout.right <= layout.viewportWidth + 1,
        `Settings panel must fit horizontally at ${viewport.width}×${viewport.height}: ${JSON.stringify(layout)}.`);
      assert.ok(layout.top >= 0 && layout.bottom <= layout.viewportHeight + 1,
        `Settings panel must fit vertically at ${viewport.width}×${viewport.height}: ${JSON.stringify(layout)}.`);
      assert.equal(layout.position, 'fixed');
      assert.ok(Math.abs(layout.width - layout.viewportWidth) <= 1);
      assert.ok(Math.abs(layout.height - layout.viewportHeight) <= 1);
      assert.ok(layout.bodyPaddingTop >= 16, 'The panel should keep header content clear of the top safe area.');
      assert.equal(layout.overflowY, 'hidden');
      assert.equal(layout.bodyPaddingLeft >= 20, true, 'The panel should keep consistent horizontal content insets.');
      assert.equal(layout.bodyPaddingRight >= 20, true, 'The panel should keep consistent horizontal content insets.');
      assert.ok(layout.scrollPaddingLeft >= 8 && layout.scrollPaddingRight >= 8,
        'The scrollable body should preserve room for focus outlines at both edges.');
      assert.ok(layout.scrollWidth <= layout.scrollClientWidth,
        `The settings body must not overflow horizontally: ${JSON.stringify(layout)}.`);
      assert.ok(layout.panelScrollWidth <= layout.panelClientWidth,
        `The settings panel must not overflow horizontally: ${JSON.stringify(layout)}.`);
      assert.equal(layout.textSizeButtonCount, 1);
      assert.equal(layout.textSize?.size, 'large');
      assert.equal(layout.textSize?.label, 'Large');
      assert.notEqual(layout.textSize?.background, 'rgb(255, 255, 255)');
      assert.equal(layout.textSize?.color, 'rgb(255, 255, 255)');
      assert.equal(layout.textSize?.marks, 3);

      if (viewport.height === 390) {
        assert.ok(layout.scrollHeight > layout.clientHeight,
          'Largest text on a short viewport should make the panel body scrollable.');
        const finalAction = lastAction;
        await finalAction.scrollIntoViewIfNeeded();
        const finalActionBounds = await finalAction.boundingBox();
        const panelBounds = await panel.boundingBox();
        const headerTopAfterScroll = await panel.locator('.money-goal-dialog__persistent-header').evaluate(
          element => element.getBoundingClientRect().top
        );
        assert.ok(finalActionBounds && panelBounds);
        assert.ok(finalActionBounds.y + finalActionBounds.height <= panelBounds.y + panelBounds.height + 1,
          'The last panel action must be reachable inside its scrollable body.');
        assert.ok(await panel.locator('.money-goal-dialog__scroll-region').evaluate(element => element.scrollTop > 0),
          'Reaching the last panel action should scroll its body.');
        assert.equal(headerTopAfterScroll, layout.headerTop,
          'The heading and Close control should remain fixed while the body scrolls.');
      }

      await page.keyboard.press('Escape');
      await panel.waitFor({ state: 'hidden' });
    }
  } finally {
    const openPanel = page.getByRole('dialog', { name: 'Settings' });
    if (await openPanel.count()) {
      await page.keyboard.press('Escape');
      await openPanel.waitFor({ state: 'hidden' });
    }
    await setPreviewTextSize(page, originalSize);
    await page.setViewportSize(originalViewport);
  }
}

async function waitForDialValue(dial: Locator, expected: string, label: string): Promise<void> {
  const viewport = dial.locator('.time-dial__viewport');
  for (let attempt = 0; attempt < 30; attempt += 1) {
    if (await viewport.getAttribute('aria-valuetext') === expected) return;
    await delay(20);
  }
  assert.equal(await viewport.getAttribute('aria-valuetext'), expected,
    `${label} should select ${expected}.`);
}

async function assertRenderedDialSelection(
  dial: Locator,
  expected: string,
  label: string
): Promise<void> {
  const viewport = dial.locator('.time-dial__viewport');
  const selected = dial.locator('.time-dial__value.is-selected');
  const rendered = await selected.evaluate(element => {
    const scrollport = element.closest<HTMLElement>('.time-dial__viewport');
    if (!scrollport) throw new Error('The selected time value has no scrollport.');
    const valueBounds = element.getBoundingClientRect();
    const viewportBounds = scrollport.getBoundingClientRect();
    const style = getComputedStyle(element);
    return {
      text: element.textContent?.trim() ?? '',
      color: style.color,
      background: style.backgroundColor,
      fullyVisible: valueBounds.top >= viewportBounds.top - 1
        && valueBounds.bottom <= viewportBounds.bottom + 1
    };
  });
  assert.equal(rendered.text, expected, `${label} should render the selected value.`);
  assert.equal(rendered.color, 'rgb(23, 61, 44)', `${label} selected text should remain dark green.`);
  assert.equal(rendered.background, 'rgb(217, 244, 232)', `${label} should keep the pale-green selection.`);
  assert.equal(rendered.fullyVisible, true, `${label} selected value must not be clipped.`);
  assert.equal(await dial.locator('.time-dial__selection').count(), 0,
    `${label} must not cover the value with a separate selection overlay.`);
  assert.equal(await viewport.getAttribute('aria-valuetext'), expected,
    `${label} accessibility value should match the visible selection.`);
}

async function scrollTimeDialTo(dial: Locator, value: string, label: string): Promise<void> {
  const viewport = dial.locator('.time-dial__viewport');
  await viewport.evaluate(() => new Promise<void>(resolve => {
    requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
  }));
  const rowHeight = await viewport.locator('.time-dial__value').first()
    .evaluate(element => element.getBoundingClientRect().height);
  const options = (await viewport.locator('.time-dial__value').allTextContents())
    .map(option => option.trim());
  const index = options.indexOf(value);
  assert.ok(index >= 0, `${label} should contain ${value}.`);
  await viewport.evaluate((element, target) => {
    const scrollport = element as HTMLElement;
    scrollport.scrollTop = target.index * target.rowHeight;
    scrollport.dispatchEvent(new Event('scroll', { bubbles: true }));
  }, { index, rowHeight });
  await waitForDialValue(dial, value, label);
  await assertRenderedDialSelection(dial, value, label);
}

async function verifyDialScrolling(dial: Locator, label: string): Promise<void> {
  const viewport = dial.locator('.time-dial__viewport');
  const initialValue = await viewport.getAttribute('aria-valuetext');
  assert.ok(initialValue, `${label} should expose its current selection.`);
  await assertRenderedDialSelection(dial, initialValue, `${label} before scrolling`);
  const options = (await viewport.locator('.time-dial__value').allTextContents())
    .map(option => option.trim());
  const initialIndex = options.indexOf(initialValue);
  assert.ok(initialIndex >= 0, `${label} current value should be in its rendered options.`);
  const nextValue = options[(initialIndex + 1) % options.length];
  assert.ok(nextValue);
  await scrollTimeDialTo(dial, nextValue, `${label} after scrolling`);
  await scrollTimeDialTo(dial, initialValue, `${label} after restoring the selection`);
}

async function verifyCompletionTimePicker(
  dialog: Locator,
  label: string
): Promise<void> {
  const hourDial = dialog.locator('.time-dial--hour');
  const minuteDial = dialog.locator('.time-dial--minute');
  const periodDial = dialog.locator('.time-dial--period');
  await verifyDialScrolling(hourDial, `${label} hour`);
  const initialMinute = await minuteDial.locator('.time-dial__viewport')
    .getAttribute('aria-valuetext');
  assert.ok(initialMinute);
  await verifyDialScrolling(minuteDial, `${label} minute`);
  const quarterHour = dialog.getByRole('button', { name: 'Set minutes to 45' });
  await quarterHour.click();
  await waitForDialValue(minuteDial, '45', `${label} minute shortcut`);
  assert.equal(await quarterHour.getAttribute('aria-pressed'), 'true');
  await assertRenderedDialSelection(minuteDial, '45', `${label} selected minute shortcut`);
  await scrollTimeDialTo(minuteDial, initialMinute, `${label} restored minute`);

  const periodViewport = periodDial.locator('.time-dial__viewport');
  if (await periodViewport.count() > 0) {
    await verifyDialScrolling(periodDial, `${label} AM/PM`);
    return;
  }

  const periodToggle = dialog.getByRole('group', { name: 'AM / PM' });
  const selectedPeriod = periodToggle.locator('.time-dial__period-option[aria-pressed="true"]');
  const originalValue = (await selectedPeriod.textContent())?.trim();
  assert.ok(originalValue === 'AM' || originalValue === 'PM');
  const original = periodToggle.getByRole('button', { name: originalValue, exact: true });
  const alternateValue = originalValue === 'AM' ? 'PM' : 'AM';
  const alternate = periodToggle.getByRole('button', { name: alternateValue, exact: true });
  await alternate.click();
  assert.equal(await alternate.getAttribute('aria-pressed'), 'true');
  const selectedStyle = await alternate.evaluate(element => ({
    color: getComputedStyle(element).color,
    background: getComputedStyle(element).backgroundColor
  }));
  assert.deepEqual(selectedStyle, {
    color: 'rgb(23, 61, 44)',
    background: 'rgb(217, 244, 232)'
  }, `${label} selected AM/PM should remain visible on its pale-green background.`);
  await original.click();
  assert.equal(await original.getAttribute('aria-pressed'), 'true');
}

async function verifyParticipantGrid(
  page: Page,
  dialog: Locator,
  expectedNames: readonly string[],
  label: string,
  exerciseControls: boolean,
  expectedColumns = 2
): Promise<void> {
  void expectedColumns;
  const opener = dialog.getByRole('button', { name: /^Choose people,/ });
  await opener.waitFor({ state: 'visible' });
  const rowLayout = await opener.evaluate(button => {
    const bounds = button.getBoundingClientRect();
    return {
      viewportWidth: document.documentElement.clientWidth,
      documentWidth: document.documentElement.scrollWidth,
      width: bounds.width,
      chevron: button.querySelector('.rhythm-editor__association-row-chevron')?.textContent?.trim()
    };
  });
  assert.equal(rowLayout.viewportWidth, rowLayout.documentWidth,
    `${label} should not create horizontal page scrolling.`);
  assert.ok(rowLayout.width > 0);
  assert.equal(rowLayout.chevron, '›');
  void expectedNames;

  if (exerciseControls) {
    await opener.click();
    const picker = page.getByRole('dialog', { name: 'Choose people' });
    await picker.waitFor({ state: 'visible' });
    const lee = picker.getByRole('button', { name: 'Lee', exact: true });
    await lee.click();
    assert.equal(await lee.getAttribute('aria-pressed'), 'true');
    await lee.focus();
    await page.keyboard.press('Enter');
    assert.equal(await lee.getAttribute('aria-pressed'), 'false');
    await picker.getByRole('button', { name: 'Cancel' }).click();
  }
}

async function verifyStrengthReviewResponsiveLayout(page: Page): Promise<void> {
  const originalViewport = page.viewportSize() ?? { width: 375, height: 812 };
  const sizeToggle = page.locator('.app-head-settings-trigger');
  const initialTextSizeValue = await sizeToggle.getAttribute('data-text-size');
  if (initialTextSizeValue !== 'small' && initialTextSizeValue !== 'medium' && initialTextSizeValue !== 'large') {
    throw new Error('The preview text-size control is unavailable.');
  }
  const initialTextSize: PreviewTextSize = initialTextSizeValue;

  await page.evaluate(() => {
    const dialog = document.createElement('dialog');
    dialog.className = 'money-goal-dialog strength-guided-dialog dialog--phone-fullscreen';
    dialog.open = true;
    dialog.dataset.strengthReviewLayoutFixture = 'true';
    dialog.style.visibility = 'hidden';
    dialog.style.pointerEvents = 'none';

    const surface = document.createElement('div');
    surface.className = 'money-goal-dialog__surface';
    const body = document.createElement('div');
    body.className = 'strength-dialog-body strength-guided';
    const review = document.createElement('div');
    review.className = 'strength-guided__review';

    const metadata = document.createElement('div');
    metadata.className = 'strength-guided__metadata strength-guided__review-metadata';
    const fields: Array<[string, 'date' | 'time', string]> = [
      ['Workout date', 'date', '2026-11-20'],
      ['Start time', 'time', '23:59']
    ];
    for (const [labelText, type, value] of fields) {
      const label = document.createElement('label');
      label.className = 'strength-form-field';
      label.append(labelText);
      const input = document.createElement('input');
      input.type = type;
      input.value = value;
      label.append(input);
      metadata.append(label);
    }

    const results = document.createElement('section');
    results.className = 'strength-exercise-results';
    const heading = document.createElement('h3');
    heading.textContent = 'Dumbbell press with a deliberately long result title';
    const sets = document.createElement('ol');
    sets.className = 'strength-exercise-results__sets';
    const set = document.createElement('li');
    set.className = 'strength-exercise-results__set strength-exercise-results__set--performed';
    const setNumber = document.createElement('span');
    setNumber.className = 'strength-exercise-results__set-number';
    setNumber.textContent = 'Set 1';
    const setValue = document.createElement('span');
    setValue.className = 'strength-exercise-results__set-value';
    setValue.setAttribute('aria-label', '1,000,000 kg per dumbbell × 100 reps');
    setValue.textContent = '1,000,000 kg × 100 reps';
    const setDelta = document.createElement('span');
    setDelta.className = 'strength-exercise-results__set-delta';
    setDelta.textContent = '▲ +5 kg';
    set.append(setNumber, setValue, setDelta);
    sets.append(set);
    const volume = document.createElement('div');
    volume.className = 'strength-exercise-results__volume';
    const volumeHeading = document.createElement('strong');
    volumeHeading.className = 'strength-exercise-results__volume-heading';
    volumeHeading.textContent = 'Volume (per dumbbell)';
    const grid = document.createElement('div');
    grid.className = 'strength-exercise-results__volume-grid';
    const volumeValues: Array<[string, string, boolean]> = [
      ['Last session', '870,000 lb', false],
      ['This session', '880,000 lb', true]
    ];
    for (const [labelText, valueText, current] of volumeValues) {
      const group = document.createElement('div');
      group.className = `strength-exercise-results__volume-group${current
        ? ' strength-exercise-results__volume-group--current'
        : ''}`;
      const label = document.createElement('span');
      label.className = 'strength-exercise-results__volume-label';
      label.textContent = labelText;
      const value = document.createElement('span');
      value.className = 'strength-exercise-results__volume-value';
      value.textContent = valueText;
      group.append(label);
      if (current) {
        const currentValue = document.createElement('span');
        currentValue.className = 'strength-exercise-results__volume-current';
        currentValue.append(value);
        const delta = document.createElement('span');
        delta.className = 'strength-exercise-results__set-delta';
        delta.textContent = '▲ +10,000 lb';
        currentValue.append(delta);
        group.append(currentValue);
      } else {
        group.append(value);
      }
      grid.append(group);
    }
    volume.append(volumeHeading, grid);
    results.append(heading, sets, volume);
    review.append(metadata, results);
    body.append(review);
    surface.append(body);
    dialog.append(surface);
    document.body.append(dialog);
  });

  try {
    for (const textSize of ['small', 'medium', 'large'] as const) {
      await setPreviewTextSize(page, textSize);
      for (const width of [375, 390, 430] as const) {
        await page.setViewportSize({ width, height: 844 });
        const layout = await page.evaluate(() => {
          const dialog = document.querySelector<HTMLDialogElement>('[data-strength-review-layout-fixture]');
          const metadata = dialog?.querySelector<HTMLElement>('.strength-guided__review-metadata');
          const date = metadata?.querySelector<HTMLElement>('.strength-form-field:nth-child(1)');
          const time = metadata?.querySelector<HTMLElement>('.strength-form-field:nth-child(2)');
          const dateInput = date?.querySelector<HTMLInputElement>('input');
          const timeInput = time?.querySelector<HTMLInputElement>('input');
          const card = dialog?.querySelector<HTMLElement>('.strength-exercise-results');
          const setRow = card?.querySelector<HTMLElement>('.strength-exercise-results__set');
          const setValue = card?.querySelector<HTMLElement>('.strength-exercise-results__set-value');
          const setDelta = card?.querySelector<HTMLElement>('.strength-exercise-results__set-delta');
          const grid = card?.querySelector<HTMLElement>('.strength-exercise-results__volume-grid');
          const previous = grid?.querySelector<HTMLElement>('.strength-exercise-results__volume-group');
          const current = grid?.querySelector<HTMLElement>('.strength-exercise-results__volume-group--current');
          const delta = current?.querySelector<HTMLElement>('.strength-exercise-results__set-delta');
          if (!metadata || !date || !time || !dateInput || !timeInput || !card || !setRow || !setValue
            || !setDelta || !grid || !previous || !current || !delta) {
            throw new Error('Strength review responsive fixture is incomplete.');
          }
          const dateRect = date.getBoundingClientRect();
          const timeRect = time.getBoundingClientRect();
          const dateInputRect = dateInput.getBoundingClientRect();
          const timeInputRect = timeInput.getBoundingClientRect();
          const setRowRect = setRow.getBoundingClientRect();
          const setValueRect = setValue.getBoundingClientRect();
          const setDeltaRect = setDelta.getBoundingClientRect();
          const gridRect = grid.getBoundingClientRect();
          const previousRect = previous.getBoundingClientRect();
          const currentRect = current.getBoundingClientRect();
          const deltaRect = delta.getBoundingClientRect();
          return {
            textSize: document.querySelector('.app-head-settings-trigger')?.getAttribute('data-text-size'),
            dateAndTimeSideBySide: Math.abs(dateRect.top - timeRect.top) <= 1
              && dateRect.right <= timeRect.left + 1,
            inputsFit: dateInputRect.left >= dateRect.left - 1
              && dateInputRect.right <= dateRect.right + 1
              && timeInputRect.left >= timeRect.left - 1
              && timeInputRect.right <= timeRect.right + 1
              && dateInput.scrollWidth <= dateInput.clientWidth + 1
              && timeInput.scrollWidth <= timeInput.clientWidth + 1,
            setRowFits: setRow.scrollWidth <= setRow.clientWidth + 1
              && setValue.scrollWidth <= setValue.clientWidth + 1
              && setValue.textContent === '1,000,000 kg × 100 reps'
              && setValue.getAttribute('aria-label') === '1,000,000 kg per dumbbell × 100 reps'
              && setValueRect.left >= setRowRect.left - 1
              && setValueRect.right <= setRowRect.right + 1
              && setDeltaRect.right <= setRowRect.right + 1,
            volumeFits: card.scrollWidth <= card.clientWidth + 1
              && previousRect.left >= gridRect.left - 1
              && previousRect.right <= gridRect.right + 1
              && currentRect.left > previousRect.left
              && currentRect.right <= gridRect.right + 1
              && deltaRect.left >= currentRect.left - 1
              && deltaRect.right <= currentRect.right + 1,
            documentWidth: document.documentElement.scrollWidth,
            viewportWidth: document.documentElement.clientWidth
          };
        });
        assert.equal(layout.textSize, textSize);
        assert.equal(layout.dateAndTimeSideBySide, true,
          `Workout date and start time should share a row at ${width}px / ${textSize}.`);
        assert.equal(layout.inputsFit, true,
          `Native date/time fields must fit at ${width}px / ${textSize}.`);
        assert.equal(layout.setRowFits, true,
          `Per-dumbbell set rows must remain legible without horizontal overflow at ${width}px / ${textSize}.`);
        assert.equal(layout.volumeFits, true,
          `Long volume values and deltas must wrap within the card at ${width}px / ${textSize}.`);
        assert.equal(layout.documentWidth, width);
        assert.equal(layout.viewportWidth, width);
      }
    }

    await setPreviewTextSize(page, 'large');
    await page.setViewportSize({ width: 320, height: 844 });
    const narrowLayout = await page.locator('[data-strength-review-layout-fixture] .strength-guided__review-metadata')
      .evaluate(metadata => {
        const date = metadata.querySelector<HTMLElement>('.strength-form-field:nth-child(1)');
        const time = metadata.querySelector<HTMLElement>('.strength-form-field:nth-child(2)');
        return Boolean(date && time && time.getBoundingClientRect().top > date.getBoundingClientRect().top);
      });
    assert.equal(narrowLayout, true, 'Date and time should stack at a genuinely narrow width.');
  } finally {
    await page.locator('[data-strength-review-layout-fixture]').evaluate(dialog => dialog.remove());
    await setPreviewTextSize(page, initialTextSize);
    await page.setViewportSize(originalViewport);
  }
}

async function verifyFitnessSessionResumeBannerLayout(page: Page, viewSelector: string): Promise<void> {
  const originalViewport = page.viewportSize() ?? { width: 375, height: 844 };
  const sizeToggle = page.locator('.app-head-settings-trigger');
  const initialTextSize = await sizeToggle.getAttribute('data-text-size') as PreviewTextSize | null;
  assert.ok(initialTextSize === 'small' || initialTextSize === 'medium' || initialTextSize === 'large');
  const fixtureId = `fitness-session-resume-layout-${viewSelector.replace(/[^a-z]+/gi, '-')}`;

  await page.evaluate(({ selector, id }) => {
    const view = document.querySelector<HTMLElement>(selector);
    const summary = view?.querySelector<HTMLElement>('.fitness-score-summary');
    if (!view || !summary) throw new Error(`Could not find a Fitness summary in ${selector}.`);

    const banner = document.createElement('aside');
    banner.id = id;
    banner.className = 'strength-guided-banner fitness-session-resume-banner';
    banner.setAttribute('aria-label', 'Workout in progress');
    banner.innerHTML = `
      <div class="fitness-session-resume-banner__copy">
        <strong class="fitness-session-resume-banner__title">
          A long guided workout title that wraps naturally on narrow mobile screens
        </strong>
        <span class="fitness-session-resume-banner__status">Workout in progress</span>
        <span class="fitness-session-resume-banner__support">Pick up where you left off.</span>
      </div>
      <button type="button" class="btn mini fitness-session-resume-banner__action">Resume</button>
    `;
    summary.insertAdjacentElement('afterend', banner);
  }, { selector: viewSelector, id: fixtureId });

  const banner = page.locator(`#${fixtureId}`);
  const measure = () => banner.evaluate(element => {
    const copy = element.querySelector<HTMLElement>('.fitness-session-resume-banner__copy');
    const title = element.querySelector<HTMLElement>('.fitness-session-resume-banner__title');
    const action = element.querySelector<HTMLElement>('.fitness-session-resume-banner__action');
    if (!copy || !title || !action) throw new Error('The Fitness resume banner fixture is incomplete.');
    const bannerRect = element.getBoundingClientRect();
    const copyRect = copy.getBoundingClientRect();
    const actionRect = action.getBoundingClientRect();
    const lineHeight = Number.parseFloat(getComputedStyle(title).lineHeight);
    return {
      bannerRight: bannerRect.right,
      copyRight: copyRect.right,
      copyWidth: copyRect.width,
      copyBottom: copyRect.bottom,
      actionLeft: actionRect.left,
      actionTop: actionRect.top,
      actionBottom: actionRect.bottom,
      actionRight: actionRect.right,
      actionCenter: (actionRect.top + actionRect.bottom) / 2,
      copyCenter: (copyRect.top + copyRect.bottom) / 2,
      titleWraps: title.getBoundingClientRect().height > lineHeight + 1,
      textFits: [...copy.children].every(child => {
        const text = child as HTMLElement;
        return text.scrollWidth <= text.clientWidth + 1;
      }),
      viewportWidth: document.documentElement.clientWidth,
      documentWidth: document.documentElement.scrollWidth
    };
  });

  try {
    for (const textSize of ['small', 'medium', 'large'] as const) {
      await setPreviewTextSize(page, textSize);
      for (const viewportWidth of [375, 390, 430]) {
        await page.setViewportSize({ width: viewportWidth, height: 844 });
        const layout = await measure();
        assert.ok(layout.titleWraps,
          `The long session title should wrap at ${viewportWidth}px / ${textSize}.`);
        assert.ok(layout.textFits,
          `Banner copy must fit its column at ${viewportWidth}px / ${textSize}.`);
        assert.ok(layout.actionLeft >= layout.copyRight + 8,
          `Resume should stay to the right of the copy at ${viewportWidth}px / ${textSize}.`);
        assert.ok(Math.abs(layout.actionCenter - layout.copyCenter) < 1,
          `Resume should be vertically centered at ${viewportWidth}px / ${textSize}.`);
        assert.ok(layout.actionRight <= layout.bannerRight - 8);
        assert.equal(layout.viewportWidth, viewportWidth);
        assert.equal(layout.documentWidth, viewportWidth);
      }
    }

    await setPreviewTextSize(page, 'large');
    await page.setViewportSize({ width: 280, height: 844 });
    const narrowLayout = await measure();
    assert.ok(narrowLayout.actionTop >= narrowLayout.copyBottom,
      'At very narrow widths, Resume may stack beneath the text.');
    assert.ok(narrowLayout.actionRight <= narrowLayout.bannerRight - 8);
    assert.equal(narrowLayout.viewportWidth, 280);
  } finally {
    await banner.evaluate(element => element.remove());
    await setPreviewTextSize(page, initialTextSize);
    await page.setViewportSize(originalViewport);
  }
}

async function verifyGuidedSetActionSpacing(page: Page, textSize: PreviewTextSize): Promise<void> {
  const originalViewport = page.viewportSize() ?? { width: 375, height: 844 };
  const fixtureId = `guided-set-spacing-${textSize}`;
  assert.equal(await page.locator('.app-head-settings-trigger').getAttribute('data-text-size'), textSize);
  await page.evaluate(id => {
    const dialog = document.createElement('dialog');
    dialog.id = id;
    dialog.className = 'money-goal-dialog strength-guided-dialog';
    dialog.setAttribute('aria-label', 'Guided set spacing verification');
    dialog.innerHTML = `
      <div class="money-goal-dialog__surface">
        <h2>Guided set spacing verification</h2>
        <div class="strength-dialog-body strength-guided">
          <section class="strength-guided__entry" aria-label="Set 1 entry">
            <div class="strength-guided__performance-references">
              <button type="button" class="strength-guided__performance"
                aria-label="Copy values from this workout's last set, Bench Press, to the current set">
                <span>This workout · Last set</span><strong>45 lb × 8</strong>
              </button>
              <div class="strength-guided__performance"><span>Last workout · Set 1</span><strong>40 lb × 8</strong></div>
            </div>
            <div class="strength-guided__inputs" role="group" aria-label="Current set values">
              <div class="strength-guided__input-module">
                <label for="${id}-weight">Weight (lb)</label>
                <input id="${id}-weight" type="number" value="45">
                <div class="strength-guided__steppers">
                  <button type="button" aria-label="Decrease weight by 5 lb">−</button>
                  <button type="button" aria-label="Increase weight by 5 lb">+</button>
                </div>
              </div>
              <div class="strength-guided__input-module">
                <label for="${id}-reps">Reps</label>
                <input id="${id}-reps" type="number" aria-label="Reps" value="8">
                <div class="strength-guided__steppers">
                  <button type="button" aria-label="Decrease reps by 1">−</button>
                  <button type="button" aria-label="Increase reps by 1">+</button>
                </div>
              </div>
            </div>
            <div class="strength-guided__actions">
              <button type="button" class="btn mini strength-guided__confirm">Log set 1</button>
              <div class="strength-guided__secondary-actions">
                <button type="button" class="btn mini ghost">Skip set</button>
                <div>
                  <button type="button" class="btn mini ghost">Next exercise</button>
                  <p class="strength-guided__up-next">Up next · Row</p>
                </div>
              </div>
            </div>
          </section>
          <div class="strength-guided__footer">
            <div class="strength-guided__footer-actions">
              <button type="button" class="btn mini ghost strength-guided__notes-button">Notes</button>
            </div>
          </div>
        </div>
      </div>
    `;
    document.body.append(dialog);
    dialog.showModal();
  }, fixtureId);

  try {
    const dialog = page.locator(`#${fixtureId}`);
    for (const width of [375, 390, 430] as const) {
      await page.setViewportSize({ width, height: 390 });
      const layout = await dialog.evaluate(element => {
        const inputs = element.querySelector<HTMLElement>('.strength-guided__inputs');
        const actions = element.querySelector<HTMLElement>('.strength-guided__actions');
        const confirm = element.querySelector<HTMLButtonElement>('.strength-guided__confirm');
        const scrollRegion = element.querySelector<HTMLElement>('.strength-dialog-body.strength-guided');
        const activeReference = element.querySelector<HTMLButtonElement>('button.strength-guided__performance');
        const inactiveReference = element.querySelector<HTMLElement>('div.strength-guided__performance');
        if (!inputs || !actions || !confirm || !scrollRegion || !activeReference || !inactiveReference) {
          throw new Error('Guided set spacing fixture is missing its input, action, or scroll region.');
        }
        const visualStyle = (reference: HTMLElement) => {
          const style = getComputedStyle(reference);
          const rect = reference.getBoundingClientRect();
          return {
            display: style.display,
            width: rect.width,
            height: rect.height,
            padding: style.padding,
            border: style.border,
            borderRadius: style.borderRadius,
            backgroundColor: style.backgroundColor,
            color: style.color,
            fontFamily: style.fontFamily,
            fontSize: style.fontSize,
            fontWeight: style.fontWeight,
            lineHeight: style.lineHeight
          };
        };
        return {
          viewportWidth: document.documentElement.clientWidth,
          documentWidth: document.documentElement.scrollWidth,
          inputBottom: inputs.getBoundingClientRect().bottom,
          actionTop: actions.getBoundingClientRect().top,
          buttonHeight: confirm.getBoundingClientRect().height,
          targetGap: (() => {
            const buttonHeight = Number.parseFloat(getComputedStyle(confirm).minHeight);
            const textScale = Number.parseFloat(
              getComputedStyle(document.documentElement).getPropertyValue('--app-text-scale')
            );
            return Math.max(buttonHeight, Math.min(buttonHeight * textScale, buttonHeight + 8));
          })(),
          scrollHeight: scrollRegion.scrollHeight,
          clientHeight: scrollRegion.clientHeight,
          overflowY: getComputedStyle(scrollRegion).overflowY,
          actionableReference: visualStyle(activeReference),
          inactiveReference: visualStyle(inactiveReference)
        };
      });
      const gap = layout.actionTop - layout.inputBottom;
      assert.equal(layout.viewportWidth, width);
      assert.equal(layout.documentWidth, width,
        `Guided set controls must not overflow at ${width}px / ${textSize} text.`);
      assert.ok(Math.abs(gap - layout.targetGap) < 0.5,
        `Guided action gap should scale with text size at ${width}px / ${textSize} text: ${JSON.stringify({ ...layout, gap })}.`);
      assert.ok(Math.abs(gap - layout.buttonHeight) <= 10,
        `Guided action gap should remain close to the Log set button height at ${width}px / ${textSize} text: ${JSON.stringify({ ...layout, gap })}.`);
      assert.ok(layout.scrollHeight > layout.clientHeight,
        `Guided actions should remain in a scrollable document at ${width}px / ${textSize} text.`);
      assert.equal(layout.overflowY, 'auto');
      assert.deepEqual(layout.actionableReference, layout.inactiveReference,
        `Actionable and inactive performance references must retain the same appearance at ${width}px / ${textSize} text.`);
      const referenceButton = dialog.getByRole('button', {
        name: "Copy values from this workout's last set, Bench Press, to the current set"
      });
      await referenceButton.focus();
      await page.keyboard.press('Enter');
      const referenceFocus = await referenceButton.evaluate(button => {
        const style = getComputedStyle(button);
        return {
          focused: document.activeElement === button,
          visible: button.matches(':focus-visible'),
          outlineStyle: style.outlineStyle,
          outlineWidth: style.outlineWidth
        };
      });
      assert.deepEqual(referenceFocus, {
        focused: true,
        visible: true,
        outlineStyle: 'solid',
        outlineWidth: '2px'
      });

      await dialog.getByRole('button', { name: 'Decrease weight by 5 lb' }).focus();
      for (const actionName of [
        'Increase weight by 5 lb',
        'Reps',
        'Decrease reps by 1',
        'Increase reps by 1',
        'Log set 1',
        'Skip set',
        'Next exercise',
        'Notes'
      ]) {
        await page.keyboard.press('Tab');
        const focusedAction = await dialog.evaluate(element => {
          const active = document.activeElement as HTMLElement | null;
          const region = element.querySelector<HTMLElement>('.strength-dialog-body.strength-guided');
          if (!active || !region) throw new Error('Guided action focus escaped its scroll region.');
          const activeRect = active.getBoundingClientRect();
          const regionRect = region.getBoundingClientRect();
          return {
            name: active.getAttribute('aria-label') ?? active.textContent?.trim(),
            visible: activeRect.top >= regionRect.top - 1 && activeRect.bottom <= regionRect.bottom + 1,
            scrollTop: region.scrollTop
          };
        });
        assert.equal(focusedAction.name, actionName,
          `Keyboard order should reach ${actionName} at ${width}px / ${textSize} text.`);
        assert.equal(focusedAction.visible, true,
          `${actionName} should scroll into view at ${width}px / ${textSize} text.`);
      }
    }
  } finally {
    await page.locator(`#${fixtureId}`).evaluate(element => {
      const dialog = element as HTMLDialogElement;
      if (dialog.open) dialog.close();
      dialog.remove();
    });
    await page.setViewportSize(originalViewport);
  }
}

async function verifyGuidedRhythmChoiceLayout(page: Page, textSize: PreviewTextSize): Promise<void> {
  const originalViewport = page.viewportSize() ?? { width: 375, height: 844 };
  const fixtureId = `guided-rhythm-choice-${textSize}`;
  assert.equal(await page.locator('.app-head-settings-trigger').getAttribute('data-text-size'), textSize);
  await page.evaluate(id => {
    const dialog = document.createElement('dialog');
    dialog.id = id;
    dialog.className = 'money-goal-dialog strength-guided-dialog';
    dialog.setAttribute('aria-label', 'Guided Rhythm choice verification');
    dialog.innerHTML = `
      <div class="money-goal-dialog__surface">
        <h2>Finish &amp; review</h2>
        <div class="strength-dialog-body strength-guided">
          <div class="strength-guided__review">
            <fieldset class="strength-rhythm-completion" aria-label="Count toward a Rhythm">
              <legend class="sr-only">Workout completion</legend>
              <label class="strength-form-field strength-rhythm-completion__field" for="${id}-rhythm">
                <span>Count toward a Rhythm</span>
                <select id="${id}-rhythm">
                  <option value="">Choose a Rhythm</option>
                  <option value="strength">Strength training</option>
                </select>
              </label>
              <label class="checkbox-tile-options__tile strength-rhythm-completion__workout-only">
                <input type="checkbox">
                <span class="strength-rhythm-completion__workout-only-copy">
                  <span>Workout only</span>
                  <small>Save without completing a Rhythm.</small>
                </span>
              </label>
            </fieldset>
            <div class="money-goal-dialog__actions">
              <button type="button" class="btn mini ghost">Return to workout</button>
              <button type="button" class="btn mini">Finish &amp; save</button>
            </div>
          </div>
        </div>
      </div>
    `;
    document.body.append(dialog);
    dialog.showModal();
  }, fixtureId);

  try {
    const dialog = page.locator(`#${fixtureId}`);
    const rhythmSelect = dialog.locator('select');
    const workoutOnly = dialog.locator('.strength-rhythm-completion__workout-only');
    for (const width of [375, 390, 430] as const) {
      await page.setViewportSize({ width, height: 390 });
      const layout = await dialog.evaluate(element => {
        const group = element.querySelector<HTMLElement>('.strength-rhythm-completion');
        const field = element.querySelector<HTMLElement>('.strength-rhythm-completion__field');
        const select = element.querySelector<HTMLSelectElement>('select');
        const tile = element.querySelector<HTMLElement>('.strength-rhythm-completion__workout-only');
        const tileCopy = element.querySelector<HTMLElement>('.strength-rhythm-completion__workout-only-copy');
        if (!group || !field || !select || !tile || !tileCopy) {
          throw new Error('Guided Rhythm choice fixture is missing its controls.');
        }
        return {
          viewportWidth: document.documentElement.clientWidth,
          documentWidth: document.documentElement.scrollWidth,
          groupWidth: group.clientWidth,
          groupScrollWidth: group.scrollWidth,
          fieldWidth: field.getBoundingClientRect().width,
          selectWidth: select.getBoundingClientRect().width,
          tileWidth: tile.getBoundingClientRect().width,
          tileScrollWidth: tile.scrollWidth,
          copyWidth: tileCopy.getBoundingClientRect().width,
          selectedFontSize: getComputedStyle(select).fontSize,
          tileTextSize: getComputedStyle(tileCopy).fontSize
        };
      });
      assert.equal(layout.viewportWidth, width);
      assert.equal(layout.documentWidth, width,
        `Guided Rhythm choices must not create horizontal page overflow at ${width}px / ${textSize} text.`);
      assert.ok(layout.groupWidth > 0 && layout.groupScrollWidth <= layout.groupWidth,
        `The Rhythm choice group must fit at ${width}px / ${textSize} text.`);
      assert.equal(layout.fieldWidth, layout.groupWidth);
      assert.equal(layout.selectWidth, layout.fieldWidth);
      assert.equal(layout.tileWidth, layout.groupWidth);
      assert.ok(layout.tileScrollWidth <= layout.tileWidth,
        `Workout-only copy must wrap inside its tile at ${width}px / ${textSize} text.`);
      assert.ok(layout.copyWidth > 0);
      assert.ok(Number.parseFloat(layout.selectedFontSize) > 0);
      assert.ok(Number.parseFloat(layout.tileTextSize) > 0);

      await rhythmSelect.focus();
      assert.deepEqual(await rhythmSelect.evaluate(select => ({
        active: document.activeElement === select,
        visible: select.matches(':focus-visible'),
        outlineStyle: getComputedStyle(select).outlineStyle
      })), { active: true, visible: true, outlineStyle: 'solid' },
      `The Rhythm dropdown must retain its visible focus indicator at ${width}px / ${textSize} text.`);
      const checkbox = workoutOnly.locator('input');
      await checkbox.focus();
      assert.equal(await checkbox.evaluate(input => document.activeElement === input), true,
        `Workout only must be keyboard-focusable at ${width}px / ${textSize} text.`);
      assert.equal(await workoutOnly.evaluate(tile => getComputedStyle(tile).outlineStyle), 'solid',
        `Workout only must have a visible keyboard focus ring at ${width}px / ${textSize} text.`);
    }
  } finally {
    await page.locator(`#${fixtureId}`).evaluate(element => {
      const dialog = element as HTMLDialogElement;
      if (dialog.open) dialog.close();
      dialog.remove();
    });
    await page.setViewportSize(originalViewport);
  }
}

async function verifyToolZoneResponsiveLayout(page: Page, name: string): Promise<void> {
  const zone = page.getByRole('region', { name });
  const purposeSizes = new Map<PreviewTextSize, number>();

  for (const size of ['small', 'medium', 'large'] as const) {
    await setPreviewTextSize(page, size);
    for (const width of [375, 390, 430] as const) {
      await page.setViewportSize({ width, height: 812 });
      const metrics = await zone.evaluate(element => {
        const header = element.querySelector<HTMLElement>('.tool-zone__header');
        const icon = element.querySelector<HTMLElement>('.tool-zone__icon');
        const purpose = element.querySelector<HTMLElement>('.tool-zone__purpose');
        const intro = element.querySelector<HTMLElement>('.tool-zone__intro');
        const subtitle = element.querySelector<HTMLElement>('.tool-zone__subtitle');
        const actions = element.querySelector<HTMLElement>('.tool-zone__actions');
        const footnote = element.querySelector<HTMLElement>('.tool-zone__footnote');
        if (!header || !icon || !purpose || !intro || !subtitle || !footnote) {
          throw new Error('ToolZone is missing its expected accessible content.');
        }
        const intersects = (first: DOMRect, second: DOMRect) =>
          first.left < second.right && first.right > second.left
          && first.top < second.bottom && first.bottom > second.top;
        const zoneRect = element.getBoundingClientRect();
        const actionRect = actions?.getBoundingClientRect();
        const introRect = intro.getBoundingClientRect();
        const iconRect = icon.getBoundingClientRect();
        return {
          viewportWidth: document.documentElement.clientWidth,
          documentWidth: document.documentElement.scrollWidth,
          zoneWidth: zoneRect.width,
          zoneRight: zoneRect.right,
          background: getComputedStyle(element).backgroundColor,
          backgroundToken: getComputedStyle(document.documentElement)
            .getPropertyValue('--tend-tool-zone-background').trim(),
          borderColor: getComputedStyle(element).borderTopColor,
          borderWidth: getComputedStyle(element).borderTopWidth,
          iconWidth: iconRect.width,
          iconHeight: iconRect.height,
          purposeColor: getComputedStyle(purpose).color,
          purposeFontSize: Number.parseFloat(getComputedStyle(purpose).fontSize),
          subtitleColor: getComputedStyle(subtitle).color,
          subtitleWidth: subtitle.clientWidth,
          subtitleScrollWidth: subtitle.scrollWidth,
          footnoteColor: getComputedStyle(footnote).color,
          footnoteWidth: footnote.clientWidth,
          footnoteScrollWidth: footnote.scrollWidth,
          actionOverlapsIntro: actionRect ? intersects(actionRect, introRect) : false,
          actionOverlapsIcon: actionRect ? intersects(actionRect, iconRect) : false,
          headerHeight: header.getBoundingClientRect().height
        };
      });

      assert.equal(metrics.viewportWidth, width);
      assert.equal(metrics.documentWidth, width,
        `ToolZone must not cause horizontal overflow at ${width}px / ${size}.`);
      assert.ok(metrics.zoneWidth > 0 && metrics.zoneRight <= width + 1);
      assert.equal(metrics.background, 'rgb(238, 242, 247)', `Unexpected ToolZone background at ${width}px / ${size}: ${JSON.stringify(metrics)}`);
      assert.equal(metrics.backgroundToken, '#EEF2F7');
      assert.equal(metrics.borderColor, 'rgb(215, 223, 233)');
      assert.equal(metrics.borderWidth, '1px');
      assert.equal(metrics.iconWidth, 22);
      assert.equal(metrics.iconHeight, 22);
      assert.equal(metrics.purposeColor, 'rgb(74, 107, 148)');
      assert.equal(metrics.subtitleColor, 'rgb(70, 89, 111)');
      assert.equal(metrics.footnoteColor, 'rgb(70, 89, 111)');
      assert.ok(metrics.subtitleWidth > 0 && metrics.subtitleScrollWidth <= metrics.subtitleWidth);
      assert.ok(metrics.footnoteWidth > 0 && metrics.footnoteScrollWidth <= metrics.footnoteWidth);
      assert.equal(metrics.actionOverlapsIntro, false,
        `ToolZone actions must wrap without overlapping copy at ${width}px / ${size}.`);
      assert.equal(metrics.actionOverlapsIcon, false);
      assert.ok(metrics.headerHeight > 0);
      purposeSizes.set(size, metrics.purposeFontSize);
    }
  }

  assert.ok(purposeSizes.get('small')! < purposeSizes.get('medium')!);
  assert.ok(purposeSizes.get('medium')! < purposeSizes.get('large')!);
}

async function verifyBodyToolPalette(
  page: Page,
  {
    settingsButtonName,
    settingsDialogName,
    settingsCloseName,
    mapName
  }: {
    settingsButtonName: string;
    settingsDialogName: string;
    settingsCloseName: string;
    mapName: string;
  }
): Promise<void> {
  const previousViewport = page.viewportSize();
  await page.setViewportSize({ width: 1280, height: 1000 });
  const zone = page.getByRole('region', { name: 'Body insights' });
  const toolbar = zone.getByRole('group', { name: 'Body map view' });
  const front = toolbar.getByRole('button', { name: 'Front' });
  const back = toolbar.getByRole('button', { name: 'Back' });
  const controlColors = async (control: typeof front) => control.evaluate(button => {
    const style = getComputedStyle(button);
    return {
      background: style.backgroundColor,
      border: style.borderColor,
      color: style.color
    };
  });

  const selectedControlColors = await controlColors(front);
  assert.deepEqual(selectedControlColors, {
    background: 'rgb(227, 235, 244)',
    border: 'rgb(74, 107, 148)',
    color: 'rgb(74, 107, 148)'
  });
  assert.ok(contrastRatio(selectedControlColors.color, selectedControlColors.background) >= 4.5,
    'Selected blue control text must meet WCAG AA contrast against its actual background.');
  assert.deepEqual(await controlColors(back), {
    background: 'rgba(0, 0, 0, 0)',
    border: 'rgb(215, 223, 233)',
    color: 'rgb(70, 89, 111)'
  });

  await back.hover();
  assert.deepEqual(await controlColors(back), {
    background: 'rgb(227, 235, 244)',
    border: 'rgb(74, 107, 148)',
    color: 'rgb(74, 107, 148)'
  });
  await front.focus();
  await page.keyboard.press('Tab');
  assert.equal(await back.evaluate(button => button === document.activeElement), true);
  const controlFocus = await back.evaluate(button => {
    const style = getComputedStyle(button);
    return { width: style.outlineWidth, color: style.outlineColor };
  });
  assert.deepEqual(controlFocus, { width: '2px', color: 'rgb(74, 107, 148)' });

  const map = zone.getByRole('group', { name: mapName });
  const selectedPath = map.locator('.strength-body-muscle[aria-pressed="true"]').first();
  const selectedRow = zone.locator('.strength-muscle-row[aria-pressed="true"]').first();
  assert.equal(await selectedPath.getAttribute('fill'), 'var(--score-neutral)');
  const selectedPathStyle = await selectedPath.evaluate(path => {
    const style = getComputedStyle(path);
    return { fill: style.fill, stroke: style.stroke, strokeWidth: style.strokeWidth };
  });
  assert.deepEqual(selectedPathStyle, {
    fill: 'rgb(74, 107, 148)',
    stroke: 'rgb(47, 74, 110)',
    strokeWidth: '2px'
  });

  const silhouettePath = zone.locator('.strength-body-svg > g[aria-hidden="true"] path').first();
  const silhouetteStyle = await silhouettePath.evaluate(path => {
    const style = getComputedStyle(path);
    return { fill: style.fill, stroke: style.stroke };
  });
  assert.deepEqual(silhouetteStyle, {
    fill: 'rgb(215, 224, 238)',
    stroke: 'rgb(179, 194, 217)'
  });

  const unselectedPath = map.locator('.strength-body-muscle[aria-pressed="false"]').first();
  const scoredFill = await unselectedPath.evaluate(path => {
    const originalFill = path.getAttribute('fill');
    path.setAttribute('fill', 'var(--score-green)');
    const fill = getComputedStyle(path).fill;
    if (originalFill === null) path.removeAttribute('fill');
    else path.setAttribute('fill', originalFill);
    return fill;
  });
  assert.equal(scoredFill, 'rgb(18, 183, 106)',
    'Selection styling must preserve a scored muscle fill.');

  const selectedRowStyle = await selectedRow.evaluate(row => {
    const style = getComputedStyle(row);
    return { background: style.backgroundColor, border: style.borderColor };
  });
  assert.deepEqual(selectedRowStyle, {
    background: 'rgb(227, 235, 244)',
    border: 'rgb(215, 223, 233)'
  });
  const unavailableStatus = zone.locator('.strength-muscle-row__status--unavailable').first();
  assert.equal(await unavailableStatus.evaluate(status => getComputedStyle(status).backgroundColor),
    'rgb(115, 128, 120)');

  await unselectedPath.scrollIntoViewIfNeeded();
  const hoverPoint = await unselectedPath.evaluate(element => {
    const path = element as SVGPathElement;
    const svg = path.ownerSVGElement;
    if (!svg) throw new Error('Body map region must belong to an SVG.');
    const bounds = path.getBBox();
    for (let row = 1; row < 10; row += 1) {
      for (let column = 1; column < 10; column += 1) {
        const point = svg.createSVGPoint();
        point.x = bounds.x + bounds.width * column / 10;
        point.y = bounds.y + bounds.height * row / 10;
        if (path.isPointInFill(point)) {
          const matrix = path.getScreenCTM();
          if (!matrix) throw new Error('Body map region has no screen transform.');
          const screenPoint = point.matrixTransform(matrix);
          return { x: screenPoint.x, y: screenPoint.y };
        }
      }
    }
    throw new Error('Could not find a hit point inside the body map region.');
  });
  await page.mouse.move(hoverPoint.x, hoverPoint.y);
  assert.equal(await unselectedPath.evaluate(path => getComputedStyle(path).stroke),
    'rgb(74, 107, 148)');

  const unselectedRow = zone.locator('.strength-muscle-row[aria-pressed="false"]').first();
  await unselectedRow.hover();
  assert.equal(await unselectedRow.evaluate(row => getComputedStyle(row).backgroundColor),
    'rgb(227, 235, 244)');
  await back.click();
  assert.equal(await back.getAttribute('aria-pressed'), 'true');
  assert.equal(await controlColors(back).then(style => style.color), 'rgb(74, 107, 148)');
  await front.click();
  assert.equal(await front.getAttribute('aria-pressed'), 'true');

  await back.focus();
  let selectedRowFocused = false;
  for (let attempt = 0; attempt < 20; attempt += 1) {
    if (await selectedRow.evaluate(row => row === document.activeElement)) {
      selectedRowFocused = true;
      break;
    }
    await page.keyboard.press('Tab');
  }
  assert.equal(selectedRowFocused, true, 'Keyboard tab order should reach the selected muscle row.');
  const rowFocus = await selectedRow.evaluate(row => {
    const style = getComputedStyle(row);
    return { width: style.outlineWidth, color: style.outlineColor };
  });
  assert.deepEqual(rowFocus, { width: '2px', color: 'rgb(74, 107, 148)' });

  const settings = zone.getByRole('button', { name: settingsButtonName });
  await settings.hover();
  const settingsHover = await settings.evaluate(button => {
    const style = getComputedStyle(button);
    return { background: style.backgroundColor, border: style.borderColor, color: style.color };
  });
  assert.deepEqual(settingsHover, {
    background: 'rgb(227, 235, 244)',
    border: 'rgb(74, 107, 148)',
    color: 'rgb(74, 107, 148)'
  });
  await settings.click();
  await page.getByRole('dialog', { name: settingsDialogName }).waitFor();
  assert.equal(await settings.getAttribute('aria-expanded'), 'true');
  const settingsOpen = await settings.evaluate(button => {
    const style = getComputedStyle(button);
    return { background: style.backgroundColor, border: style.borderColor, color: style.color };
  });
  assert.deepEqual(settingsOpen, {
    background: 'rgb(227, 235, 244)',
    border: 'rgb(74, 107, 148)',
    color: 'rgb(74, 107, 148)'
  });
  await page.getByRole('button', { name: settingsCloseName }).click();
  assert.equal(await settings.getAttribute('aria-expanded'), 'false');

  const logAction = zone.getByRole('button', { name: /^Log / }).first();
  if (await logAction.count()) {
    assert.deepEqual(await logAction.evaluate(button => {
      const style = getComputedStyle(button);
      return { background: style.backgroundColor, border: style.borderColor, color: style.color };
    }), {
      background: 'rgba(0, 0, 0, 0)',
      border: 'rgb(74, 107, 148)',
      color: 'rgb(74, 107, 148)'
    });
  }

  if (previousViewport) await page.setViewportSize(previousViewport);
}

async function verifyFinanceGoalToolPalette(page: Page): Promise<void> {
  const zone = page.getByRole('region', { name: 'Progress tracker' });
  const addButton = zone.locator('.tool-zone__actions .btn').first();
  assert.deepEqual(await addButton.evaluate(button => {
    const style = getComputedStyle(button);
    return { background: style.backgroundColor, border: style.borderColor, color: style.color };
  }), {
    background: 'rgba(0, 0, 0, 0)',
    border: 'rgb(74, 107, 148)',
    color: 'rgb(74, 107, 148)'
  });

  const progressTrack = zone.locator('.goal-progress__track').first();
  const progressFill = progressTrack.locator(':scope > span');
  await progressFill.waitFor({ state: 'visible' });
  const progressColors = await progressTrack.evaluate(track => ({
    background: getComputedStyle(track).backgroundColor,
    fill: getComputedStyle(track.querySelector(':scope > span')!).backgroundColor
  }));
  assert.deepEqual(progressColors, {
    background: 'rgb(227, 235, 244)',
    fill: 'rgb(74, 107, 148)'
  });

  const goalCard = zone.locator('.goal-card').first();
  assert.equal(await goalCard.evaluate(card => getComputedStyle(card).borderColor),
    'rgb(215, 223, 233)');
  assert.equal(await zone.locator(
    '.goal-card__support, .finance-goal-details__support, .finance-goal-rhythm-links'
  ).count(), 0);
  const goalTitle = (await goalCard.getByRole('heading').innerText()).trim();
  assert.ok(goalTitle, 'The progress tracker should show a titled goal.');
  const checkInButton = goalCard.getByRole('button', { name: 'Check in' });
  const detailsButton = goalCard.getByRole('button', { name: `View details for ${goalTitle}` });
  assert.equal(await checkInButton.isVisible(), true);
  assert.equal(await detailsButton.isVisible(), true);
  await checkInButton.focus();
  await page.keyboard.press('Tab');
  assert.equal(await detailsButton.evaluate(button => button === document.activeElement), true);
  assert.equal(await detailsButton.evaluate(button => getComputedStyle(button).color),
    'rgb(74, 107, 148)');
  assert.equal(await detailsButton.evaluate(button => getComputedStyle(button).outlineColor),
    'rgb(74, 107, 148)');
  assert.equal(await detailsButton.evaluate(button => getComputedStyle(button).outlineWidth), '2px');

  const typeBadge = zone.locator('.goal-card__type').first();
  const badgeColors = await typeBadge.evaluate(badge => {
    const style = getComputedStyle(badge);
    return {
      background: style.backgroundColor,
      border: style.borderColor,
      color: style.color
    };
  });
  assert.deepEqual(badgeColors, {
    background: 'rgb(227, 235, 244)',
    border: 'rgb(215, 223, 233)',
    color: 'rgb(74, 107, 148)'
  });
}

async function verifyFinanceGoalDetailsPalette(page: Page, goalTitle: string): Promise<void> {
  const details = page.getByRole('dialog', { name: goalTitle });
  const palette = await details.evaluate(dialog => {
    const zone = dialog.querySelector<HTMLElement>('.finance-goal-details__tool-zone');
    const progressTrack = zone?.querySelector<HTMLElement>('.goal-progress__track');
    const progressFill = progressTrack?.querySelector<HTMLElement>(':scope > span');
    const timeline = zone?.querySelector<HTMLElement>('.goal-timeline');
    const plannedLine = timeline?.querySelector<SVGLineElement>('.goal-timeline__planned');
    const actualPoint = timeline?.querySelector<SVGCircleElement>('.goal-timeline__actual');
    const checkIns = zone?.querySelector<HTMLElement>('.goal-check-ins');
    const correctionHistory = zone?.querySelector<HTMLElement>('.goal-correction-history');
    const primaryAction = zone?.querySelector<HTMLElement>('.goal-footer .btn:not(.ghost)');
    const card = zone?.querySelector<HTMLElement>('.goal-card');
    if (!zone || !timeline || !plannedLine || !checkIns || !primaryAction || !card) {
      throw new Error('Finance goal insights is missing its expected progress, chart, history, or actions.');
    }
    return {
      zoneBackground: getComputedStyle(zone).backgroundColor,
      zoneBorder: getComputedStyle(zone).borderTopColor,
      goalCardBorderStyle: getComputedStyle(card).borderTopStyle,
      progressTrack: progressTrack ? getComputedStyle(progressTrack).backgroundColor : null,
      progressFill: progressFill ? getComputedStyle(progressFill).backgroundColor : null,
      timelineBackground: getComputedStyle(timeline).backgroundColor,
      timelineBorder: getComputedStyle(timeline).borderTopColor,
      plannedLine: getComputedStyle(plannedLine).stroke,
      actualPointFill: actualPoint ? getComputedStyle(actualPoint).fill : null,
      actualPointStroke: actualPoint ? getComputedStyle(actualPoint).stroke : null,
      observedLegendBorder: getComputedStyle(timeline.querySelector('.goal-timeline__legend i.is-observed')!).borderTopColor,
      checkInsBackground: getComputedStyle(checkIns).backgroundColor,
      checkInsBorder: getComputedStyle(checkIns).borderTopColor,
      correctionHistory: correctionHistory
        ? {
            background: getComputedStyle(correctionHistory).backgroundColor,
            border: getComputedStyle(correctionHistory).borderTopColor
          }
        : null,
      primaryActionBackground: getComputedStyle(primaryAction).backgroundColor,
      primaryActionColor: getComputedStyle(primaryAction).color,
      isWholeModalWrapped: dialog.querySelector('.money-goal-dialog__surface > .tool-zone') !== null,
      legacyRhythmUiCount: dialog.querySelectorAll(
        '.goal-card__support, .finance-goal-details__support, .finance-goal-rhythm-links'
      ).length
    };
  });
  assert.deepEqual(palette, {
    zoneBackground: 'rgb(238, 242, 247)',
    zoneBorder: 'rgb(215, 223, 233)',
    goalCardBorderStyle: 'none',
    progressTrack: palette.progressTrack === null ? null : 'rgb(227, 235, 244)',
    progressFill: palette.progressFill === null ? null : 'rgb(74, 107, 148)',
    timelineBackground: 'rgb(227, 235, 244)',
    timelineBorder: 'rgb(215, 223, 233)',
    plannedLine: 'rgb(74, 107, 148)',
    actualPointFill: palette.actualPointFill === null ? null : 'rgb(227, 235, 244)',
    actualPointStroke: palette.actualPointStroke === null ? null : 'rgb(74, 107, 148)',
    observedLegendBorder: 'rgb(74, 107, 148)',
    checkInsBackground: 'rgb(227, 235, 244)',
    checkInsBorder: 'rgb(215, 223, 233)',
    correctionHistory: palette.correctionHistory
      ? { background: 'rgb(227, 235, 244)', border: 'rgb(215, 223, 233)' }
      : null,
    primaryActionBackground: 'rgb(74, 107, 148)',
    primaryActionColor: 'rgb(255, 255, 255)',
    isWholeModalWrapped: false,
    legacyRhythmUiCount: 0
  });
  assert.equal(await details.getByRole('button', { name: /supporting Rhythm/i }).count(), 0);
  assert.equal(await details.getByText(/Supporting Rhythms/i).count(), 0);
  const correctionLink = details.locator('.goal-check-ins .goal-text-button').first();
  const focusTarget = await correctionLink.count()
    ? correctionLink
    : details.locator('.goal-footer .btn:not(.ghost)');
  await details.getByRole('button', { name: 'Close goal details' }).focus();
  let focusTargetReached = false;
  for (let attempt = 0; attempt < 20; attempt += 1) {
    await page.keyboard.press('Tab');
    if (await focusTarget.evaluate(button => button === document.activeElement)) {
      focusTargetReached = true;
      break;
    }
  }
  assert.equal(focusTargetReached, true, 'Keyboard focus should reach the goal action inside the modal.');
  if (await correctionLink.count()) {
    assert.equal(await correctionLink.evaluate(button => getComputedStyle(button).color), 'rgb(74, 107, 148)');
    assert.equal(await correctionLink.evaluate(button => getComputedStyle(button).outlineColor), 'rgb(74, 107, 148)');
  } else {
    assert.equal(await focusTarget.evaluate(button => getComputedStyle(button).outlineColor), 'rgb(74, 107, 148)');
  }
  assert.equal(await details.getByRole('button', { name: 'Close goal details' }).isVisible(), true);
}

async function verifyFinanceCheckInPalette(page: Page, viewportWidth: number): Promise<void> {
  const dialog = page.getByRole('dialog', { name: 'Record balance check-in' });
  const palette = await dialog.evaluate(element => {
    const zone = element.querySelector<HTMLElement>('.finance-check-in-tool-zone');
    const purpose = zone?.querySelector<HTMLElement>('.tool-zone__purpose');
    const primaryAction = zone?.querySelector<HTMLElement>('.money-goal-dialog__actions .btn:not(.ghost)');
    const scrollRegion = element.querySelector<HTMLElement>('.money-goal-dialog__scroll-region');
    const close = element.querySelector<HTMLElement>('.money-goal-dialog__close');
    if (!zone || !purpose || !primaryAction || !scrollRegion || !close) {
      throw new Error('Finance check-in is missing its shared blue zone, actions, or dialog controls.');
    }
    scrollRegion.focus();
    const dialogRect = element.getBoundingClientRect();
    const closeStyle = getComputedStyle(close);
    return {
      zoneBackground: getComputedStyle(zone).backgroundColor,
      zoneBorder: getComputedStyle(zone).borderTopColor,
      purposeColor: getComputedStyle(purpose).color,
      actionBackground: getComputedStyle(primaryAction).backgroundColor,
      actionColor: getComputedStyle(primaryAction).color,
      scrollRegionOutline: getComputedStyle(scrollRegion).outlineStyle,
      position: getComputedStyle(element).position,
      width: dialogRect.width,
      height: dialogRect.height,
      closePosition: closeStyle.position,
      closeTop: closeStyle.top,
      closeRight: closeStyle.right
    };
  });
  assert.deepEqual(palette, {
    zoneBackground: 'rgb(238, 242, 247)',
    zoneBorder: 'rgb(215, 223, 233)',
    purposeColor: 'rgb(74, 107, 148)',
    actionBackground: 'rgb(74, 107, 148)',
    actionColor: 'rgb(255, 255, 255)',
    scrollRegionOutline: 'none',
    position: 'fixed',
    width: viewportWidth,
    height: 844,
    closePosition: 'fixed',
    closeTop: '8px',
    closeRight: '12px'
  });
  assert.equal(await dialog.getByRole('button', { name: 'Close balance check-in' }).isVisible(), true);
}

async function measureTopPageGeometry(
  page: Page,
  selectors: {
    stack: string;
    header: string;
    health: string;
  }
) {
  return page.evaluate(({ stack: stackSelector, header: headerSelector, health: healthSelector }) => {
    const isVisible = (element: Element | null): element is HTMLElement => {
      if (!(element instanceof HTMLElement)) return false;
      const style = getComputedStyle(element);
      return style.display !== 'none' && style.visibility !== 'hidden' && element.getClientRects().length > 0;
    };
    const lastVisible = (selector: string, root: ParentNode = document) =>
      [...root.querySelectorAll<HTMLElement>(selector)].filter(element => isVisible(element)).at(-1) ?? null;
    const box = (element: HTMLElement | null) => {
      if (!element) return null;
      const rect = element.getBoundingClientRect();
      return {
        left: rect.left + window.scrollX,
        top: rect.top + window.scrollY,
        width: rect.width,
        height: rect.height
      };
    };
    const stack = lastVisible(stackSelector);
    const pageRoot = stack?.parentElement ?? document;
    const back = stack?.querySelector<HTMLElement>(':scope > .tend-back-button') ?? null;
    const header = lastVisible(headerSelector, pageRoot);
    const healthContainer = lastVisible(healthSelector, pageRoot);
    const health = healthContainer?.matches('.health-score-breakdown')
      ? healthContainer
      : healthContainer?.querySelector<HTMLElement>('.health-score-breakdown') ?? null;
    if (!stack || !back || !header || !health) {
      throw new Error('The active page is missing its shared back, header, or Health component.');
    }

    const nextVisibleContent = (element: HTMLElement): HTMLElement | null => {
      let current: HTMLElement | null = element;
      while (current && current !== document.body) {
        let sibling = current.nextElementSibling;
        while (sibling) {
          if (isVisible(sibling)) return sibling;
          sibling = sibling.nextElementSibling;
        }
        current = current.parentElement;
      }
      return null;
    };

    const healthHeader = health.querySelector<HTMLElement>('.health-score-breakdown__header');
    const title = health.querySelector<HTMLElement>('.health-score-breakdown__header h3');
    const score = healthHeader?.querySelector<HTMLElement>(':scope > span') ?? null;
    const disclosure = health.querySelector<HTMLElement>('.health-score-breakdown__measure-toggle');
    const info = health.querySelector<HTMLElement>('.rhythm-history-view__score-info');
    const meter = health.querySelector<HTMLElement>('.health-score-meter');
    const content = nextVisibleContent(health);
    const style = getComputedStyle(health);
    const titleStyle = title ? getComputedStyle(title) : null;
    const rectOffset = (element: HTMLElement | null) => {
      const item = box(element);
      const card = box(health);
      return item && card
        ? { left: item.left - card.left, top: item.top - card.top, width: item.width, height: item.height }
        : null;
    };
    return {
      documentWidth: document.documentElement.scrollWidth,
      viewportWidth: document.documentElement.clientWidth,
      back: box(back),
      header: box(header),
      stack: box(stack),
      health: box(health),
      content: box(content),
      healthStyle: {
        padding: `${style.paddingTop} ${style.paddingRight} ${style.paddingBottom} ${style.paddingLeft}`,
        border: `${style.borderTopWidth} ${style.borderRightWidth} ${style.borderBottomWidth} ${style.borderLeftWidth}`,
        background: style.backgroundColor
      },
      title: title?.textContent?.trim() ?? '',
      titleLines: title && titleStyle
        ? Math.round(title.getBoundingClientRect().height / Number.parseFloat(titleStyle.lineHeight))
        : 0,
      titleStyle: titleStyle
        ? { fontSize: titleStyle.fontSize, fontWeight: titleStyle.fontWeight, lineHeight: titleStyle.lineHeight }
        : null,
      scoreText: score?.textContent?.trim() ?? '',
      headerHeight: healthHeader?.getBoundingClientRect().height ?? null,
      disclosureExpanded: disclosure?.getAttribute('aria-expanded') ?? null,
      infoExpanded: info?.getAttribute('aria-expanded') ?? null,
      cardParts: {
        header: rectOffset(healthHeader),
        score: rectOffset(score),
        disclosure: rectOffset(disclosure),
        info: rectOffset(info),
        meter: rectOffset(meter)
      },
      meterFillWidth: health.querySelector<HTMLElement>('.health-score-meter__fill')?.getBoundingClientRect().width ?? null
    };
  }, selectors);
}

async function verifyCardioActivityDialogLayout(page: Page, viewportWidth: number): Promise<void> {
  const dialog = page.getByRole('dialog', { name: 'Log activity' });
  const layout = await dialog.evaluate(element => {
    const form = element.querySelector<HTMLElement>('.cardio-form');
    const date = element.querySelector<HTMLInputElement>('#cardio-activity-date');
    const duration = element.querySelector<HTMLElement>('.cardio-duration__fields');
    const pace = element.querySelector<HTMLElement>('.cardio-pace');
    const actions = element.querySelector<HTMLElement>('.cardio-form__actions');
    if (!form || !date || !duration || !pace || !actions) {
      throw new Error('The activity form is missing type, duration, pace, date, or action controls.');
    }
    const dialogRect = element.getBoundingClientRect();
    const formRect = form.getBoundingClientRect();
    const durationRect = duration.getBoundingClientRect();
    const actionRect = actions.getBoundingClientRect();
    const inputBounds = [...form.querySelectorAll<HTMLElement>('input, select, textarea')]
      .map(input => input.getBoundingClientRect());
    const actionButtons = [...actions.querySelectorAll<HTMLButtonElement>('button')].map(button => {
      const rect = button.getBoundingClientRect();
      return { x: rect.x, right: rect.right, top: rect.top, bottom: rect.bottom };
    });
    const gridColumns = getComputedStyle(duration).gridTemplateColumns.trim().split(/\s+/).length;
    return {
      viewportWidth: document.documentElement.clientWidth,
      documentWidth: document.documentElement.scrollWidth,
      dialog: { x: dialogRect.x, y: dialogRect.y, width: dialogRect.width, height: dialogRect.height },
      formWidth: formRect.width,
      formScrollWidth: form.scrollWidth,
      dateType: date.type,
      durationColumns: gridColumns,
      durationFieldsFit: durationRect.left >= formRect.left - 1
        && durationRect.right <= formRect.right + 1,
      inputsFit: inputBounds.every(rect => rect.left >= formRect.left - 1 && rect.right <= formRect.right + 1),
      pace: pace.querySelector('span')?.textContent?.trim(),
      actions: {
        left: actionRect.left,
        right: actionRect.right,
        bottomPadding: Number.parseFloat(getComputedStyle(actions).paddingBottom),
        buttons: actionButtons
      }
    };
  });
  assert.equal(layout.viewportWidth, viewportWidth);
  assert.equal(layout.documentWidth, viewportWidth);
  assert.deepEqual(layout.dialog, { x: 0, y: 0, width: viewportWidth, height: 844 });
  assert.ok(layout.formWidth > 0);
  assert.ok(layout.formScrollWidth <= layout.formWidth + 1);
  assert.equal(layout.dateType, 'date');
  assert.equal(layout.durationColumns, 3);
  assert.equal(layout.durationFieldsFit, true);
  assert.equal(layout.inputsFit, true);
  assert.equal(layout.pace, '—');
  assert.ok(layout.actions.left >= 0 && layout.actions.right <= viewportWidth);
  assert.ok(layout.actions.bottomPadding >= 12);
  assert.equal(layout.actions.buttons.length, 2);
  assert.ok(layout.actions.buttons.every(button => button.x >= 0 && button.right <= viewportWidth));
}

async function verifyWeightEntryDialogLayout(page: Page, viewportWidth: number): Promise<void> {
  const dialog = page.getByRole('dialog', { name: 'Add weigh-in' });
  const layout = await dialog.evaluate(element => {
    const form = element.querySelector<HTMLElement>('.weight-form');
    const date = element.querySelector<HTMLInputElement>('#weight-entry-date');
    const actions = form?.querySelector<HTMLElement>('.profile-editor-actions');
    const numeric = form?.querySelector<HTMLElement>('.numeric-control');
    if (!form || !date || !actions || !numeric) {
      throw new Error('The weigh-in form is missing its date, weight, or action controls.');
    }
    const dialogRect = element.getBoundingClientRect();
    const formRect = form.getBoundingClientRect();
    const dateRect = date.getBoundingClientRect();
    const numericRect = numeric.getBoundingClientRect();
    const actionsRect = actions.getBoundingClientRect();
    return {
      viewportWidth: document.documentElement.clientWidth,
      documentWidth: document.documentElement.scrollWidth,
      dialog: { x: dialogRect.x, y: dialogRect.y, width: dialogRect.width, height: dialogRect.height },
      formWidth: formRect.width,
      formScrollWidth: form.scrollWidth,
      dateType: date.type,
      dateFits: dateRect.left >= formRect.left - 1 && dateRect.right <= formRect.right + 1,
      numericFits: numericRect.left >= formRect.left - 1 && numericRect.right <= formRect.right + 1,
      actions: {
        left: actionsRect.left,
        right: actionsRect.right,
        bottomPadding: Number.parseFloat(getComputedStyle(actions).paddingBottom),
        buttons: [...actions.querySelectorAll<HTMLButtonElement>('button')].map(button => {
          const rect = button.getBoundingClientRect();
          return { x: rect.x, right: rect.right };
        })
      }
    };
  });
  assert.equal(layout.viewportWidth, viewportWidth);
  assert.equal(layout.documentWidth, viewportWidth);
  assert.deepEqual(layout.dialog, { x: 0, y: 0, width: viewportWidth, height: 844 });
  assert.ok(layout.formWidth > 0);
  assert.ok(layout.formScrollWidth <= layout.formWidth + 1);
  assert.equal(layout.dateType, 'date');
  assert.equal(layout.dateFits, true);
  assert.equal(layout.numericFits, true);
  assert.ok(layout.actions.left >= 0 && layout.actions.right <= viewportWidth);
  assert.ok(layout.actions.bottomPadding >= 12);
  assert.equal(layout.actions.buttons.length, 2);
  assert.ok(layout.actions.buttons.every(button => button.x >= 0 && button.right <= viewportWidth));
}

async function verifyFitnessLogDialogLayout(
  page: Page,
  {
    dialogName,
    closeButtonName,
    dateLabel,
    saveLabel,
    hasMinutes,
    optionLabels
  }: {
    dialogName: string;
    closeButtonName: string;
    dateLabel: string;
    saveLabel: string;
    hasMinutes: boolean;
    optionLabels?: readonly string[];
  }
): Promise<void> {
  const previousViewport = page.viewportSize();
  let browserRhythmCreated = false;
  for (const size of ['small', 'medium', 'large'] as const) {
    await setPreviewTextSize(page, size);
    for (const width of [375, 390, 430] as const) {
      await page.setViewportSize({ width, height: 812 });
      await page.getByRole('button', { name: saveLabel === 'Save stretch' ? 'Log stretch' : 'Log workout' }).click();
      const dialog = page.getByRole('dialog', { name: dialogName });
      await dialog.waitFor({ state: 'visible' });
      const date = dialog.getByLabel(dateLabel);
      if (saveLabel === 'Save workout' && !browserRhythmCreated) {
        await dialog.getByRole('button', { name: 'Create a Rhythm' }).click();
        const rhythmEditor = page.getByRole('dialog', { name: 'Add Rhythm' });
        await rhythmEditor.getByLabel('Title').fill('Browser CSS Strength Rhythm');
        await rhythmEditor.getByRole('combobox', {
          name: 'Fitness activity (optional): None — Tend normally'
        }).click();
        await page.getByRole('option', { name: 'Workout', exact: true }).click();
        await rhythmEditor.getByRole('button', { name: 'Save' }).click();
        await rhythmEditor.waitFor({ state: 'hidden' });

        const rhythmSelect = dialog.getByLabel('Link to a Rhythm (optional)');
        assert.equal(await rhythmSelect.inputValue(), '');
        await rhythmSelect.focus();
        await page.keyboard.press('Tab');
        await page.keyboard.press('Shift+Tab');
        assert.deepEqual(await rhythmSelect.evaluate(select => ({
          active: document.activeElement === select,
          focusVisible: select.matches(':focus-visible')
        })), { active: true, focusVisible: true });
        await rhythmSelect.selectOption({ label: 'Browser CSS Strength Rhythm' });
        await dialog.getByText('Also records a completion for Browser CSS Strength Rhythm.').waitFor();
        await rhythmSelect.selectOption({ label: 'Don’t link to a Rhythm' });
        assert.equal(await rhythmSelect.inputValue(), '');
        await dialog.getByText('Saved to workout history. Won’t contribute to Strength Health.').waitFor();
        browserRhythmCreated = true;
      }
      const metrics = await dialog.evaluate(element => {
        const scroll = element.querySelector<HTMLElement>('.money-goal-dialog__scroll-region');
        const header = element.querySelector<HTMLElement>('.money-goal-dialog__persistent-header');
        const dateInput = element.querySelector<HTMLInputElement>('input[type="date"]');
        const tiles = element.querySelector<HTMLElement>('.checkbox-tile-options');
        const optional = element.querySelector<HTMLElement>('.fitness-log-form__optional');
        const minuteInput = element.querySelector<HTMLInputElement>('input[type="number"]');
        if (!scroll || !header || !dateInput || !tiles) {
          throw new Error('Fitness log dialog is missing its shared scroll form structure.');
        }
        const rect = element.getBoundingClientRect();
        const dateRect = dateInput.getBoundingClientRect();
        const scrollRect = scroll.getBoundingClientRect();
        const close = element.querySelector<HTMLButtonElement>('.money-goal-dialog__close');
        const closeRect = close?.getBoundingClientRect();
        const gridColumns = getComputedStyle(tiles).gridTemplateColumns.trim().split(/\s+/).length;
        const dateStyle = getComputedStyle(dateInput);
        const optionalStyle = optional ? getComputedStyle(optional) : null;
        const minuteStyle = minuteInput ? getComputedStyle(minuteInput) : null;
        return {
          className: element.className,
          viewportWidth: innerWidth,
          viewportHeight: innerHeight,
          documentWidth: document.documentElement.scrollWidth,
          rect: { x: rect.x, y: rect.y, width: rect.width, height: rect.height },
          scrollHeight: scroll.scrollHeight,
          scrollClientHeight: scroll.clientHeight,
          scrollPaddingLeft: getComputedStyle(scroll).paddingLeft,
          headerTop: header.getBoundingClientRect().top,
          closeRect: closeRect && { top: closeRect.top, bottom: closeRect.bottom },
          dateStyle: {
            height: dateRect.height,
            borderRadius: dateStyle.borderTopLeftRadius,
            fontSize: dateStyle.fontSize,
            outlineWidth: dateStyle.outlineWidth,
            outlineOffset: dateStyle.outlineOffset,
            leftClearance: dateRect.left - scrollRect.left,
            rightClearance: scrollRect.right - dateRect.right
          },
          gridColumns,
          optionCount: tiles.querySelectorAll('input[type="checkbox"]').length,
          optionLabels: [...tiles.querySelectorAll('label')].map(label => label.textContent?.trim()),
          optional: optionalStyle && {
            whiteSpace: optionalStyle.whiteSpace,
            fontWeight: optionalStyle.fontWeight
          },
          minutes: minuteInput && {
            value: minuteInput.value,
            min: minuteInput.min,
            max: minuteInput.max,
            step: minuteInput.step,
            height: minuteInput.getBoundingClientRect().height,
            borderRadius: minuteStyle?.borderTopLeftRadius,
            fontSize: minuteStyle?.fontSize
          },
        };
      });

      assert.ok(metrics.className.includes('dialog--phone-fullscreen'));
      assert.ok(metrics.className.includes('money-goal-dialog--scrollable-body'));
      assert.ok(metrics.className.includes('money-goal-dialog--fitness-log'));
      assert.equal(metrics.viewportWidth, width);
      assert.equal(metrics.documentWidth, width, `Fitness log must not cause horizontal overflow at ${width}px / ${size}.`);
      assert.deepEqual(metrics.rect, { x: 0, y: 0, width, height: 812 });
      assert.equal(metrics.scrollPaddingLeft, '5px');
      assert.equal(metrics.headerTop >= 0, true);
      assert.ok(metrics.closeRect && metrics.closeRect.top >= 0 && metrics.closeRect.bottom <= 812);
      assert.ok(metrics.optionCount > 0);
      await dialog.getByRole('button', { name: closeButtonName }).waitFor({ state: 'visible' });
      if (saveLabel === 'Save workout') {
        const rhythmSelect = dialog.getByLabel('Link to a Rhythm (optional)');
        const rhythmBounds = await rhythmSelect.boundingBox();
        assert.ok(rhythmBounds && rhythmBounds.x >= 0 && rhythmBounds.x + rhythmBounds.width <= width,
          `Rhythm dropdown must fit at ${width}px / ${size}.`);
      }
      if (optionLabels) {
        assert.equal(metrics.optionCount, optionLabels.length);
        assert.deepEqual(metrics.optionLabels, optionLabels);
      }
      const expectedGridColumns = width === 430 && size === 'small' ? 2 : 1;
      assert.equal(metrics.gridColumns, expectedGridColumns,
        `Checkbox tiles should adapt at ${width}px / ${size}.`);

      await date.focus();
      await page.keyboard.press('Tab');
      await page.keyboard.press('Shift+Tab');
      const focusMetrics = await date.evaluate(input => {
        const region = input.closest('.money-goal-dialog__scroll-region');
        if (!region) throw new Error('Fitness log date input is outside the scroll region.');
        const style = getComputedStyle(input);
        const inputRect = input.getBoundingClientRect();
        const regionRect = region.getBoundingClientRect();
        const outlineClearance = Number.parseFloat(style.outlineWidth) + Number.parseFloat(style.outlineOffset);
        return {
          active: document.activeElement === input,
          visibleFocus: input.matches(':focus-visible'),
          outlineWidth: style.outlineWidth,
          outlineOffset: style.outlineOffset,
          leftClearance: inputRect.left - regionRect.left,
          rightClearance: regionRect.right - inputRect.right,
          outlineClearance
        };
      });
      assert.equal(focusMetrics.active, true);
      assert.equal(focusMetrics.visibleFocus, true);
      assert.equal(focusMetrics.outlineWidth, '2px');
      assert.equal(focusMetrics.outlineOffset, '-2px');
      assert.ok(focusMetrics.leftClearance >= focusMetrics.outlineClearance,
        `Date focus outline is clipped at the left edge: ${JSON.stringify(focusMetrics)}`);
      assert.ok(focusMetrics.rightClearance >= focusMetrics.outlineClearance,
        `Date focus outline is clipped at the right edge: ${JSON.stringify(focusMetrics)}`);

      if (hasMinutes) {
        assert.deepEqual(metrics.optional, { whiteSpace: 'nowrap', fontWeight: '400' });
        assert.deepEqual(metrics.minutes, {
          value: '',
          min: '1',
          max: '1440',
          step: '1',
          height: metrics.dateStyle.height,
          borderRadius: '10px',
          fontSize: metrics.dateStyle.fontSize
        });
      }

      await page.setViewportSize({ width, height: 420 });
      const reducedViewport = await dialog.evaluate(element => {
        const rect = element.getBoundingClientRect();
        const region = element.querySelector<HTMLElement>('.money-goal-dialog__scroll-region')!;
        return {
          rect: { x: rect.x, y: rect.y, width: rect.width, height: rect.height },
          scrollHeight: region.scrollHeight,
          scrollClientHeight: region.clientHeight,
          close: element.querySelector<HTMLButtonElement>('.money-goal-dialog__close')!.getBoundingClientRect()
        };
      });
      assert.deepEqual(reducedViewport.rect, { x: 0, y: 0, width, height: 420 });
      assert.ok(reducedViewport.scrollHeight > reducedViewport.scrollClientHeight);
      assert.ok(reducedViewport.close.top >= 0 && reducedViewport.close.bottom <= 420);
      const scrollRegion = dialog.locator('.money-goal-dialog__scroll-region');
      await scrollRegion.focus();
      await page.keyboard.press('End');
      const keyboardScroll = await scrollRegion.evaluate(element => ({
        top: element.scrollTop,
        maximum: element.scrollHeight - element.clientHeight
      }));
      assert.ok(keyboardScroll.maximum > 0);
      assert.ok(keyboardScroll.top >= keyboardScroll.maximum - 1);
      await scrollRegion.evaluate(element => { element.scrollTop = element.scrollHeight; });
      for (const label of [saveLabel, 'Cancel']) {
        const action = dialog.getByRole('button', { name: label });
        const actionRect = await action.boundingBox();
        assert.ok(actionRect && actionRect.y >= 0 && actionRect.y + actionRect.height <= 420,
          `${label} must be reachable in the reduced viewport at ${width}px / ${size}.`);
      }
      await dialog.getByRole('button', { name: 'Cancel' }).click();
      await dialog.waitFor({ state: 'hidden' });
    }
  }
  if (previousViewport) await page.setViewportSize(previousViewport);
}

async function verifyFoundationAlignmentAndDialogScrolling(browser: Browser, baseUrl: string) {
  const previewData = createEmptyPreviewData();
  const today = localDateString(new Date());
  previewData.savedRhythms = [{
    id: 'user-rhythm-c2000000-0000-4000-8000-000000000001',
    title: 'Synthetic Strength Rhythm',
    description: 'A synthetic saved Rhythm for Foundation layout coverage.',
    cadence: 'Daily',
    timeLabel: 'Morning',
    timeOfDay: 'morning',
    schedule: { frequency: 'daily' },
    personIds: [],
    categoryIds: ['health'],
    primaryFoundationId: 'health-strength',
    secondaryFoundationIds: []
  }, {
    id: 'sample-pray-together',
    title: 'Pray together',
    description: 'A synthetic saved built-in Rhythm for completion layout coverage.',
    cadence: 'Daily',
    timeLabel: 'Morning',
    timeOfDay: 'morning',
    schedule: { frequency: 'daily' },
    personIds: ['sample-person-avery'],
    categoryIds: ['faith']
  }];
  const personId = 'sample-person-avery';
  const sparkPersonId = 'layout-spark-person';
  const shortPersonId = 'layout-short-person';
  const secondShortPersonId = 'layout-second-short-person';
  const recentConnectionDate = new Date();
  recentConnectionDate.setDate(recentConnectionDate.getDate() - 7);
  const recentConnection = localDateString(recentConnectionDate);
  const completedConnectionDate = new Date();
  completedConnectionDate.setDate(completedConnectionDate.getDate() - 30);
  const completedConnectionDateOnly = localDateString(completedConnectionDate);
  const futureDueDate = new Date();
  futureDueDate.setDate(futureDueDate.getDate() + 7);
  previewData.people = [{
    id: personId,
    displayName: 'Alexandria-Brooks-Williams-ExtremelyLong Synthetic Person'
  }, {
    id: sparkPersonId,
    displayName: 'Jordan-Example-With-A-Deliberately-Long-Synthetic-Name'
  }, {
    id: shortPersonId,
    displayName: 'Lee'
  }, {
    id: secondShortPersonId,
    displayName: 'Pat'
  }];
  previewData.peopleGroups = previewData.peopleGroups.map(group => ({
    ...group,
    memberIds: group.id === 'marriage'
      ? [personId, sparkPersonId, shortPersonId, secondShortPersonId]
      : []
  }));
  previewData.personDetails = [{
    personId,
    relationshipLabel: 'A very long synthetic relationship that wraps at narrow widths',
    birthday: { monthDay: '01-01', year: new Date().getFullYear() - 47 }
  }];
  previewData.friendships.connections = [{
    id: 'synthetic-recent-person-connection',
    type: 'time-together',
    date: recentConnection,
    time: '14:45',
    notes: 'Spent time together and talked about a meaningful family event during the long walk.',
    participantIds: [personId]
  }, {
    id: 'synthetic-unlinked-spark-title-match',
    type: 'spark',
    date: completedConnectionDateOnly,
    participantIds: [personId],
    sparkTitleSnapshot: 'Watch Backrooms'
  }];
  previewData.personNotes = [1, 2].map(index => ({
    id: `layout-person-note-${index}`,
    personId,
    content: `Synthetic person note ${index}`,
    createdAt: `${today}T12:00:00.000Z`,
    updatedAt: `${today}T12:00:00.000Z`
  }));
  previewData.personSparks = [{
    id: 'layout-long-spark',
    ownerId: personId,
    title: 'Plan a deliberately long one-off Spark title that wraps naturally at mobile sizes',
    description: 'A long but optional description that should wrap inside the white card without pushing its controls beyond the card or viewport.',
    sharedWith: [sparkPersonId],
    archived: false,
    completed: false,
    completionHistory: []
  }, {
    id: 'layout-completed-spark',
    ownerId: personId,
    title: 'Watch Backrooms',
    description: 'A completed synthetic idea retained in the Completed library.',
    dueDate: localDateString(futureDueDate),
    sharedWith: [],
    archived: false,
    completed: true,
    completionHistory: [{
      id: 'layout-completed-spark-event',
      source: 'legacy',
      date: today,
      completedAt: `${today}T18:00:00.000Z`,
      legacyEventId: 'layout-completed-spark-event'
    }]
  }, ...Array.from({ length: 12 }, (_, index) => ({
    id: `layout-scroll-spark-${index + 1}`,
    ownerId: personId,
    title: `A long-list Spark ${index + 1} with enough copy to wrap at supported mobile widths`,
    description: 'Synthetic list content for verifying bounded scrolling without changing any saved schedule or connection.',
    sharedWith: index % 2 === 0 ? [sparkPersonId] : [],
    archived: false,
    completed: false,
    completionHistory: []
  }))];
  const startedAt = `${today}T12:00:00.000Z`;
  const finishedAt = `${today}T12:45:00.000Z`;
  const confirmedAt = `${today}T12:15:00.000Z`;
  previewData.strength.workouts = [{
    id: 'synthetic-long-history',
    date: today,
    muscleIds: ['biceps', 'triceps'],
    workoutName: 'Synthetic long history workout',
    notes: 'Final synthetic note marker. '.repeat(12),
    startedAt,
    finishedAt,
    timeZone: 'UTC',
    supersetGroups: [],
    exercises: Array.from({ length: 18 }, (_, index) => ({
      id: `synthetic-history-exercise-${index + 1}`,
      name: `Synthetic exercise ${String(index + 1).padStart(2, '0')}`,
      muscleIds: [index % 2 === 0 ? 'biceps' as const : 'triceps' as const],
      equipment: 'Dumbbells',
      restDurationSeconds: 60,
      sets: [{
        id: `synthetic-history-set-${index + 1}`,
        measurement: { kind: 'reps' as const },
        targetReps: 10,
        status: 'performed' as const,
        actualReps: 10,
        confirmedAt
      }]
    }))
  }];
  const cardioWeightDate = new Date(`${today}T12:00:00`);
  cardioWeightDate.setDate(cardioWeightDate.getDate() - 5);
  const longRunDate = new Date(`${today}T12:00:00`);
  longRunDate.setDate(longRunDate.getDate() - 2);
  const previousRunDate = new Date(`${today}T12:00:00`);
  previousRunDate.setDate(previousRunDate.getDate() - 1);
  const similarRunDate = new Date(`${today}T12:00:00`);
  similarRunDate.setDate(similarRunDate.getDate() - 3);
  previewData.weight.weighIns = [{
    id: 'synthetic-cardio-weight',
    date: localDateString(cardioWeightDate),
    weightKg: 70
  }];
  previewData.cardio.runs = [
    {
      id: 'synthetic-similar-run',
      date: localDateString(similarRunDate),
      distance: 6,
      distanceUnit: 'mi',
      durationSeconds: 60 * 60
    },
    {
      id: 'synthetic-previous-run',
      date: localDateString(previousRunDate),
      distance: 3,
      distanceUnit: 'mi',
      durationSeconds: 30 * 60
    },
    {
      id: 'synthetic-long-run',
      date: localDateString(longRunDate),
      distance: 1234.56,
      distanceUnit: 'mi',
      durationSeconds: 7 * 24 * 60 * 60
    },
    {
      id: 'synthetic-cardio-run',
      date: today,
      distance: 6.2,
      distanceUnit: 'mi',
      durationSeconds: 49 * 60 + 36
    }
  ];
  const envelope = createPreviewEnvelope(previewData);
  const validation = parsePreviewBackup(JSON.stringify(envelope), today);
  if (!validation.valid) {
    throw new Error(`Synthetic Foundation browser fixture is invalid: ${validation.message}`);
  }

  const userId = 'c0000000-0000-4000-8000-000000000003';
  const storageKey = `${PREVIEW_ACCOUNT_STORAGE_PREFIX}:${userId}`;
  const context = await browser.newContext({
    viewport: { width: 375, height: 844 },
    hasTouch: true
  });
  await context.addInitScript(({ key, value }) => {
    const session = {
      user: { id: 'c0000000-0000-4000-8000-000000000003', email: 'browser-test@example.test' }
    };
    Object.assign(window, {
      supabase: {
        createClient: () => ({
          auth: {
            onAuthStateChange(callback: (event: string, value: typeof session) => void) {
              callback('INITIAL_SESSION', session);
              return { data: { subscription: { unsubscribe() {} } } };
            },
            async signInWithPassword() { return { error: null, data: { session } }; },
            async resetPasswordForEmail() { return { error: null }; },
            async updateUser() { return { error: null }; },
            async signOut() { return { error: null }; }
          }
        })
      }
    });
    if (window.localStorage.getItem(key) === null) {
      window.localStorage.setItem(key, value);
    }
  }, {
    key: storageKey,
    value: JSON.stringify(envelope)
  });
  const page = await context.newPage();
  await page.route('**/*', route => {
    if (new URL(route.request().url()).origin === baseUrl) return route.continue();
    return route.abort();
  });
  await page.goto(`${baseUrl}/app-preview.html?identity=dashboard`);
  await page.locator('.home-dashboard').waitFor();
  await page.getByRole('button', { name: 'Health & Fitness', exact: true }).click();
  await page.getByRole('tab', { name: 'Foundations' }).click();

  const cardioCard = page.getByRole('button', { name: 'Open Cardio foundation details' });
  const cardioCardIcon = cardioCard.locator('.foundation-card__icon');
  const cardIconStyle = await cardioCardIcon.evaluate(element => {
    const icon = element.querySelector<SVGElement>('svg');
    const bounds = element.getBoundingClientRect();
    return {
      width: bounds.width,
      height: bounds.height,
      iconWidth: icon ? getComputedStyle(icon).width : null,
      iconHeight: icon ? getComputedStyle(icon).height : null,
      iconColor: icon ? getComputedStyle(icon).color : null,
      containerColor: getComputedStyle(element).color
    };
  });
  assert.equal(cardIconStyle.width, 40);
  assert.equal(cardIconStyle.height, 40);
  assert.equal(cardIconStyle.iconWidth, '22px');
  assert.equal(cardIconStyle.iconHeight, '22px');
  assert.equal(cardIconStyle.iconColor, cardIconStyle.containerColor);

  await cardioCard.click();
  const detailIconStyle = await page.locator(
    '.foundation-detail-header--hero:visible .foundation-detail-header__icon'
  ).evaluate(element => {
    const icon = element.querySelector<SVGElement>('svg');
    const bounds = element.getBoundingClientRect();
    return {
      width: bounds.width,
      height: bounds.height,
      iconWidth: icon ? getComputedStyle(icon).width : null,
      iconHeight: icon ? getComputedStyle(icon).height : null,
      iconColor: icon ? getComputedStyle(icon).color : null,
      titleColor: getComputedStyle(element.closest('.foundation-detail-header')!
        .querySelector('.foundation-detail-header__copy h2')!).color
    };
  });
  assert.equal(detailIconStyle.width, 44);
  assert.equal(detailIconStyle.height, 44);
  assert.equal(detailIconStyle.iconWidth, '24px');
  assert.equal(detailIconStyle.iconHeight, '24px');
  assert.equal(detailIconStyle.iconColor, 'rgb(255, 255, 255)');
  assert.equal(cardIconStyle.containerColor, detailIconStyle.titleColor);
  const distanceIconStyle = await page.locator(
    '.cardio-weekly-summary .cardio-activity-summary__icon'
  ).first().evaluate(element => getComputedStyle(element).color);
  assert.notEqual(distanceIconStyle, cardIconStyle.containerColor,
    'Activity insights Distance keeps its separate blue accent.');
  assert.equal(await page.locator(
    '.cardio-weekly-summary .cardio-activity-summary__icon > svg'
  ).first().getAttribute('viewBox'), '0 0 1167 1280');
  await page.getByRole('button', { name: 'All Foundations' }).click();

  const foundations = [
    {
      name: 'Strength',
      tablist: 'Strength sections',
      tabs: ['Insights', 'Workouts', 'Rhythms'],
      panels: ['strength-panel-body', 'strength-panel-workouts', 'strength-panel-rhythms']
    },
    {
      name: 'Cardio',
      tablist: 'Cardio Foundation sections',
      tabs: ['Insights', 'Activities', 'Rhythms'],
      panels: ['cardio-panel-progress', 'cardio-panel-activities', 'cardio-panel-rhythms']
    },
    {
      name: 'Weight',
      tablist: 'Weight Foundation sections',
      tabs: ['Insights', 'Weigh-Ins', 'Rhythms'],
      panels: ['weight-panel-progress', 'weight-panel-measurements', 'weight-panel-rhythms']
    },
    {
      name: 'Flexibility',
      tablist: 'Flexibility sections',
      tabs: ['Insights', 'Routines', 'Rhythms'],
      panels: ['flexibility-panel-body', 'flexibility-panel-routines', 'flexibility-panel-rhythms']
    }
  ] as const;

  for (const textSize of ['small', 'medium', 'large'] as const) {
    await setPreviewTextSize(page, textSize);
    if (textSize !== 'small') {
      await page.getByRole('button', { name: 'All Foundations' }).click();
    }
    for (const [foundationIndex, foundation] of foundations.entries()) {
      if (foundationIndex > 0) {
        await page.getByRole('button', { name: 'All Foundations' }).click();
      }
      await page.getByRole('button', {
        name: `Open ${foundation.name} foundation details`
      }).click();
      const tabs = page.getByRole('tablist', { name: foundation.tablist });

      if (textSize === 'small') {
        for (const viewportWidth of [320, 1280]) {
          await page.setViewportSize({ width: viewportWidth, height: 844 });
          for (let tabIndex = 0; tabIndex < foundation.tabs.length; tabIndex += 1) {
            const tabName = foundation.tabs[tabIndex]!;
            const tab = tabs.getByRole('tab', { name: tabName, exact: true });
            await tab.click();
            assert.equal(await tab.getAttribute('aria-selected'), 'true');
            assert.equal(
              await page.locator(`#${foundation.panels[tabIndex]}`).getAttribute('aria-labelledby'),
              await tab.getAttribute('id'),
              `${foundation.name} ${tabName} must label its panel at ${viewportWidth}px.`
            );
            assert.equal(await page.getByRole('tabpanel', { name: tabName }).isVisible(), true,
              `${foundation.name} ${tabName} must expose its accessible panel at ${viewportWidth}px.`);
            if (foundation.name === 'Strength' && tabName === 'Insights') {
              assert.equal(await page.getByRole('heading', { name: 'Body overview' }).count(), 0,
                `Strength Insights must not show the removed Body overview heading at ${viewportWidth}px.`);
            }
          }
        }
      }

      for (let tabIndex = 0; tabIndex < foundation.tabs.length; tabIndex += 1) {
        const tabName = foundation.tabs[tabIndex]!;
        await tabs.getByRole('tab', { name: tabName, exact: true }).click();
        const panel = page.locator(`#${foundation.panels[tabIndex]}`);

        for (const viewportWidth of [375, 390, 430]) {
          await page.setViewportSize({ width: viewportWidth, height: 844 });
          const layout = await panel.evaluate((element, tablistName) => {
            const activePanel = element as HTMLElement;
            const detail = activePanel.closest<HTMLElement>('.health-fitness-progress__detail');
            const header = detail?.querySelector<HTMLElement>('.foundation-detail-header');
            const health = detail?.querySelector<HTMLElement>('.foundation-health-card');
            const tablist = detail?.querySelector<HTMLElement>(
              `[role="tablist"][aria-label="${tablistName}"]`
            );
            if (!detail || !header || !health || !tablist || activePanel.hidden) {
              throw new Error('The active Foundation needs a visible header, Health card, tablist, and panel.');
            }
            const bounds = (node: Element) => {
              const rect = node.getBoundingClientRect();
              return { left: rect.left, right: rect.right, width: rect.width };
            };
            return {
              viewportWidth: document.documentElement.clientWidth,
              documentWidth: document.documentElement.scrollWidth,
              header: bounds(header),
              health: bounds(health),
              tabs: bounds(tablist),
              content: [...activePanel.children]
                .filter(child => !child.hasAttribute('hidden') && getComputedStyle(child).display !== 'none')
                .map(child => ({ className: child.className, ...bounds(child) }))
            };
          }, foundation.tablist);
          const label = `${foundation.name} ${tabName} at ${viewportWidth}px / ${textSize} text`;
          assert.equal(layout.viewportWidth, viewportWidth, `${label} viewport width`);
          assert.equal(layout.documentWidth, viewportWidth, `${label} must not overflow horizontally`);
          assert.ok(layout.content.length > 0, `${label} must render a top-level content container`);
          for (const [name, bounds] of [
            ['Health card', layout.health],
            ['segmented tabs', layout.tabs],
            ...layout.content.map((entry, index) => [`content ${index + 1} (${entry.className})`, entry] as const)
          ] as const) {
            assert.ok(Math.abs(bounds.left - layout.header.left) <= 1,
              `${label} ${name} left edge ${bounds.left} must align with header ${layout.header.left}.`);
            assert.ok(Math.abs(bounds.right - layout.header.right) <= 1,
              `${label} ${name} right edge ${bounds.right} must align with header ${layout.header.right}.`);
          }
        }
      }
    }
  }

  await setPreviewTextSize(page, 'small');
  await page.setViewportSize({ width: 375, height: 390 });
  await page.getByRole('button', { name: 'All Foundations' }).click();
  await page.getByRole('button', { name: 'Open Strength foundation details' }).click();
  const strengthTabs = page.getByRole('tablist', { name: 'Strength sections' });
  await strengthTabs.getByRole('tab', { name: 'Workouts' }).click();
  const historyRegion = page.getByRole('region', { name: 'History' });
  const historyOpener = historyRegion.getByRole('button', {
    name: /View Synthetic long history workout/
  });
  await historyOpener.waitFor();
  await historyOpener.scrollIntoViewIfNeeded();
  const beforeOpen = await page.evaluate(() => {
    const root = document.scrollingElement;
    if (!root || root.scrollHeight <= root.clientHeight) {
      throw new Error('The synthetic Strength page must be scrollable before opening History.');
    }
    root.scrollTop = Math.min(Math.max(root.scrollTop, 120), root.scrollHeight - root.clientHeight);
    return {
      scrollTop: root.scrollTop,
      bodyPosition: document.body.style.position,
      bodyTop: document.body.style.top,
      bodyOverflow: document.body.style.overflow
    };
  });
  await historyOpener.click();
  const historyDialog = page.getByRole('dialog', { name: 'Synthetic long history workout' });
  await historyDialog.waitFor();
  const openingFocus = await historyDialog.evaluate(dialog => {
    const title = dialog.querySelector<HTMLElement>('.money-goal-dialog__heading > h2');
    const header = dialog.querySelector<HTMLElement>('.money-goal-dialog__persistent-header');
    const activeElement = document.activeElement;
    if (!title || !header) throw new Error('History must retain its shared dialog heading and header.');
    return {
      titleFocused: activeElement === title,
      inputFocused: activeElement instanceof HTMLInputElement,
      headingOutline: getComputedStyle(title).outlineStyle,
      headerOutline: getComputedStyle(header).outlineStyle,
      dialogLabelledBy: dialog.getAttribute('aria-labelledby'),
      scrollRegion: dialog.querySelector<HTMLElement>('.money-goal-dialog__scroll-region') !== null
    };
  });
  assert.equal(openingFocus.titleFocused, true, 'History should initially focus its announced static title.');
  assert.equal(openingFocus.inputFocused, false);
  assert.equal(openingFocus.headingOutline, 'none', 'Pointer opening must not outline the static History heading.');
  assert.equal(openingFocus.headerOutline, 'none', 'Pointer opening must not outline the History header.');
  assert.equal(openingFocus.dialogLabelledBy, 'strength-history-detail-title');
  assert.equal(openingFocus.scrollRegion, true);
  const scrollRegion = historyDialog.getByRole('region', { name: 'Synthetic long history workout content' });
  const initialScroll = await scrollRegion.evaluate(element => ({
    top: element.scrollTop,
    scrollHeight: element.scrollHeight,
    clientHeight: element.clientHeight,
    overflowY: getComputedStyle(element).overflowY,
    touchAction: getComputedStyle(element).touchAction,
    webkitOverflowScrolling: getComputedStyle(element).getPropertyValue('-webkit-overflow-scrolling')
  }));
  assert.equal(initialScroll.top, 0);
  assert.ok(initialScroll.clientHeight > 0, 'The History scroll region must retain a visible height.');
  assert.equal(initialScroll.overflowY, 'auto');
  assert.equal(initialScroll.touchAction, 'pan-y');
  assert.ok(initialScroll.scrollHeight > initialScroll.clientHeight,
    'The long History details must have a bounded, scrollable content region.');

  const scrollBounds = await scrollRegion.boundingBox();
  if (!scrollBounds) throw new Error('The History scroll region has no browser geometry.');
  await scrollRegion.evaluate(element => {
    element.addEventListener('wheel', () => {
      element.dataset.wheelReceived = 'true';
    }, { once: true });
  });
  await scrollRegion.focus();
  await page.mouse.move(
    scrollBounds.x + scrollBounds.width / 2,
    scrollBounds.y + scrollBounds.height / 2
  );
  await page.mouse.wheel(0, 800);
  await page.waitForFunction(() => (
    document.querySelector<HTMLElement>('.money-goal-dialog__scroll-region')?.scrollTop ?? 0
  ) > 0);
  const wheelState = await scrollRegion.evaluate(element => ({
    top: element.scrollTop,
    wheelReceived: element.dataset.wheelReceived === 'true'
  }));
  const wheelScrollTop = wheelState.top;
  assert.ok(wheelScrollTop > 0,
    'Wheel/trackpad scrolling must move the History content region.');
  assert.equal(wheelState.wheelReceived, true);

  await scrollRegion.focus();
  await page.keyboard.press('End');
  await page.waitForFunction(() => {
    const region = document.querySelector<HTMLElement>('.money-goal-dialog__scroll-region');
    return region !== null && region.scrollTop >= region.scrollHeight - region.clientHeight;
  });
  const finalContent = await scrollRegion.evaluate(region => {
    const lastAction = region.querySelector<HTMLElement>('.money-goal-dialog__actions button:last-child');
    const notes = region.querySelector<HTMLElement>('.strength-history-detail__notes');
    if (!lastAction || !notes) throw new Error('History is missing its final actions or synthetic note.');
    const regionRect = region.getBoundingClientRect();
    const actionRect = lastAction.getBoundingClientRect();
    return {
      atBottom: region.scrollTop >= region.scrollHeight - region.clientHeight,
      regionFocused: document.activeElement === region,
      regionFocusVisible: region.matches(':focus-visible'),
      finalActionVisible: actionRect.top >= regionRect.top && actionRect.bottom <= regionRect.bottom,
      noteText: notes.textContent
    };
  });
  assert.equal(finalContent.atBottom, true, 'End must reach the final History content.');
  assert.equal(finalContent.regionFocused, true, 'The scroll region must receive keyboard input.');
  assert.equal(finalContent.regionFocusVisible, true, 'The keyboard-scrollable region must keep visible keyboard focus.');
  assert.equal(finalContent.finalActionVisible, true, 'The final History action must be reachable inside the scroll viewport.');
  assert.match(finalContent.noteText ?? '', /Final synthetic note marker/);

  await page.keyboard.press('Home');
  await page.waitForFunction(() => (
    document.querySelector<HTMLElement>('.money-goal-dialog__scroll-region')?.scrollTop ?? -1
  ) === 0);
  const visibleExerciseNames = new Set<string>();
  const collectVisibleExercises = async () => scrollRegion.evaluate(region => {
    const regionRect = region.getBoundingClientRect();
    return [...region.querySelectorAll<HTMLElement>('.strength-exercise-results-list > section')]
      .filter(section => {
        const heading = section.querySelector<HTMLElement>('h3');
        if (!heading) return false;
        const bounds = heading.getBoundingClientRect();
        return bounds.top >= regionRect.top && bounds.bottom <= regionRect.bottom;
      })
      .map(section => section.querySelector<HTMLElement>('h3')?.textContent?.trim() ?? '');
  });
  for (let step = 0; step < 40; step += 1) {
    for (const name of await collectVisibleExercises()) visibleExerciseNames.add(name);
    const position = await scrollRegion.evaluate(region => ({
      top: region.scrollTop,
      bottom: region.scrollTop >= region.scrollHeight - region.clientHeight
    }));
    if (position.bottom) break;
    await page.keyboard.press('PageDown');
    await page.waitForFunction(previousTop => {
      const region = document.querySelector<HTMLElement>('.money-goal-dialog__scroll-region');
      return region !== null && (
        region.scrollTop > previousTop ||
        region.scrollTop >= region.scrollHeight - region.clientHeight
      );
    }, position.top);
  }
  for (let index = 1; index <= 18; index += 1) {
    const exerciseName = `Synthetic exercise ${String(index).padStart(2, '0')}`;
    assert.ok(visibleExerciseNames.has(exerciseName),
      `Keyboard scrolling must make ${exerciseName} visible.`);
  }
  assert.ok(visibleExerciseNames.has('Synthetic exercise 18'),
    'Keyboard scrolling must reach the final exercise.');

  await page.keyboard.press('Home');
  await page.waitForFunction(() => (
    document.querySelector<HTMLElement>('.money-goal-dialog__scroll-region')?.scrollTop ?? -1
  ) === 0);
  const touchSession = await context.newCDPSession(page);
  const touchX = Math.round(scrollBounds.x + scrollBounds.width / 2);
  const touchStartY = Math.round(scrollBounds.y + scrollBounds.height - 36);
  await touchSession.send('Input.dispatchTouchEvent', {
    type: 'touchStart',
    touchPoints: [{ x: touchX, y: touchStartY, id: 1 }]
  });
  await touchSession.send('Input.dispatchTouchEvent', {
    type: 'touchMove',
    touchPoints: [{ x: touchX, y: touchStartY - 140, id: 1 }]
  });
  await touchSession.send('Input.dispatchTouchEvent', {
    type: 'touchEnd',
    touchPoints: []
  });
  await page.waitForFunction(() => (
    document.querySelector<HTMLElement>('.money-goal-dialog__scroll-region')?.scrollTop ?? 0
  ) > 0);
  const touchScrollTop = await scrollRegion.evaluate(region => region.scrollTop);
  assert.ok(touchScrollTop > 0, 'Touch scrolling must move the History content region.');
  await touchSession.detach();

  await historyDialog.locator('.money-goal-dialog__heading > h2').focus();
  await page.keyboard.press('Tab');
  const closeFocus = await historyDialog.getByRole('button', { name: 'Close workout details' }).evaluate(button => ({
    active: document.activeElement === button,
    focusVisible: button.matches(':focus-visible'),
    outlineStyle: getComputedStyle(button).outlineStyle
  }));
  assert.equal(closeFocus.active, true, 'Keyboard focus should advance from the title to Close.');
  assert.equal(closeFocus.focusVisible, true);
  assert.equal(closeFocus.outlineStyle, 'solid');
  await page.keyboard.press('Escape');
  await historyDialog.waitFor({ state: 'detached' });
  await page.waitForFunction(() =>
    document.activeElement?.getAttribute('aria-label')?.startsWith('View Synthetic long history workout')
  );

  await historyOpener.click();
  const reopenedHistory = page.getByRole('dialog', { name: 'Synthetic long history workout' });
  await reopenedHistory.waitFor();
  const editButton = reopenedHistory.getByRole('button', { name: 'Edit', exact: true });
  await editButton.click();
  const editWorkoutDialog = page.getByRole('dialog', { name: 'Edit workout log' });
  await editWorkoutDialog.waitFor();
  await reopenedHistory.waitFor({ state: 'detached' });
  assert.equal(await page.evaluate(() => document.body.style.position), 'fixed',
    'Opening the editor must keep page scrolling locked.');
  await editWorkoutDialog.getByRole('button', { name: 'Cancel', exact: true }).click();
  await editWorkoutDialog.waitFor({ state: 'detached' });
  await page.waitForFunction(() =>
    document.activeElement?.getAttribute('aria-label')?.startsWith('View Synthetic long history workout')
  );
  const afterClose = await page.evaluate(() => ({
    scrollTop: document.scrollingElement?.scrollTop ?? null,
    bodyPosition: document.body.style.position,
    bodyTop: document.body.style.top,
    bodyOverflow: document.body.style.overflow
  }));
  assert.ok(afterClose.scrollTop !== null && afterClose.scrollTop >= 0,
    'Canceling Edit must leave the page at a valid restored scroll position.');
  assert.equal(afterClose.bodyPosition, beforeOpen.bodyPosition);
  assert.equal(afterClose.bodyTop, beforeOpen.bodyTop);
  assert.equal(afterClose.bodyOverflow, beforeOpen.bodyOverflow);

  await historyOpener.click();
  const historyAfterEditCancel = page.getByRole('dialog', { name: 'Synthetic long history workout' });
  await historyAfterEditCancel.waitFor();
  await historyAfterEditCancel.getByRole('button', { name: 'Close workout details' }).click();
  await historyAfterEditCancel.waitFor({ state: 'detached' });
  await page.waitForFunction(() =>
    document.activeElement?.getAttribute('aria-label')?.startsWith('View Synthetic long history workout')
  );
  const afterCloseHistory = await page.evaluate(() => ({
    scrollTop: document.scrollingElement?.scrollTop ?? null,
    bodyPosition: document.body.style.position,
    bodyTop: document.body.style.top,
    bodyOverflow: document.body.style.overflow
  }));
  assert.ok(afterCloseHistory.scrollTop !== null && afterCloseHistory.scrollTop >= 0,
    'Closing History must leave the page at a valid restored scroll position.');
  assert.equal(afterCloseHistory.bodyPosition, beforeOpen.bodyPosition);
  assert.equal(afterCloseHistory.bodyTop, beforeOpen.bodyTop);
  assert.equal(afterCloseHistory.bodyOverflow, beforeOpen.bodyOverflow);

  await historyOpener.click();
  const reopenedAgain = page.getByRole('dialog', { name: 'Synthetic long history workout' });
  await reopenedAgain.waitFor();
  await reopenedAgain.getByRole('button', { name: 'Close workout details' }).click();
  await reopenedAgain.waitFor({ state: 'detached' });
  const reopenedScrollTop = await page.evaluate(() => document.scrollingElement?.scrollTop ?? null);
  assert.ok(reopenedScrollTop !== null && reopenedScrollTop >= 0,
    'History must reopen and close without leaving an invalid page position.');

  await page.getByRole('button', { name: 'All Foundations' }).click();
  await page.getByRole('button', { name: 'Open Cardio foundation details' }).click();
  const cardioTabs = page.getByRole('tablist', { name: 'Cardio Foundation sections' });
  await cardioTabs.getByRole('tab', { name: 'Activities' }).click();
  const activityCard = page.locator('#cardio-panel-activities .cardio-history-card');
  const activityHistoryButton = activityCard.locator('.cardio-history-list .cardio-activity-row').first();

  async function verifyActivityDialog(isEdit: boolean) {
    const dialogName = isEdit ? 'Edit run' : 'Log activity';
    const dialog = page.getByRole('dialog', { name: dialogName });
    if (!isEdit) {
      await page.getByRole('button', { name: 'Add activity' }).click();
    } else {
      await activityHistoryButton.click();
      const details = page.getByRole('dialog', { name: 'Run details' });
      await details.getByRole('button', { name: 'Edit activity' }).click();
    }
    await dialog.waitFor();
    const initialFocus = await dialog.evaluate(element => {
      const title = element.querySelector<HTMLElement>('#cardio-activity-title');
      const date = element.querySelector<HTMLInputElement>('#cardio-activity-date');
      return {
        titleFocused: document.activeElement === title,
        dateFocused: document.activeElement === date,
        activeTag: document.activeElement?.tagName ?? null
      };
    });
    assert.equal(initialFocus.titleFocused, true, `${dialogName} should initially focus its static title.`);
    assert.equal(initialFocus.dateFocused, false, `${dialogName} must not focus or open the date picker.`);
    const fieldNames = ['Distance (miles)', 'Hours', 'Minutes', 'Seconds'] as const;
    const fields = fieldNames.map(name => dialog.getByRole('spinbutton', { name }));
    const originalBorderColors = await Promise.all(fields.map(field =>
      field.evaluate(input => getComputedStyle(input).borderTopColor)
    ));
    const originalFieldBounds = await Promise.all(fields.map(field => field.boundingBox()));
    for (const [index, field] of fields.entries()) {
      await field.click();
      const pointerStyle = await field.evaluate(input => ({
        focusVisible: input.matches(':focus-visible'),
        outlineStyle: getComputedStyle(input).outlineStyle,
        boxShadow: getComputedStyle(input).boxShadow
      }));
      assert.equal(pointerStyle.outlineStyle, 'none', `${dialogName} pointer focus should not add an outer ring.`);
      assert.ok(pointerStyle.boxShadow === 'none' || pointerStyle.boxShadow.includes('inset'),
        `${dialogName} pointer focus must not add an outer box shadow.`);
      const currentBounds = await field.boundingBox();
      const originalBounds = originalFieldBounds[index];
      assert.ok(currentBounds && originalBounds
        && Math.abs(currentBounds.width - originalBounds.width) <= 0.5
        && Math.abs(currentBounds.height - originalBounds.height) <= 0.5,
      `${dialogName} pointer focus should not change field dimensions.`);
    }

    await dialog.getByRole('button', { name: 'Close activity form' }).focus();
    const typeField = dialog.getByRole('combobox', { name: 'Activity type' });
    const dateField = dialog.locator('#cardio-activity-date');
    await page.keyboard.press('Tab');
    assert.equal(await typeField.evaluate(input => document.activeElement === input),
      true, `${dialogName} keyboard order should reach Activity type after Close.`);
    await page.keyboard.press('Tab');
    assert.equal(await dateField.evaluate(input => document.activeElement === input),
      true, `${dialogName} keyboard order should reach the date field after Close.`);
    for (const [index, field] of fields.entries()) {
      let isActive = await field.evaluate(input => document.activeElement === input);
      for (let tabCount = 0; tabCount < 12 && !isActive; tabCount += 1) {
        await page.keyboard.press('Tab');
        isActive = await field.evaluate(input => document.activeElement === input);
      }
      const keyboardStyle = await field.evaluate(input => ({
        active: document.activeElement === input,
        visible: input.matches(':focus-visible'),
        outlineStyle: getComputedStyle(input).outlineStyle,
        outlineWidth: getComputedStyle(input).outlineWidth,
        borderColor: getComputedStyle(input).borderTopColor,
        activeDescription: document.activeElement instanceof HTMLElement
          ? `${document.activeElement.tagName}#${document.activeElement.id}.${document.activeElement.className} type=${document.activeElement.getAttribute('type') ?? ''}`
          : null
      }));
      assert.equal(keyboardStyle.active, true,
        `${dialogName} keyboard order should reach ${fieldNames[index]}; focused ${keyboardStyle.activeDescription}.`);
      assert.equal(keyboardStyle.visible, true);
      assert.equal(keyboardStyle.outlineStyle, 'none', `${dialogName} should not add an outer ring for keyboard focus.`);
      assert.notEqual(keyboardStyle.borderColor, originalBorderColors[index],
        `${dialogName} keyboard focus should visibly change the existing ${fieldNames[index]} border.`);
    }
    await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
    await dialog.waitFor({ state: 'detached' });
  }

  for (const textSize of ['small', 'medium', 'large'] as const) {
    await setPreviewTextSize(page, textSize);
    for (const viewportWidth of [375, 390, 430]) {
      await page.setViewportSize({ width: viewportWidth, height: 844 });
      await verifyActivityDialog(false);
      await verifyActivityDialog(true);
    }
  }

  for (const textSize of ['small', 'medium', 'large'] as const) {
    await setPreviewTextSize(page, textSize);
    for (const viewportWidth of [375, 390, 430]) {
      await page.setViewportSize({ width: viewportWidth, height: 844 });
      const layout = await activityCard.evaluate(card => {
        const rows = [...card.querySelectorAll<HTMLElement>('.cardio-history-list > li')];
        if (rows.length === 0) throw new Error('Cardio history must render at least one run.');
        const layouts = rows.map(row => {
          const button = row.querySelector<HTMLButtonElement>('.cardio-activity-row');
          const main = button?.querySelector<HTMLElement>('.cardio-activity-row__main');
          const metadata = button?.querySelector<HTMLElement>('.cardio-activity-row__metadata');
          const distance = main?.querySelector<HTMLElement>('strong');
          const chevron = button?.querySelector<HTMLElement>('.cardio-activity-row__chevron');
          const pace = button?.querySelector<HTMLElement>('.cardio-activity-row__pace-cardio-chip');
          const divider = getComputedStyle(row, '::before');
          if (!button || !main || !metadata || !distance || !chevron) {
            throw new Error('Cardio history must use a compact, accessible run-details button.');
          }
          const paceBounds = pace?.getBoundingClientRect();
          const paceStyle = pace ? getComputedStyle(pace) : null;
          return {
            rowWidth: row.clientWidth,
            buttonWidth: button.clientWidth,
            mainWidth: main.clientWidth,
            mainScrollWidth: main.scrollWidth,
            metadataWidth: metadata.clientWidth,
            metadataScrollWidth: metadata.scrollWidth,
            distanceWordBreak: getComputedStyle(distance).wordBreak,
            chevronLeft: chevron.getBoundingClientRect().left,
            chevronRight: chevron.getBoundingClientRect().right,
            iconWidth: button.querySelector<HTMLElement>('.cardio-activity-row__type-icon')?.getBoundingClientRect().width,
            iconHeight: button.querySelector<HTMLElement>('.cardio-activity-row__type-icon')?.getBoundingClientRect().height,
            iconSvgWidth: button.querySelector<HTMLElement>('.cardio-activity-row__type-icon svg')?.getBoundingClientRect().width,
            iconSvgHeight: button.querySelector<HTMLElement>('.cardio-activity-row__type-icon svg')?.getBoundingClientRect().height,
            mainRight: main.getBoundingClientRect().right,
            paceText: pace?.textContent?.trim() ?? null,
            paceRight: paceBounds?.right,
            paceWhiteSpace: paceStyle?.whiteSpace,
            paceBackground: paceStyle?.backgroundColor,
            paceColor: paceStyle?.color,
            rowRadius: getComputedStyle(button).borderRadius,
            rowBorderTopWidth: getComputedStyle(button).borderTopWidth,
            dividerWidth: divider.width,
            dividerHeight: divider.height,
            dividerRadius: divider.borderRadius,
            dividerBackground: divider.backgroundColor,
            accessibleName: button.getAttribute('aria-label'),
            nestedButtons: button.querySelectorAll('button').length,
            text: button.textContent ?? ''
          };
        });
        return {
          viewportWidth: document.documentElement.clientWidth,
          documentWidth: document.documentElement.scrollWidth,
          cardWidth: card.clientWidth,
          overflowingElements: [...document.body.querySelectorAll<HTMLElement>('*')]
            .map(element => {
              const rect = element.getBoundingClientRect();
              return {
                tag: element.tagName.toLowerCase(),
                className: typeof element.className === 'string' ? element.className : '',
                left: Math.round(rect.left * 100) / 100,
                right: Math.round(rect.right * 100) / 100,
                width: Math.round(rect.width * 100) / 100,
                scrollWidth: element.scrollWidth,
                clientWidth: element.clientWidth
              };
            })
            .filter(element => element.left < -0.5 || element.right > document.documentElement.clientWidth + 0.5)
            .slice(0, 12),
          rows: layouts
        };
      });
      const label = `Cardio history at ${viewportWidth}px / ${textSize} text`;
      assert.equal(layout.viewportWidth, viewportWidth, `${label} viewport`);
      assert.equal(layout.documentWidth, viewportWidth,
        `${label} must not create page overflow: ${JSON.stringify(layout.overflowingElements)}`);
      assert.ok(layout.cardWidth <= viewportWidth);
      for (const [index, row] of layout.rows.entries()) {
        assert.ok(row.rowWidth <= layout.cardWidth + 1, `${label} row ${index + 1} must fit the card.`);
        assert.ok(row.buttonWidth > 0 && row.buttonWidth <= row.rowWidth + 1,
          `${label} row ${index + 1} button must remain inside its list item.`);
        assert.ok(row.mainWidth > 0 && row.mainScrollWidth <= row.mainWidth + 1,
          `${label} row ${index + 1} details must remain within their column.`);
        assert.ok(row.metadataWidth > 0 && row.metadataScrollWidth <= row.metadataWidth + 1,
          `${label} row ${index + 1} date and available performance text must fit.`);
        assert.equal(row.distanceWordBreak, 'normal',
          `${label} row ${index + 1} distance should not break in the middle of a word.`);
        assert.ok(row.mainRight <= row.chevronLeft,
          `${label} row ${index + 1} chevron must not overlap its content.`);
        assert.equal(row.rowRadius, '12px',
          `${label} row ${index + 1} should use the shared 12px row radius.`);
        assert.equal(row.rowBorderTopWidth, '0px',
          `${label} row ${index + 1} should not own a curved border divider.`);
        if (index > 0) {
          assert.equal(row.dividerHeight, '1px',
            `${label} row ${index + 1} divider should remain one thin pixel.`);
          assert.equal(row.dividerRadius, '0px',
            `${label} row ${index + 1} divider should have square ends.`);
          assert.notEqual(row.dividerBackground, 'rgba(0, 0, 0, 0)',
            `${label} row ${index + 1} divider should be visible.`);
        }
        if (row.paceText) {
          assert.equal(row.paceWhiteSpace, 'nowrap',
            `${label} row ${index + 1} pace unit should remain intact.`);
          assert.equal(row.paceBackground, 'rgba(0, 0, 0, 0)',
            `${label} row ${index + 1} pace indicator should have no pill background.`);
          if (row.paceText.includes('▼')) {
            assert.equal(row.paceColor, 'rgb(34, 197, 94)',
              `${label} row ${index + 1} faster pace should use Bright green.`);
          } else if (row.paceText.includes('▲')) {
            assert.equal(row.paceColor, 'rgb(239, 68, 68)',
              `${label} row ${index + 1} slower pace should use Bright red.`);
          }
          assert.ok(row.paceRight && row.paceRight <= row.chevronLeft,
            `${label} row ${index + 1} pace indicator should stay separated from the chevron.`);
        }
        assert.ok(row.iconWidth && row.iconWidth <= 40 && row.iconHeight && row.iconHeight <= 40,
          `${label} row ${index + 1} activity icon must remain bounded.`);
        assert.ok(row.iconSvgWidth && row.iconSvgWidth <= 22 && row.iconSvgHeight && row.iconSvgHeight <= 22,
          `${label} row ${index + 1} activity icon SVG must remain bounded.`);
        assert.equal(row.nestedButtons, 0, `${label} row ${index + 1} must not nest buttons.`);
        assert.match(row.accessibleName ?? '', /^Open (?:run|walk) details/);
      }

      const historyRow = activityCard.locator('.cardio-activity-row').first();
      await historyRow.hover();
      const hoverLayout = await historyRow.evaluate(element => ({
        background: getComputedStyle(element).backgroundColor,
        radius: getComputedStyle(element).borderRadius
      }));
      assert.notEqual(hoverLayout.background, 'rgba(0, 0, 0, 0)',
        `${label} row hover should use a contained background.`);
      assert.equal(hoverLayout.radius, '12px',
        `${label} row hover should retain rounded geometry.`);
      await historyRow.focus();
      const focusLayout = await historyRow.evaluate(element => ({
        outlineStyle: getComputedStyle(element).outlineStyle,
        outlineWidth: getComputedStyle(element).outlineWidth,
        radius: getComputedStyle(element).borderRadius
      }));
      assert.equal(focusLayout.outlineStyle, 'solid',
        `${label} row keyboard focus should remain visible.`);
      assert.equal(focusLayout.outlineWidth, '2px',
        `${label} row keyboard focus should use a 2px outline.`);
      assert.equal(focusLayout.radius, '12px',
        `${label} row keyboard focus should retain rounded geometry.`);

      const allActivitiesLayout = await page.locator('.cardio-all-activities-summary').evaluate(element => {
        const metrics = [...element.querySelectorAll<HTMLElement>('.cardio-activity-summary__metric')];
        const headings = [...element.querySelectorAll<HTMLElement>('dt')];
        const values = [...element.querySelectorAll<HTMLElement>('dd')];
        const heading = element.querySelector<HTMLElement>('.cardio-activity-summary__heading');
        const headingTitle = heading?.querySelector<HTMLElement>('h2');
        const metricsContainer = element.querySelector<HTMLElement>('.cardio-activity-summary__metrics');
        const explanation = element.querySelector<HTMLElement>('.cardio-activity-summary__explanation');
        return {
          subtitle: element.querySelector<HTMLElement>('.cardio-activity-summary__heading p')?.textContent?.trim(),
          cardPadding: getComputedStyle(element).padding,
          headingMarginBottom: heading ? getComputedStyle(heading).marginBottom : null,
          headingFontSize: headingTitle ? getComputedStyle(headingTitle).fontSize : null,
          explanationText: explanation?.textContent?.trim() ?? null,
          explanationFontSize: explanation ? getComputedStyle(explanation).fontSize : null,
          explanationMarginTop: explanation ? getComputedStyle(explanation).marginTop : null,
          metricCount: metrics.length,
          metricColumns: metricsContainer ? getComputedStyle(metricsContainer).gridTemplateColumns : null,
          metricWidth: metrics[0]?.getBoundingClientRect().width,
          metricHeights: metrics.map(metric => metric.getBoundingClientRect().height),
          headingAlignments: headings.map(heading => getComputedStyle(heading).textAlign),
          valueAlignments: values.map(value => getComputedStyle(value).textAlign),
          dividers: metrics.slice(1).map(metric => getComputedStyle(metric, '::before').height),
          dividerHeights: metrics.slice(1).map(metric => {
            const pseudo = getComputedStyle(metric, '::before');
            return pseudo.height;
          }),
          documentWidth: document.documentElement.scrollWidth
        };
      });
      assert.equal(allActivitiesLayout.subtitle, 'All-time totals.', `${label} All Activities subtitle`);
      assert.equal(allActivitiesLayout.cardPadding, '12px', `${label} All Activities should reduce outer padding.`);
      assert.equal(allActivitiesLayout.headingMarginBottom, '6px', `${label} All Activities should reduce header-to-metrics gap.`);
      const textScale = textSize === 'small' ? 1 : textSize === 'medium' ? 1.125 : 1.25;
      assert.equal(allActivitiesLayout.headingFontSize, `${20 * textScale}px`,
        `${label} All Activities should preserve the shared 20px heading.`);
      if (allActivitiesLayout.explanationText) {
        assert.equal(allActivitiesLayout.explanationFontSize, `${10 * textScale}px`,
          `${label} All Activities partial calorie text should remain smaller.`);
        assert.equal(allActivitiesLayout.explanationMarginTop, '4px',
          `${label} All Activities partial calorie text should stay close to the metrics.`);
        assert.match(allActivitiesLayout.explanationText, /^Estimated calories available for \d+ of \d+ activities$/,
          `${label} All Activities partial calorie text should show its actual counts.`);
      }
      assert.equal(allActivitiesLayout.metricCount, 3, `${label} All Activities should keep three equal columns.`);
      assert.ok(allActivitiesLayout.metricWidth && allActivitiesLayout.metricWidth > 0);
      assert.ok(allActivitiesLayout.metricHeights.every(height => Math.abs(height - allActivitiesLayout.metricHeights[0]!) < 0.5),
        `${label} All Activities metric columns should keep equal heights.`);
      assert.ok(allActivitiesLayout.headingAlignments.every(alignment => alignment === 'center'),
        `${label} All Activities labels should be centered.`);
      assert.ok(allActivitiesLayout.valueAlignments.every(alignment => alignment === 'center'),
        `${label} All Activities values should be centered.`);
      assert.ok(allActivitiesLayout.dividers.every(width => width !== '0px'),
        `${label} All Activities should keep subtle dividers.`);
      assert.equal(allActivitiesLayout.documentWidth, viewportWidth);

      const latestLayout = await page.locator('.cardio-latest-activity').evaluate(element => {
        const metrics = [...element.querySelectorAll<HTMLElement>('.cardio-activity-performance__metrics > div')];
        const comparison = element.querySelector<HTMLElement>('.cardio-activity-comparison');
        const deltas = comparison
          ? [...comparison.querySelectorAll<HTMLElement>('.cardio-activity-comparison__delta')]
          : [];
        if (deltas.length === 3) {
          const sampleValues = [
            null,
            { text: '+289', unit: 'kcal' },
            { text: '+2.2', unit: 'mi' }
          ] as const;
          deltas.forEach((delta, index) => {
            const sample = sampleValues[index];
            if (!sample) return;
            const strong = delta.querySelector<HTMLElement>('dd strong');
            if (!strong) return;
            const caret = document.createElement('span');
            caret.className = 'cardio-activity-comparison__delta-caret';
            caret.setAttribute('aria-hidden', 'true');
            caret.textContent = '▲';
            const text = document.createElement('span');
            text.className = 'cardio-activity-comparison__delta-text';
            text.textContent = sample.text;
            const unit = document.createElement('span');
            unit.className = 'cardio-activity-comparison__delta-unit';
            unit.textContent = sample.unit;
            strong.replaceChildren(caret, document.createTextNode(' '), text,
              document.createTextNode(' '), unit);
          });
        }
        const deltaLayout = comparison
          ? [...comparison.querySelectorAll<HTMLElement>('.cardio-activity-comparison__delta')].map(delta => {
              const dt = delta.querySelector<HTMLElement>('dt');
              const dd = delta.querySelector<HTMLElement>('dd');
              const strong = delta.querySelector<HTMLElement>('dd strong');
              const icon = delta.querySelector<HTMLElement>('.cardio-activity-comparison__delta-icon');
              const caret = strong?.querySelector<HTMLElement>('.cardio-activity-comparison__delta-caret');
              const text = strong?.querySelector<HTMLElement>('.cardio-activity-comparison__delta-text');
              const unit = strong?.querySelector<HTMLElement>('.cardio-activity-comparison__delta-unit');
              const dtRect = dt?.getBoundingClientRect();
              const ddRect = dd?.getBoundingClientRect();
              const iconRect = icon?.getBoundingClientRect();
              const strongRect = strong?.getBoundingClientRect();
              const deltaRect = delta.getBoundingClientRect();
              const valuePartsFit = [caret, text, unit].every(part => {
                const rect = part?.getBoundingClientRect();
                return !!rect && rect.left >= deltaRect.left - 1
                  && rect.right <= deltaRect.right + 1;
              });
              return {
                background: getComputedStyle(delta).backgroundColor,
                height: delta.getBoundingClientRect().height,
                strongFontSize: strong ? getComputedStyle(strong).fontSize : null,
                strongColor: strong ? getComputedStyle(strong).color : null,
                strongClass: strong?.className ?? null,
                caretFontSize: caret ? getComputedStyle(caret).fontSize : null,
                textFontSize: text ? getComputedStyle(text).fontSize : null,
                unitFontSize: unit ? getComputedStyle(unit).fontSize : null,
                caretText: caret?.textContent?.trim() ?? null,
                valueText: text?.textContent?.trim() ?? null,
                unitText: unit?.textContent?.trim() ?? null,
                strongFits: !!strongRect
                  && strongRect.left >= deltaRect.left - 1
                  && strongRect.right <= deltaRect.right + 1
                  && valuePartsFit,
                iconAndLabel: !!dtRect && !!iconRect
                  && Math.abs(iconRect.top - dtRect.top) < 2
                  && iconRect.left < dtRect.right,
                valueBelowLabel: !!dtRect && !!ddRect && ddRect.top >= dtRect.bottom - 1
              };
            })
          : [];
        const icons = metrics.map(metric => {
          const icon = metric.querySelector<HTMLElement>('.cardio-activity-performance__icon');
          const dt = metric.querySelector<HTMLElement>('dt');
          const dd = metric.querySelector<HTMLElement>('dd');
          const iconBounds = icon?.getBoundingClientRect();
          const dtBounds = dt?.getBoundingClientRect();
          const ddBounds = dd?.getBoundingClientRect();
          return {
            width: iconBounds?.width,
            height: iconBounds?.height,
            svgWidth: icon?.querySelector('svg')?.getBoundingClientRect().width,
            svgHeight: icon?.querySelector('svg')?.getBoundingClientRect().height,
            labelBelowIcon: !!iconBounds && !!dtBounds && dtBounds.top >= iconBounds.bottom,
            valueBelowLabel: !!dtBounds && !!ddBounds && ddBounds.top >= dtBounds.bottom
          };
        });
        return {
          metricCount: metrics.length,
          metricColumns: getComputedStyle(metrics[0]?.parentElement ?? element).gridTemplateColumns,
          comparisonBackground: comparison ? getComputedStyle(comparison).backgroundColor : null,
          comparisonRadius: comparison ? getComputedStyle(comparison).borderRadius : null,
          comparisonPadding: comparison ? getComputedStyle(comparison).padding : null,
          comparisonBorder: comparison ? getComputedStyle(comparison).borderTopWidth : null,
          deltaCount: deltas.length,
          deltaColumns: comparison ? getComputedStyle(comparison.querySelector('.cardio-activity-comparison__deltas') as Element).gridTemplateColumns : null,
          deltaLayout,
          icons
        };
      });
      assert.equal(latestLayout.metricCount, 3, `${label} should keep three metric columns.`);
      assert.equal(latestLayout.deltaCount, 3, `${label} should keep three comparison areas.`);
      assert.equal(latestLayout.comparisonBackground, 'rgba(0, 0, 0, 0)',
        `${label} comparison outer surface should remain transparent.`);
      assert.equal(latestLayout.comparisonRadius, '0px',
        `${label} comparison outer surface should not use rounded corners.`);
      assert.equal(latestLayout.comparisonPadding, '10px 0px 0px',
        `${label} comparison outer surface should not use inset card padding.`);
      const expectedDeltaColumns = 3;
      const deltaColumnCount = latestLayout.deltaColumns
        ?.trim().split(/\s+/).filter(Boolean).length ?? 0;
      assert.equal(deltaColumnCount, expectedDeltaColumns,
        `${label} comparison should use ${expectedDeltaColumns} direct column(s).`);
      for (const icon of latestLayout.icons) {
        assert.ok(icon.width && icon.width <= 24 && icon.height && icon.height <= 24,
          `${label} metric icon wrapper should stay bounded.`);
        assert.ok(icon.svgWidth && icon.svgWidth <= 24 && icon.svgHeight && icon.svgHeight <= 24,
          `${label} metric SVG should stay bounded.`);
        assert.equal(icon.labelBelowIcon, true, `${label} label should sit below its icon.`);
        assert.equal(icon.valueBelowLabel, true, `${label} value should sit below its label.`);
      }
      if (latestLayout.deltaLayout.length === 3) {
        for (const tile of latestLayout.deltaLayout) {
          assert.equal(tile.iconAndLabel, true, `${label} tile icon and label should share one row.`);
          assert.equal(tile.valueBelowLabel, true, `${label} tile value should sit below its label.`);
          assert.equal(tile.strongFits, true, `${label} tile delta, caret, and unit should stay together.`);
          assert.notEqual(tile.background, 'rgba(0, 0, 0, 0)', `${label} comparison tile should be shaded.`);
          const textScale = textSize === 'small' ? 1 : textSize === 'medium' ? 1.125 : 1.25;
          assert.equal(tile.strongFontSize, `${18 * textScale}px`,
            `${label} tile middle-row delta text should remain 18px at standard size.`);
          assert.equal(tile.caretFontSize, `${12 * textScale}px`,
            `${label} tile caret should remain 12px at standard size.`);
          assert.equal(tile.unitFontSize, `${13 * textScale}px`,
            `${label} tile unit should remain 13px at standard size.`);
          assert.equal(tile.textFontSize, `${18 * textScale}px`,
            `${label} tile numeric text should remain 18px at standard size.`);
          if (tile.strongClass?.includes('--positive')) {
            assert.equal(tile.strongColor, 'rgb(34, 197, 94)',
              `${label} positive tile should use Bright green.`);
            if (tile.valueText === '+289') {
              assert.equal(tile.unitText, 'kcal',
                `${label} ▲ +289 kcal must remain a single contained delta.`);
            } else if (tile.valueText === '+2.2') {
              assert.equal(tile.unitText, 'mi',
                `${label} ▲ +2.2 mi must remain a single contained delta.`);
            }
          } else if (tile.strongClass?.includes('--negative')) {
            assert.equal(tile.strongColor, 'rgb(239, 68, 68)',
              `${label} negative tile should use Bright red.`);
          }
        }
        assert.ok(latestLayout.deltaLayout.every(tile =>
          Math.abs(tile.height - latestLayout.deltaLayout[0]!.height) < 0.5
        ), `${label} comparison tiles should have equal heights.`);
      }
    }
  }

  await page.getByRole('button', { name: 'Add activity' }).click();
  const calorieDialog = page.getByRole('dialog', { name: 'Log activity' });
  await calorieDialog.getByRole('combobox', { name: 'Activity type' }).selectOption('run');
  const calorieInfo = calorieDialog.locator('.cardio-calorie-estimate__help summary');
  await calorieDialog.getByRole('spinbutton', { name: 'Seconds' }).focus();
  await page.keyboard.press('Tab');
  const infoFocus = await calorieInfo.evaluate(element => ({
    focused: document.activeElement === element,
    visible: element.matches(':focus-visible'),
    outlineStyle: getComputedStyle(element).outlineStyle,
    outlineWidth: getComputedStyle(element).outlineWidth
  }));
  assert.deepEqual(infoFocus, {
    focused: true,
    visible: true,
    outlineStyle: 'solid',
    outlineWidth: '2px'
  }, 'Estimated-calorie information must have a visible keyboard-focus indicator.');
  await page.keyboard.press('Enter');
  await calorieDialog.getByText(/rough gross-energy estimate, not active calories/).waitFor();
  await calorieDialog.getByRole('button', { name: 'Cancel' }).click();
  await calorieDialog.waitFor({ state: 'detached' });

  await page.setViewportSize({ width: 375, height: 844 });
  await setPreviewTextSize(page, 'large');
  await page.getByRole('button', { name: 'Add activity' }).click();
  const markerRunDialog = page.getByRole('dialog', { name: 'Log activity' });
  await markerRunDialog.getByRole('combobox', { name: 'Activity type' }).selectOption('run');
  await markerRunDialog.getByLabel('Distance (miles)').fill('1.23');
  await markerRunDialog.getByLabel('Notes (optional)')
    .fill('Synthetic run detail note. '.repeat(35));
  await markerRunDialog.getByRole('button', { name: 'Save activity' }).click();
  await markerRunDialog.waitFor({ state: 'detached' });
  await cardioTabs.getByRole('tab', { name: 'Insights' }).click();
  const runMarker = page.locator('.cardio-week-day.is-today .cardio-week-day__marker');
  await runMarker.scrollIntoViewIfNeeded();
  const markerDetails = await runMarker.evaluate(button => {
    const tooltip = button.nextElementSibling;
    const zone = button.closest('.tool-zone');
    const accent = zone?.querySelector<HTMLElement>('.tool-zone__purpose');
    return {
      label: button.getAttribute('aria-label'),
      describedBy: button.getAttribute('aria-describedby'),
      markerColor: getComputedStyle(button).color,
      accentColor: accent ? getComputedStyle(accent).color : null,
      tooltipText: tooltip?.textContent,
      tooltipInitiallyHidden: tooltip ? getComputedStyle(tooltip).display === 'none' : false
    };
  });
  assert.match(markerDetails.label ?? '', /View 2 activities.*1\.23 mile run/);
  assert.ok(markerDetails.describedBy);
  assert.equal(markerDetails.markerColor, markerDetails.accentColor,
    'Logged-run markers use the existing Insights blue.');
  assert.ok(markerDetails.tooltipText?.includes('1.23 mile run'));
  assert.equal(markerDetails.tooltipInitiallyHidden, true);
  await runMarker.hover();
  assert.equal(await runMarker.evaluate(button =>
    getComputedStyle(button.nextElementSibling as HTMLElement).display), 'block');
  await page.mouse.move(0, 0);
  await runMarker.focus();
  assert.equal(await runMarker.evaluate(button => document.activeElement === button), true);
  assert.equal(await runMarker.evaluate(button =>
    getComputedStyle(button.nextElementSibling as HTMLElement).display), 'block');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Shift+Tab');
  const markerFocus = await runMarker.evaluate(button => {
    const strip = button.closest<HTMLElement>('.cardio-week-strip');
    const bounds = button.getBoundingClientRect();
    const style = getComputedStyle(button);
    if (!strip) throw new Error('Cardio run marker needs its weekly calendar.');
    return {
      active: document.activeElement === button,
      visible: button.matches(':focus-visible'),
      outlineStyle: style.outlineStyle,
      outlineWidth: style.outlineWidth,
      right: bounds.right,
      viewportWidth: document.documentElement.clientWidth,
      stripOverflow: getComputedStyle(strip).overflow
    };
  });
  assert.equal(markerFocus.active, true);
  assert.equal(markerFocus.visible, true);
  assert.equal(markerFocus.outlineStyle, 'solid');
  assert.equal(markerFocus.outlineWidth, '2px');
  assert.ok(markerFocus.right <= markerFocus.viewportWidth);
  assert.equal(markerFocus.stripOverflow, 'visible');

  const beforeDetailsScroll = await page.evaluate(() => document.scrollingElement?.scrollTop ?? 0);
  await runMarker.click();
  const runPopover = page.getByRole('dialog', { name: /Activities on/ });
  const popoverBounds = await runPopover.boundingBox();
  assert.ok(popoverBounds);
  assert.ok(popoverBounds!.x >= 0 && popoverBounds!.y >= 0);
  assert.ok(popoverBounds!.x + popoverBounds!.width <= 376,
    `Popover right edge ${popoverBounds!.x + popoverBounds!.width} should stay within the mobile viewport.`);
  assert.ok(popoverBounds!.y + popoverBounds!.height <= 845,
    `Popover bottom edge ${popoverBounds!.y + popoverBounds!.height} should stay within the mobile viewport.`);
  assert.equal(await runPopover.getByText('1.23 mile run').isVisible(), true);
  await runPopover.getByRole('button', { name: /Details for 1.23 mile run/ }).click();
  assert.equal(await cardioTabs.getByRole('tab', { name: 'Activities' }).getAttribute('aria-selected'), 'true');
  const runDetailsDialog = page.getByRole('dialog', { name: 'Run details' });
  const detailLayout = await runDetailsDialog.evaluate(dialog => {
    const bounds = dialog.getBoundingClientRect();
    const scrollRegion = dialog.querySelector<HTMLElement>('.money-goal-dialog__scroll-region');
    const close = dialog.querySelector<HTMLElement>('.money-goal-dialog__close');
    if (!scrollRegion || !close) throw new Error('Run details needs a scroll region and top close control.');
    const before = scrollRegion.scrollTop;
    scrollRegion.scrollTop = scrollRegion.scrollHeight;
    return {
      left: bounds.left,
      top: bounds.top,
      width: bounds.width,
      height: bounds.height,
      viewportHeight: document.documentElement.clientHeight,
      overflowY: getComputedStyle(scrollRegion).overflowY,
      scrollHeight: scrollRegion.scrollHeight,
      clientHeight: scrollRegion.clientHeight,
      scrollTop: scrollRegion.scrollTop,
      initialScrollTop: before,
      closeTop: close.getBoundingClientRect().top
    };
  });
  assert.deepEqual({
    left: detailLayout.left,
    top: detailLayout.top,
    width: detailLayout.width,
    height: detailLayout.height,
    overflowY: detailLayout.overflowY
  }, {
    left: 0,
    top: 0,
    width: 375,
    height: detailLayout.viewportHeight,
    overflowY: 'auto'
  });
  assert.ok(detailLayout.scrollHeight > detailLayout.clientHeight);
  assert.ok(detailLayout.scrollTop > detailLayout.initialScrollTop,
    'Run details content should scroll inside the full-screen dialog.');
  assert.ok(detailLayout.closeTop >= 0 && detailLayout.closeTop < 80,
    'The Close control stays in the persistent top-right header.');
  assert.equal(await runDetailsDialog.getByText('1.23 miles').isVisible(), true);
  assert.equal(await runDetailsDialog.getByText('Not recorded').isVisible(), true);
  await runDetailsDialog.getByRole('button', { name: 'Close run details' }).click();
  await runDetailsDialog.waitFor({ state: 'detached' });
  assert.equal(await page.evaluate(() => document.scrollingElement?.scrollTop ?? 0), beforeDetailsScroll,
    'Closing run details restores the page scroll position.');
  assert.match(await page.evaluate(() => document.activeElement?.getAttribute('aria-label') ?? ''),
    /Open (?:latest )?run details for 1\.23 miles/);

  await page.getByRole('button', { name: 'People', exact: true }).click();
  const peopleCard = page.locator('.people-view__list .people-card').first();
  const peopleCardButton = peopleCard.locator('.people-card__open');
  await peopleCardButton.waitFor();
  assert.equal(await peopleCardButton.getAttribute('aria-label'),
    'Open profile for Alexandria-Brooks-Williams-ExtremelyLong Synthetic Person');
  assert.equal(await peopleCard.locator('.people-card__name').textContent(),
    'Alexandria-Brooks-Williams-ExtremelyLong');
  assert.equal(await peopleCard.locator('.people-card__relationship').textContent(),
    'A very long synthetic relationship that wraps at narrow widths');
  assert.equal(await peopleCard.locator('.people-card__classification').textContent(), 'Marriage');
  assert.equal(await peopleCard.locator('.people-card__connection-label').textContent(), 'Connected');
  assert.equal(await peopleCard.locator('.people-card__connection-time').textContent(), '1 wk ago');
  assert.equal(await peopleCard.locator('.people-card__age').textContent(), 'Age 47');
  assert.equal(await peopleCard.locator('.people-card__age').count(), 1);
  assert.ok(await peopleCard.locator('.person-badge-avatar').count() > 0,
    'People cards retain the initials fallback when there is no saved photo.');

  for (const textSize of ['small', 'medium', 'large'] as const) {
    await setPreviewTextSize(page, textSize);
    for (const viewportWidth of [375, 390, 430]) {
      await page.setViewportSize({ width: viewportWidth, height: 844 });
      const layout = await peopleCard.evaluate(card => {
        const button = card.querySelector<HTMLElement>('.people-card__open');
        const score = card.querySelector<HTMLElement>('.people-card__score');
        const connection = card.querySelector<HTMLElement>('.people-card__connection-detail');
        const age = card.querySelector<HTMLElement>('.people-card__age');
        const footer = card.querySelector<HTMLElement>('.people-card__birthday-footer');
        const birthdayIcon = card.querySelector<HTMLElement>('.people-card__birthday svg');
        const classification = card.querySelector<HTMLElement>('.people-card__classifications');
        const name = card.querySelector<HTMLElement>('.people-card__name');
        const relationship = card.querySelector<HTMLElement>('.people-card__relationship');
        const avatar = card.querySelector<HTMLElement>('.person-badge-avatar');
        if (!button || !score || !connection || !age || !footer || !birthdayIcon
          || !classification || !name || !relationship || !avatar) {
          throw new Error('The synthetic People card is missing required content.');
        }
        const rect = (element: Element) => {
          const bounds = element.getBoundingClientRect();
          return {
            left: bounds.left,
            right: bounds.right,
            top: bounds.top,
            bottom: bounds.bottom
          };
        };
        const style = getComputedStyle(button);
        const buttonBounds = rect(button);
        return {
          viewportWidth: document.documentElement.clientWidth,
          documentWidth: document.documentElement.scrollWidth,
          contentLeft: buttonBounds.left + Number.parseFloat(style.paddingLeft),
          contentRight: buttonBounds.right - Number.parseFloat(style.paddingRight),
          score: rect(score),
          connection: rect(connection),
          age: rect(age),
          footer: rect(footer),
          birthdayIcon: rect(birthdayIcon),
          classification: rect(classification),
          name: rect(name),
          relationship: rect(relationship),
          avatar: rect(avatar)
        };
      });
      const label = `People card at ${viewportWidth}px / ${textSize} text`;
      assert.equal(layout.viewportWidth, viewportWidth, `${label} viewport width`);
      assert.equal(layout.documentWidth, viewportWidth, `${label} must not overflow horizontally`);
      for (const [name, right] of [
        ['Health score', layout.score.right],
        ['Connected badge', layout.connection.right],
        ['Age', layout.age.right],
        ['divider', layout.footer.right]
      ] as const) {
        assert.ok(Math.abs(right - layout.contentRight) <= 1,
          `${label} ${name} right edge ${right} must align to shared content edge ${layout.contentRight}.`);
      }
      for (const [name, left] of [
        ['category badge group', layout.classification.left],
        ['birthday icon', layout.birthdayIcon.left],
        ['divider', layout.footer.left]
      ] as const) {
        assert.ok(Math.abs(left - layout.contentLeft) <= 1,
          `${label} ${name} left edge ${left} must align to shared content edge ${layout.contentLeft}.`);
      }
      assert.ok(layout.avatar.left < layout.name.left && layout.avatar.right < layout.name.left,
        `${label} photo should sit to the left of the name.`);
      assert.ok(layout.relationship.top >= layout.name.bottom,
        `${label} relationship should sit below the name.`);
    }
  }

await peopleCardButton.click();
await page.getByRole('tab', { name: 'Connections' }).click();
const sparkCard = page.locator('.person-spark-card').first();
await sparkCard.waitFor({ state: 'visible' });
assert.equal(await page.locator('.person-spark-card').count(), 13,
  'The Person Sparks section should show its open Sparks but not the completed record.');
assert.equal(await page.locator('.person-spark-card').filter({ hasText: 'Watch Backrooms' }).count(), 0,
  'The completed same-title Spark must not appear in the Person open list.');
assert.equal(await page.getByRole('button', { name: /Watch Backrooms, Spark connection/ }).count(), 1,
  'A same-title Connection remains visible in history without making a completed Spark appear open.');
const sparkDisclosure = sparkCard.getByRole('button', {
  name: 'Expand Spark Plan a deliberately long one-off Spark title that wraps naturally at mobile sizes'
});
assert.equal(await sparkDisclosure.getAttribute('aria-expanded'), 'false',
  'Spark cards must start collapsed.');
const compactSparkStyle = await sparkCard.evaluate(card => {
  const chevron = card.querySelector<HTMLElement>('.person-spark-card__chevron');
  const title = card.querySelector<HTMLElement>('.person-spark-card__compact-title');
  const disclosure = card.querySelector<HTMLElement>('.person-spark-card__disclosure');
  if (!chevron || !title || !disclosure) {
    throw new Error('The compact Spark row is missing its disclosure content.');
  }
  const centerY = (element: HTMLElement) => {
    const bounds = element.getBoundingClientRect();
    return bounds.top + bounds.height / 2;
  };
  return {
    cardBackground: getComputedStyle(card).backgroundColor,
    chevronBackground: getComputedStyle(chevron).backgroundColor,
    chevronBorder: getComputedStyle(chevron).borderTopColor,
    chevronColor: getComputedStyle(chevron).color,
    chevronRadius: getComputedStyle(chevron).borderRadius,
    chevronWidth: chevron.getBoundingClientRect().width,
    titleOverflow: getComputedStyle(title).textOverflow,
    titleWhiteSpace: getComputedStyle(title).whiteSpace,
    hasSparkle: card.querySelector('.person-spark-card__sparkle') !== null,
    disclosureHeight: disclosure.getBoundingClientRect().height,
    centerDifference: Math.max(
      Math.abs(centerY(chevron) - centerY(title))
    )
  };
});
assert.equal(compactSparkStyle.cardBackground, 'rgb(255, 255, 255)',
  'Collapsed Spark rows should remain white.');
assert.equal(compactSparkStyle.chevronBackground, 'rgb(254, 251, 230)',
  'The compact disclosure control should use the pale-yellow Spark surface.');
assert.equal(compactSparkStyle.chevronBorder, 'rgb(230, 228, 164)',
  'The compact disclosure control should have a subtle gold border.');
assert.equal(compactSparkStyle.chevronColor, 'rgb(138, 98, 0)',
  'The compact disclosure chevron should be gold.');
assert.equal(compactSparkStyle.chevronRadius, '50%',
  'The compact Spark chevron should sit in a circular control.');
assert.equal(compactSparkStyle.chevronWidth, 30,
  'The compact Spark chevron should be 30px.');
assert.equal(compactSparkStyle.titleOverflow, 'ellipsis',
  'The compact Spark title should ellipsize on one line.');
assert.equal(compactSparkStyle.titleWhiteSpace, 'nowrap',
  'The compact Spark title should remain on one line.');
assert.equal(compactSparkStyle.hasSparkle, false,
  'Compact Spark cards must not include a leading sparkle.');
assert.ok(compactSparkStyle.disclosureHeight >= 44,
  'The compact Spark row should preserve an accessible touch target.');
assert.ok(compactSparkStyle.centerDifference < 1,
  'The title and chevron should remain vertically centered.');
assert.equal(await sparkCard.locator('.person-spark-card__description').count(), 0,
  'Collapsed Spark rows must not show the expanded description.');
await sparkDisclosure.click();
assert.equal(await sparkCard.locator('.person-spark-card__title').textContent(),
  'Plan a deliberately long one-off Spark title that wraps naturally at mobile sizes');
assert.equal(await sparkCard.locator('.person-spark-card__people .person-badge-visual').count(), 2);
assert.match((await sparkCard.locator('.person-spark-card__footer').innerText()).trim(), /^Someday/);
assert.equal(await sparkCard.getByRole('button', { name: /Notes/ }).count(), 0,
  'Expanded Spark cards should not expose a Notes action.');
assert.equal(await sparkCard.locator('.person-spark-card__description').count(), 1);
assert.equal(await sparkCard.getByRole('button', { name: /Actions for/ }).count(), 0);
for (const textSize of ['small', 'medium', 'large'] as const) {
  await setPreviewTextSize(page, textSize);
  for (const viewportWidth of [375, 390, 430]) {
    await page.setViewportSize({ width: viewportWidth, height: 844 });
    const layout = await sparkCard.evaluate(card => {
      const element = card as HTMLElement;
      const rect = (selector: string) => {
        const target = element.querySelector<HTMLElement>(selector);
        if (!target) throw new Error(`Missing Spark layout element: ${selector}`);
        const bounds = target.getBoundingClientRect();
        return {
          left: bounds.left,
          right: bounds.right,
          top: bounds.top,
          bottom: bounds.bottom,
          width: bounds.width,
          height: bounds.height,
          scrollWidth: target.scrollWidth,
          clientWidth: target.clientWidth
        };
      };
      const bounds = element.getBoundingClientRect();
      const associationRow = rect('.person-spark-card__association-row');
      const people = rect('.person-spark-card__people');
      const actionRow = rect('.person-spark-card__action-row');
      const action = rect('.person-spark-card__do-it');
      const edit = rect('.person-spark-card__edit');
      const collapse = rect('.person-spark-card__collapse');
      const dueDate = rect('.person-spark-card__due-date');
      const actionElement = element.querySelector<HTMLElement>('.person-spark-card__do-it');
      if (!actionElement) throw new Error('The active Spark is missing its Do it button.');
      const dueDateElement = element.querySelector<HTMLElement>('.person-spark-card__due-date');
      if (!dueDateElement) throw new Error('The active Spark is missing its due-date label.');
      const sharedTend = document.createElement('button');
      sharedTend.className = 'rhythm-card__tend';
      element.append(sharedTend);
      const actionStyle = getComputedStyle(actionElement);
      const sharedTendStyle = getComputedStyle(sharedTend);
      const actionSizing = {
        width: actionStyle.width,
        height: actionStyle.height,
        minHeight: actionStyle.minHeight,
        borderRadius: actionStyle.borderRadius,
        padding: actionStyle.padding,
        fontFamily: actionStyle.fontFamily,
        fontSize: actionStyle.fontSize,
        fontWeight: actionStyle.fontWeight,
        lineHeight: actionStyle.lineHeight
      };
      const sharedTendSizing = {
        width: sharedTendStyle.width,
        height: sharedTendStyle.height,
        minHeight: sharedTendStyle.minHeight,
        borderRadius: sharedTendStyle.borderRadius,
        padding: sharedTendStyle.padding,
        fontFamily: sharedTendStyle.fontFamily,
        fontSize: sharedTendStyle.fontSize,
        fontWeight: sharedTendStyle.fontWeight,
        lineHeight: sharedTendStyle.lineHeight
      };
      sharedTend.remove();
      return {
        viewportWidth: document.documentElement.clientWidth,
        documentWidth: document.documentElement.scrollWidth,
        card: {
          left: bounds.left,
          right: bounds.right,
          width: bounds.width,
          scrollWidth: element.scrollWidth,
          clientWidth: element.clientWidth
        },
        background: getComputedStyle(element).backgroundColor,
        borderColor: getComputedStyle(element).borderTopColor,
        actionColor: getComputedStyle(element.querySelector('.person-spark-card__do-it')!).color,
        actionBackground: getComputedStyle(element.querySelector('.person-spark-card__do-it')!).backgroundColor,
        titleColor: getComputedStyle(element.querySelector('.person-spark-card__title')!).color,
        descriptionColor: getComputedStyle(element.querySelector('.person-spark-card__description')!).color,
        title: rect('.person-spark-card__title'),
        description: rect('.person-spark-card__description'),
        associationRow,
        people,
        actionRow,
        action,
        actionSizing,
        sharedTendSizing,
        edit,
        collapse,
        dueDate,
        collapseBackground: getComputedStyle(
          element.querySelector<HTMLElement>('.person-spark-card__collapse')!,
          '::before'
        ).backgroundColor,
        footer: rect('.person-spark-card__footer'),
        cardRadius: getComputedStyle(element).borderRadius,
        cardPadding: getComputedStyle(element).padding,
        titleFontSize: getComputedStyle(element.querySelector('.person-spark-card__title')!).fontSize,
        footerBorderTopWidth: getComputedStyle(element.querySelector('.person-spark-card__footer')!).borderTopWidth,
        dueDateColor: getComputedStyle(dueDateElement).color,
        dueDateWeight: getComputedStyle(dueDateElement).fontWeight,
        dueDateBackground: getComputedStyle(dueDateElement).backgroundColor,
        editColor: getComputedStyle(element.querySelector('.person-spark-card__edit')!).color,
        editBackground: getComputedStyle(element.querySelector('.person-spark-card__edit')!).backgroundColor,
        editBorderWidth: getComputedStyle(element.querySelector('.person-spark-card__edit')!).borderTopWidth,
        badgeBackground: getComputedStyle(element.querySelector('.rhythm-person-badge')!).backgroundColor,
        badgeBorderWidth: getComputedStyle(element.querySelector('.rhythm-person-badge')!).borderTopWidth,
        badgeColor: getComputedStyle(element.querySelector('.rhythm-person-badge')!).color,
        badgeVisualBackground: getComputedStyle(element.querySelector('.person-badge-visual')!).backgroundColor,
        badgeVisualBorderColor: getComputedStyle(element.querySelector('.person-badge-visual')!).borderTopColor,
        badgeVisualColor: getComputedStyle(element.querySelector('.person-badge-visual')!).color,
        avatarBackground: getComputedStyle(element.querySelector('.person-badge-avatar')!).backgroundColor,
        avatarColor: getComputedStyle(element.querySelector('.person-badge-avatar')!).color
      };
    });
    const label = `Spark card at ${viewportWidth}px / ${textSize} text`;
    assert.equal(layout.viewportWidth, viewportWidth, `${label} viewport`);
    assert.equal(layout.documentWidth, viewportWidth, `${label} must not overflow the page`);
    assert.equal(layout.background, 'rgb(255, 255, 255)', `${label} must use a bright-white surface`);
    assert.equal(layout.borderColor, 'rgb(220, 228, 222)', `${label} must use the subtle Tend card border`);
    assert.equal(layout.cardRadius, '20px');
    assert.equal(layout.cardPadding, '12px');
    assert.equal(layout.titleFontSize, textSize === 'small' ? '16px' : textSize === 'medium' ? '18px' : '20px');
    assert.equal(layout.titleColor, 'rgb(32, 39, 35)');
    assert.equal(layout.descriptionColor, 'rgb(94, 107, 99)');
    assert.equal(layout.footerBorderTopWidth, '1px',
      `${label} footer should have a light divider.`);
    assert.equal(layout.dueDateColor, 'rgb(148, 107, 0)');
    assert.ok(Number(layout.dueDateWeight) >= 600);
    assert.equal(layout.dueDateBackground, layout.collapseBackground,
      `${label} due-date/Someday badge should match the Spark chevron surface.`);
    assert.ok(contrastRatio(layout.dueDateColor, 'rgb(255, 255, 255)') >= 4.5,
      `${label} due-date label contrast against the white card must meet 4.5:1.`);
    assert.equal(layout.editColor, 'rgb(94, 107, 99)');
    assert.equal(layout.editBackground, 'rgba(0, 0, 0, 0)');
    assert.equal(layout.editBorderWidth, '0px');
    assert.equal(layout.badgeBackground, 'rgba(0, 0, 0, 0)');
    assert.equal(layout.badgeBorderWidth, '0px', `${label} must not double-outline People badges.`);
    assert.equal(layout.badgeVisualBackground, 'rgb(247, 249, 247)');
    assert.equal(layout.badgeVisualBorderColor, 'rgb(220, 228, 222)');
    assert.equal(layout.badgeVisualColor, 'rgb(36, 107, 82)');
    assert.equal(layout.avatarBackground, 'rgb(229, 242, 235)');
    assert.equal(layout.avatarColor, 'rgb(36, 107, 82)');
    assert.ok(contrastRatio(layout.actionColor, layout.actionBackground) >= 4.5,
      `${label} action text contrast must meet 4.5:1.`);
    assert.equal(layout.actionColor, 'rgb(255, 255, 255)');
    assert.equal(layout.actionBackground, 'rgb(36, 107, 82)');
    assert.equal(layout.action.width, 92,
      `${label} Do it should use the standard Rhythm Tend width.`);
    assert.equal(layout.action.height, 44,
      `${label} Do it should use the standard Rhythm Tend height.`);
    assert.deepEqual(layout.actionSizing, layout.sharedTendSizing,
      `${label} Do it should inherit the shared Rhythm Tend sizing and typography.`);
    assert.equal(layout.edit.width, 44);
    assert.equal(layout.edit.height, 44);
    assert.equal(layout.edit.right, layout.footer.right);
    assert.ok(layout.card.scrollWidth <= layout.card.clientWidth + 1,
      `${label} card content must not overflow its border.`);
    for (const [name, bounds] of [
      ['title', layout.title],
      ['description', layout.description],
      ['association row', layout.associationRow],
      ['action row', layout.actionRow],
      ['footer', layout.footer],
      ['edit control', layout.edit],
      ['due date', layout.dueDate],
      ['Do it', layout.action]
    ] as const) {
      assert.ok(bounds.left >= layout.card.left && bounds.right <= layout.card.right,
        `${label} ${name} must remain inside the card.`);
      assert.ok(bounds.scrollWidth <= bounds.clientWidth + 1,
        `${label} ${name} must wrap without clipping.`);
    }
    assert.ok(layout.associationRow.top >= layout.description.bottom - 1,
      `${label} people and edit control should follow the description.`);
    assert.ok(layout.action.right <= layout.card.right,
      `${label} Do it should remain right-aligned.`);
    assert.ok(layout.actionRow.right <= layout.card.right,
      `${label} the action row should remain right-aligned.`);
    assert.ok(layout.action.top >= layout.people.bottom - 1,
      `${label} Do it should occupy a separate row below the people badges.`);
    assert.ok(layout.footer.top >= layout.action.bottom - 1,
      `${label} the footer should remain below the action row.`);
    assert.ok(layout.title.right <= layout.collapse.left,
      `${label} title should use the available width up to the collapse control.`);

    if (textSize === 'small' && viewportWidth === 375) {
      await page.setViewportSize({ width: 375, height: 520 });
    }
    await sparkCard.getByRole('button', { name: 'Edit Spark' }).click();
    const sparkEditor = page.getByRole('dialog', { name: 'Edit Spark' });
    await sparkEditor.waitFor({ state: 'visible' });
    const editorLayout = await sparkEditor.evaluate(dialog => {
      const rect = (element: Element) => {
        const bounds = element.getBoundingClientRect();
        return { left: bounds.left, right: bounds.right, top: bounds.top, bottom: bounds.bottom, width: bounds.width };
      };
      const scrollRegion = dialog.querySelector<HTMLElement>('.money-goal-dialog__scroll-region');
      const actions = dialog.querySelector<HTMLElement>('.person-spark-form__actions');
      const deleteButton = dialog.querySelector<HTMLButtonElement>('.person-spark-form__delete-button');
      const secondaryActions = dialog.querySelector<HTMLElement>('.person-spark-form__secondary-actions');
      const title = dialog.querySelector<HTMLInputElement>('.person-spark-form__fields input');
      const close = dialog.querySelector<HTMLButtonElement>('.money-goal-dialog__close');
      if (!scrollRegion || !actions || !deleteButton || !secondaryActions || !title || !close) {
        throw new Error('Edit Spark is missing its shared dialog structure.');
      }
      return {
        dialog: rect(dialog),
        region: rect(scrollRegion),
        actions: rect(actions),
        deleteButton: rect(deleteButton),
        secondaryActions: rect(secondaryActions),
        actionPosition: getComputedStyle(actions).position,
        actionPaddingBottom: getComputedStyle(actions).paddingBottom,
        actionBackground: getComputedStyle(actions).backgroundColor,
        actionButtonHeights: [...actions.querySelectorAll('button')]
          .map(button => button.getBoundingClientRect().height),
        actionButtonBounds: [...actions.querySelectorAll('button')].map(button => {
          const bounds = button.getBoundingClientRect();
          return { left: bounds.left, right: bounds.right };
        }),
        fieldWidths: [...dialog.querySelectorAll<HTMLElement>('.person-spark-form__fields input, .person-spark-form__fields textarea')]
          .map(field => field.getBoundingClientRect().width),
        focusedTag: document.activeElement?.tagName ?? '',
        regionFocusVisible: scrollRegion.matches(':focus-visible'),
        closeRight: close.getBoundingClientRect().right,
        headerRight: dialog.querySelector('.money-goal-dialog__persistent-header')?.getBoundingClientRect().right ?? 0,
        hasManage: dialog.querySelector('.person-spark-form__manage') !== null,
        hasNotes: dialog.querySelector('.person-spark-form__notes-row') !== null,
        deleteLabel: deleteButton.textContent?.trim() ?? '',
        actionLabels: [...actions.querySelectorAll('button')].map(button => button.textContent?.trim() ?? '')
      };
    });
    assert.ok(editorLayout.dialog.width > 0 && editorLayout.dialog.width <= viewportWidth);
    assert.equal(editorLayout.actionPosition, 'static');
    assert.ok(Number.parseFloat(editorLayout.actionPaddingBottom) >= 12);
    assert.equal(editorLayout.actionBackground, 'rgb(255, 255, 255)');
    assert.ok(editorLayout.actionButtonHeights.every(height => height >= 44));
    assert.ok(editorLayout.actionButtonBounds[0]!.left <= editorLayout.actionButtonBounds[1]!.left,
      `${label} Cancel should remain on the left of the primary action.`);
    assert.ok(editorLayout.actionButtonBounds[1]!.right >= editorLayout.actions.right - 1,
      `${label} the primary action should remain aligned to the right.`);
    assert.ok(editorLayout.fieldWidths.length >= 3);
    assert.ok(editorLayout.fieldWidths.every(width => width > 0 && width <= editorLayout.region.width));
    assert.ok(!['INPUT', 'TEXTAREA', 'SELECT'].includes(editorLayout.focusedTag),
      `${label} Edit Spark must not autofocus a form field.`);
    assert.equal(editorLayout.regionFocusVisible, false,
      `${label} editor opening must not display an outer scroll-region focus ring.`);
    assert.ok(Math.abs(editorLayout.closeRight - editorLayout.headerRight) < 1,
      `${label} Edit Spark Close must remain at the top right.`);
    assert.equal(editorLayout.hasManage, false);
    assert.equal(editorLayout.hasNotes, false);
    assert.equal(editorLayout.deleteLabel, 'Delete Spark');
    assert.deepEqual(editorLayout.actionLabels, ['Cancel', 'Save changes']);
    assert.ok(editorLayout.deleteButton.bottom <= editorLayout.actions.top,
      `${label} Delete Spark should sit above the primary action bar: ${JSON.stringify({
        deleteButton: editorLayout.deleteButton,
        actions: editorLayout.actions
      })}`);

    const peopleRow = sparkEditor.locator('.person-spark-form .rhythm-editor__association-row');
    await peopleRow.click();
    const peoplePicker = page.getByRole('dialog', { name: 'Choose people' });
    await peoplePicker.waitFor({ state: 'visible' });
    assert.equal(await peoplePicker.getByRole('button', { name: 'Done' }).count(), 1);
    assert.equal(await peoplePicker.getByRole('button', { name: 'Cancel' }).count(), 1);
    const fixedOwner = peoplePicker.locator('.rhythm-association-picker__options .rhythm-association-picker__option[disabled][data-selected="true"]');
    assert.equal(await fixedOwner.count(), 1,
      `${label} the Spark owner should remain preselected and fixed in the shared People picker.`);
    await peoplePicker.getByRole('button', { name: 'Cancel' }).click();

    assert.equal(await sparkEditor.getByText('Manage Spark').count(), 0);
    assert.equal(await sparkEditor.getByRole('button', { name: /Archive Spark/ }).count(), 0);
    assert.equal(await sparkEditor.locator('.person-spark-form__delete-button').count(), 1);

    if (textSize === 'small' && viewportWidth === 375) {
      const scrollRegion = sparkEditor.locator('.money-goal-dialog__scroll-region');
      await scrollRegion.focus();
      await page.keyboard.press('End');
      const bottomLayout = await sparkEditor.evaluate(dialog => {
        const region = dialog.querySelector<HTMLElement>('.money-goal-dialog__scroll-region')!;
        const actions = dialog.querySelector<HTMLElement>('.person-spark-form__actions')!;
        const deleteButton = dialog.querySelector<HTMLElement>('.person-spark-form__delete-button')!;
        const regionBounds = region.getBoundingClientRect();
        const actionBounds = actions.getBoundingClientRect();
        const deleteBounds = deleteButton.getBoundingClientRect();
        return {
          scrollTop: region.scrollTop,
          scrollHeight: region.scrollHeight,
          clientHeight: region.clientHeight,
          actionTop: actionBounds.top,
          actionBottom: actionBounds.bottom,
          regionTop: regionBounds.top,
          regionBottom: regionBounds.bottom,
          deleteBottom: deleteBounds.bottom
        };
      });
      assert.ok(bottomLayout.scrollHeight > bottomLayout.clientHeight);
      assert.ok(bottomLayout.scrollTop > 0, 'Long Edit Spark content should scroll with the keyboard.');
      assert.ok(bottomLayout.actionTop >= bottomLayout.regionTop);
      assert.ok(bottomLayout.actionBottom <= bottomLayout.regionBottom,
        'The primary action row should remain reachable at the end of the editor content.');
      assert.ok(bottomLayout.deleteBottom <= bottomLayout.actionTop,
        'Delete Spark should remain reachable above the primary action row.');
    }

    await sparkEditor.getByRole('button', { name: 'Cancel' }).click();
    await sparkEditor.waitFor({ state: 'detached' });

    const addSparkButton = page.locator('.person-spark-panel__add');
    await addSparkButton.click();
    const addEditor = page.getByRole('dialog', { name: 'Add Spark' });
    await addEditor.waitFor({ state: 'visible' });
    assert.equal(await addEditor.locator('select').count(), 0);
    assert.equal(await addEditor.locator('.person-spark-form__notes-row').count(), 0);
    assert.equal(await addEditor.getByRole('button', { name: 'Create Spark' }).count(), 1);
    const addPeopleRow = addEditor.locator('.person-spark-form .rhythm-editor__association-row');
    await addPeopleRow.click();
    const addPeoplePicker = page.getByRole('dialog', { name: 'Choose people' });
    await addPeoplePicker.waitFor({ state: 'visible' });
    assert.equal(
      await addPeoplePicker.locator('.rhythm-association-picker__options .rhythm-association-picker__option[disabled][data-selected="true"]').count(),
      1,
      `${label} Add Spark should preselect its owner in the shared People picker.`
    );
    await addPeoplePicker.getByRole('button', { name: 'Cancel' }).click();
    await addEditor.getByRole('button', { name: 'Cancel' }).click();
    await addEditor.waitFor({ state: 'detached' });
  }
}

const sparkEdit = sparkCard.getByRole('button', { name: 'Edit Spark' });
const addSpark = page.getByRole('button', { name: '+ Add Spark' });
const addSparkStyle = await addSpark.evaluate(button => ({
  background: getComputedStyle(button).backgroundColor,
  color: getComputedStyle(button).color,
  borderColor: getComputedStyle(button).borderTopColor,
  height: getComputedStyle(button).minHeight
}));
assert.equal(addSparkStyle.background, 'rgb(255, 255, 255)');
assert.equal(addSparkStyle.color, 'rgb(36, 107, 82)');
assert.equal(addSparkStyle.borderColor, 'rgb(36, 107, 82)');
assert.equal(addSparkStyle.height, '42px');
assert.ok(contrastRatio(addSparkStyle.color, addSparkStyle.background) >= 4.5,
  'Add Spark text contrast must meet 4.5:1.');
await addSpark.hover();
const addSparkHoverBackground = await addSpark.evaluate(button => getComputedStyle(button).backgroundColor);
assert.equal(await colorsRenderIdentically(page, addSparkHoverBackground, 'rgb(233, 240, 238)'), true,
  'Add Spark hover should render the approved pale-teal surface.');
const disabledAddStyles = await addSpark.evaluate(button => {
  const control = button as HTMLButtonElement;
  control.disabled = true;
  const styles = { opacity: getComputedStyle(control).opacity, cursor: getComputedStyle(control).cursor };
  control.disabled = false;
  return styles;
});
assert.deepEqual(disabledAddStyles, { opacity: '0.55', cursor: 'not-allowed' });
const addBounds = await addSpark.boundingBox();
assert.ok(addBounds);
await page.mouse.move(addBounds.x + addBounds.width / 2, addBounds.y + addBounds.height / 2);
await page.mouse.down();
const addSparkPressedBackground = await addSpark.evaluate(button => getComputedStyle(button).backgroundColor);
assert.equal(await colorsRenderIdentically(page, addSparkPressedBackground, 'rgb(216, 228, 224)'), true,
  'Add Spark pressed state should render the approved teal surface.');
await page.mouse.up();
const addSparkDialog = page.getByRole('dialog', { name: 'Add Spark' });
assert.equal(await addSparkDialog.locator('select').count(), 0,
  'Add Spark should not expose a duplicate owner dropdown.');
assert.equal(await addSparkDialog.locator('.person-spark-form__notes-row').count(), 0);
assert.equal(await addSparkDialog.getByRole('button', { name: 'Create Spark' }).count(), 1);
const addPeopleRow = addSparkDialog.locator('.person-spark-form .rhythm-editor__association-row');
await addPeopleRow.click();
const addPeoplePicker = page.getByRole('dialog', { name: 'Choose people' });
await addPeoplePicker.waitFor({ state: 'visible' });
assert.equal(
  await addPeoplePicker.locator('.rhythm-association-picker__options .rhythm-association-picker__option[disabled][data-selected="true"]').count(),
  1,
  'Add Spark should preselect its internally assigned owner in the shared People picker.'
);
await addPeoplePicker.getByRole('button', { name: 'Cancel' }).click();
await addSparkDialog.getByRole('button', { name: 'Cancel' }).click();
await sparkEdit.click();
const sparkDetails = page.getByRole('dialog', { name: 'Edit Spark' });
await sparkDetails.getByRole('textbox', { name: 'Title' }).waitFor();
assert.equal(await sparkDetails.getByRole('button', { name: /Notes/ }).count(), 0);
await sparkDetails.getByRole('button', { name: 'Cancel' }).click();
assert.equal(await sparkEdit.evaluate(element => document.activeElement === element),
  true, 'Closing Spark editing should return focus to its pencil control.');
await sparkEdit.focus();
await page.keyboard.press('Tab');
await page.keyboard.press('Shift+Tab');
const sparkEditFocus = await sparkEdit.evaluate(element => ({
  visible: element.matches(':focus-visible'),
  outlineStyle: getComputedStyle(element).outlineStyle,
  outlineWidth: getComputedStyle(element).outlineWidth,
  outlineColor: getComputedStyle(element).outlineColor
}));
assert.deepEqual(sparkEditFocus, {
  visible: true,
  outlineStyle: 'solid',
  outlineWidth: '2px',
  outlineColor: 'rgb(36, 107, 82)'
});
const doItButton = sparkCard.getByRole('button', { name: 'Do it' });
await doItButton.hover();
assert.equal(await doItButton.evaluate(button => getComputedStyle(button).backgroundColor), 'rgb(28, 88, 68)');
await doItButton.focus();
await page.keyboard.press('Tab');
await page.keyboard.press('Shift+Tab');
assert.deepEqual(await doItButton.evaluate(button => ({
  visible: button.matches(':focus-visible'),
  outlineColor: getComputedStyle(button).outlineColor
})), { visible: true, outlineColor: 'rgb(28, 88, 68)' });
const disabledDoItStyles = await doItButton.evaluate(button => {
  const control = button as HTMLButtonElement;
  control.disabled = true;
  const styles = { opacity: getComputedStyle(control).opacity, cursor: getComputedStyle(control).cursor };
  control.disabled = false;
  return styles;
});
assert.deepEqual(disabledDoItStyles, { opacity: '0.55', cursor: 'not-allowed' });

await page.getByRole('button', { name: 'Today', exact: true }).click();
const homeSparks = page.locator('.today-sparks-section');
await homeSparks.waitFor({ state: 'visible' });
assert.equal(await homeSparks.getByText('A few ideas for connecting.').count(), 0,
  'Home Sparks should not show the superseded subtitle.');
assert.equal(await homeSparks.locator('.person-spark-card').count(), 3,
  'Home must keep its three-Spark display limit.');
for (const textSize of ['small', 'medium', 'large'] as const) {
  await setPreviewTextSize(page, textSize);
  for (const viewportWidth of [375, 390, 430]) {
    await page.setViewportSize({ width: viewportWidth, height: 844 });
    const viewAll = homeSparks.getByRole('button', { name: 'View all' });
    await viewAll.evaluate(button => button.scrollIntoView({ block: 'center' }));
    const pageScrollBefore = await page.evaluate(() => document.scrollingElement?.scrollTop ?? 0);
    await viewAll.click();
    const library = page.getByRole('dialog', { name: 'Sparks' });
    const scrollRegion = library.locator('.money-goal-dialog__scroll-region');
    await scrollRegion.waitFor({ state: 'visible' });
    assert.equal(await library.getByRole('tab', { name: 'Active (13)' }).count(), 1);
    assert.equal(await library.getByRole('tab', { name: 'Completed (1)' }).count(), 1);
    assert.equal(await library.getByRole('tab', { name: 'Archived (0)' }).count(), 1);
    if (textSize === 'small' && viewportWidth === 375) {
      await library.getByRole('tab', { name: 'Completed (1)' }).click();
      const completedSparkCard = library.locator('.person-spark-card').filter({ hasText: 'Watch Backrooms' });
      assert.equal(await completedSparkCard.count(), 1,
        'Completed Sparks remain available in the Completed library tab.');
      await completedSparkCard.getByRole('button', { name: 'Expand Spark Watch Backrooms' }).click();
      assert.equal(
        await completedSparkCard.locator('.person-spark-card__description').textContent(),
        'A completed synthetic idea retained in the Completed library.'
      );
      assert.match(
        (await completedSparkCard.locator('.person-spark-card__due-date').innerText()).trim(),
        /^Due [A-Z][a-z]+ \d{1,2}, \d{4}$/
      );
      const completedLayout = await completedSparkCard.evaluate(card => ({
        cardWidth: card.clientWidth,
        cardScrollWidth: card.scrollWidth,
        hasDescription: card.querySelector('.person-spark-card__description') !== null,
        hasEdit: card.querySelector('.person-spark-card__edit') !== null,
        hasDoIt: card.querySelector('.person-spark-card__do-it') !== null
      }));
      assert.ok(completedLayout.cardScrollWidth <= completedLayout.cardWidth + 1,
        'Completed Spark details should fit within the shared library card.');
      assert.equal(completedLayout.hasDescription, true);
      assert.equal(completedLayout.hasEdit, true);
      assert.equal(completedLayout.hasDoIt, false);
      assert.equal(await completedSparkCard.getByRole('button', { name: /Notes/ }).count(), 0,
        'Completed Spark cards should preserve their existing supported actions.');
      await completedSparkCard.getByRole('button', { name: 'Edit Spark' }).click();
      const completedEditor = page.getByRole('dialog', { name: 'Edit Spark' });
      assert.equal(await completedEditor.getByRole('button', { name: 'Undo completion' }).count(), 1);
      await completedEditor.getByRole('button', { name: 'Cancel' }).click();
      await library.getByRole('tab', { name: 'Active (13)' }).click();
    }
    const firstSpark = library.locator('.person-spark-card').first();
    const firstDisclosure = firstSpark.locator('.person-spark-card__disclosure');
    assert.equal(await firstDisclosure.getAttribute('aria-expanded'), 'false',
      'Every Spark in the full list starts collapsed.');
    const initialLayout = await library.evaluate(dialog => {
      const region = dialog.querySelector<HTMLElement>('.money-goal-dialog__scroll-region');
      const header = dialog.querySelector<HTMLElement>('.money-goal-dialog__persistent-header');
      const close = dialog.querySelector<HTMLElement>('.money-goal-dialog__close');
      if (!region || !header || !close) throw new Error('Sparks library is missing its shared dialog shell.');
      const rect = (element: HTMLElement) => {
        const bounds = element.getBoundingClientRect();
        return { top: bounds.top, bottom: bounds.bottom, left: bounds.left, right: bounds.right };
      };
      return {
        viewportWidth: document.documentElement.clientWidth,
        documentWidth: document.documentElement.scrollWidth,
        region: rect(region),
        header: rect(header),
        close: rect(close),
        maxScroll: region.scrollHeight - region.clientHeight,
        headerBackground: getComputedStyle(header).backgroundColor
      };
    });
    assert.equal(initialLayout.viewportWidth, viewportWidth);
    assert.equal(initialLayout.documentWidth, viewportWidth,
      `The Sparks library must not overflow at ${viewportWidth}px / ${textSize}.`);
    assert.ok(initialLayout.maxScroll > 0,
      `The full Sparks list must have real internal scrolling at ${viewportWidth}px / ${textSize}.`);
    assert.ok(initialLayout.close.left >= 0 && initialLayout.close.right <= viewportWidth);
    assert.ok(initialLayout.region.bottom <= 844 && initialLayout.region.top >= initialLayout.header.bottom - 1);
    await scrollRegion.evaluate(element => { element.scrollTop = element.scrollHeight; });
    const scrolledLayout = await library.evaluate(dialog => {
      const region = dialog.querySelector<HTMLElement>('.money-goal-dialog__scroll-region')!;
      const header = dialog.querySelector<HTMLElement>('.money-goal-dialog__persistent-header')!;
      const close = dialog.querySelector<HTMLElement>('.money-goal-dialog__close')!;
      const rect = (element: HTMLElement) => {
        const bounds = element.getBoundingClientRect();
        return { top: bounds.top, bottom: bounds.bottom };
      };
      return {
        scrollTop: region.scrollTop,
        maximum: region.scrollHeight - region.clientHeight,
        header: rect(header),
        close: rect(close)
      };
    });
    assert.ok(scrolledLayout.scrollTop >= scrolledLayout.maximum - 1,
      `The full Sparks list must scroll to its end at ${viewportWidth}px / ${textSize}.`);
    assert.equal(scrolledLayout.header.top, initialLayout.header.top,
      'The dialog header must remain pinned while the Spark list scrolls.');
    assert.ok(scrolledLayout.close.top >= 0 && scrolledLayout.close.bottom <= 844);

    await scrollRegion.focus();
    const closeByEscape = textSize === 'small' && viewportWidth === 375;
    if (closeByEscape) {
      await page.keyboard.press('Escape');
    } else {
      await library.getByRole('button', { name: 'Close Sparks' }).click();
    }
    await library.waitFor({ state: 'hidden' });
    assert.equal(await viewAll.evaluate(button => document.activeElement === button), true,
      `Closing Sparks must restore focus at ${viewportWidth}px / ${textSize}.`);
    assert.equal(await page.evaluate(() => document.scrollingElement?.scrollTop ?? 0), pageScrollBefore,
      `Closing Sparks must restore page scroll at ${viewportWidth}px / ${textSize}.`);
  }
}
const sparkConnectionDialog = page.getByRole('dialog', { name: 'Log a connection for this Spark' });
await page.getByRole('button', { name: 'People', exact: true }).click();
await peopleCardButton.click();
await page.getByRole('tab', { name: 'Connections' }).click();
await page.locator('.person-spark-card').first().getByRole('button', {
  name: 'Expand Spark Plan a deliberately long one-off Spark title that wraps naturally at mobile sizes'
}).click();
const participantNames = [
 'Alexandria-Brooks-Williams-ExtremelyLong Synthetic Person',
 'Jordan-Example-With-A-Deliberately-Long-Synthetic-Name',
 'Lee',
 'Pat'
];
for (const textSize of ['small', 'medium', 'large'] as const) {
 await setPreviewTextSize(page, textSize);
 await doItButton.click();
 await sparkConnectionDialog.waitFor({ state: 'visible' });
 for (const viewportWidth of [375, 390, 430]) {
   await page.setViewportSize({ width: viewportWidth, height: 520 });
   const label = `Spark completion at ${viewportWidth}px / ${textSize} text`;
   await verifyCompletionTimePicker(sparkConnectionDialog, label);
   await verifyParticipantGrid(
     page,
     sparkConnectionDialog,
     participantNames,
     label,
     textSize === 'small' && viewportWidth === 375
   );
   const sparkScroll = await sparkConnectionDialog.evaluate(dialog => {
     const region = dialog.querySelector<HTMLElement>('.money-goal-dialog__scroll-region');
     const actions = dialog.querySelector<HTMLElement>('.friendships-connection-form .money-goal-dialog__actions');
     const close = dialog.querySelector<HTMLElement>('.money-goal-dialog__close');
     if (!region || !actions || !close) throw new Error('Spark completion is missing its shared scroll region.');
     region.scrollTop = region.scrollHeight;
     const regionBounds = region.getBoundingClientRect();
     const actionBounds = actions.getBoundingClientRect();
     return {
       scrollTop: region.scrollTop,
       maximum: region.scrollHeight - region.clientHeight,
       regionTop: regionBounds.top,
       regionBottom: regionBounds.bottom,
       actionTop: actionBounds.top,
       actionBottom: actionBounds.bottom,
       closeTop: close.getBoundingClientRect().top
     };
   });
   assert.ok(sparkScroll.scrollTop >= sparkScroll.maximum - 1,
     `Spark completion must scroll to the save action at ${viewportWidth}px / ${textSize}.`);
   assert.ok(sparkScroll.actionTop >= sparkScroll.regionTop);
   assert.ok(sparkScroll.actionBottom <= sparkScroll.regionBottom + 1);
   assert.ok(sparkScroll.closeTop >= 0);
 }
 if (textSize === 'large') {
   await page.setViewportSize({ width: 320, height: 520 });
   await verifyParticipantGrid(
     page,
     sparkConnectionDialog,
     participantNames,
     'Spark completion at 320px / large text',
     false,
     1
   );
 }
 await sparkConnectionDialog.getByRole('button', { name: 'Cancel' }).click();
 await sparkConnectionDialog.waitFor({ state: 'detached' });
 assert.equal(await doItButton.evaluate(element => document.activeElement === element),
   true, `Cancelling Do it should return focus at ${textSize} text size.`);
}

await page.getByRole('tab', { name: 'Rhythms' }).click();
const tendButton = page.getByRole('button', { name: /^Tend / }).first();
const rhythmCompletionDialog = page.getByRole('dialog', { name: 'When did you tend it?' });
for (const textSize of ['small', 'medium', 'large'] as const) {
 await setPreviewTextSize(page, textSize);
 await tendButton.click();
 await rhythmCompletionDialog.waitFor({ state: 'visible' });
 for (const viewportWidth of [375, 390, 430]) {
   await page.setViewportSize({ width: viewportWidth, height: 520 });
   const label = `Rhythm completion at ${viewportWidth}px / ${textSize} text`;
   await verifyCompletionTimePicker(rhythmCompletionDialog, label);
   const rhythmScroll = await rhythmCompletionDialog.evaluate(dialog => {
     const region = dialog.querySelector<HTMLElement>('.money-goal-dialog__scroll-region');
     const actions = dialog.querySelector<HTMLElement>('.rhythm-completion-form__actions');
     const close = dialog.querySelector<HTMLElement>('.money-goal-dialog__close');
     if (!region || !actions || !close) throw new Error('Rhythm completion is missing its shared scroll region.');
     region.scrollTop = region.scrollHeight;
     const regionBounds = region.getBoundingClientRect();
     const actionBounds = actions.getBoundingClientRect();
     return {
       scrollTop: region.scrollTop,
       maximum: region.scrollHeight - region.clientHeight,
       regionTop: regionBounds.top,
       regionBottom: regionBounds.bottom,
       actionTop: actionBounds.top,
       actionBottom: actionBounds.bottom,
       closeTop: close.getBoundingClientRect().top
     };
   });
   assert.ok(rhythmScroll.scrollTop >= rhythmScroll.maximum - 1,
     `Rhythm completion must scroll to the save action at ${viewportWidth}px / ${textSize}.`);
   assert.ok(rhythmScroll.actionTop >= rhythmScroll.regionTop);
   assert.ok(rhythmScroll.actionBottom <= rhythmScroll.regionBottom + 1);
   assert.ok(rhythmScroll.closeTop >= 0);
 }
 await rhythmCompletionDialog.getByRole('button', { name: 'Close completion' }).click();
 await rhythmCompletionDialog.waitFor({ state: 'detached' });
}

await page.getByRole('tab', { name: 'Connections' }).click();
const personSparkPanel = page.locator('.person-spark-panel');
await personSparkPanel.waitFor({ state: 'visible' });
const completionSpark = personSparkPanel.locator('.person-spark-card').filter({
 hasText: 'Plan a deliberately long one-off Spark title that wraps naturally at mobile sizes'
});
assert.equal(await completionSpark.count(), 1,
 `The open Spark should still be in the Person panel: ${await personSparkPanel.innerText()}`);
const completionExpand = completionSpark.getByRole('button', {
 name: 'Expand Spark Plan a deliberately long one-off Spark title that wraps naturally at mobile sizes'
});
if (await completionExpand.count() > 0) {
 await completionExpand.click();
}
await completionSpark.getByRole('button', { name: 'Do it' }).click();
await sparkConnectionDialog.waitFor({ state: 'visible' });
await page.setViewportSize({ width: 375, height: 520 });
await sparkConnectionDialog.getByLabel('Date').fill(today);
await sparkConnectionDialog.getByLabel('Notes (optional)').fill('Synthetic browser retry note.');
await sparkConnectionDialog.getByRole('button', { name: /^Choose people,/ }).click();
const retryPeoplePicker = page.getByRole('dialog', { name: 'Choose people' });
await retryPeoplePicker.waitFor({ state: 'visible' });
await retryPeoplePicker.getByRole('button', { name: 'Lee', exact: true }).click();
await retryPeoplePicker.getByRole('button', { name: 'Done' }).click();
const minuteShortcut = sparkConnectionDialog.getByRole('button', { name: 'Set minutes to 45' });
await minuteShortcut.click();
const periodToggle = sparkConnectionDialog.getByRole('group', { name: 'AM / PM' });
if (await periodToggle.count() > 0) {
 const selectedPeriod = periodToggle.locator('.time-dial__period-option[aria-pressed="true"]');
 const currentPeriod = (await selectedPeriod.textContent())?.trim();
 assert.ok(currentPeriod === 'AM' || currentPeriod === 'PM');
 await periodToggle.getByRole('button', {
   name: currentPeriod === 'AM' ? 'PM' : 'AM',
   exact: true
 }).click();
} else {
 const periodDial = sparkConnectionDialog.locator('.time-dial--period');
 const currentPeriod = await periodDial.locator('.time-dial__viewport').getAttribute('aria-valuetext');
 assert.ok(currentPeriod === 'AM' || currentPeriod === 'PM');
 await scrollTimeDialTo(periodDial, currentPeriod === 'AM' ? 'PM' : 'AM', 'Spark save AM/PM');
}
const readSparkCompletionValues = () => sparkConnectionDialog.evaluate(dialog => {
 const date = dialog.querySelector<HTMLInputElement>('input[type="date"]');
 const notes = dialog.querySelector<HTMLTextAreaElement>('textarea');
 if (!date || !notes) throw new Error('Spark completion is missing its date or notes field.');
 return {
   date: date.value,
   notes: notes.value,
   participants: dialog.querySelector('.rhythm-editor__association-row-selection')?.textContent?.trim() ?? '',
   hour: dialog.querySelector('.time-dial--hour .time-dial__viewport')?.getAttribute('aria-valuetext') ?? null,
   minute: dialog.querySelector('.time-dial--minute .time-dial__viewport')?.getAttribute('aria-valuetext') ?? null,
   period: dialog.querySelector('.time-dial--period .time-dial__viewport')?.getAttribute('aria-valuetext')
     ?? dialog.querySelector('.time-dial__period-option[aria-pressed="true"]')?.textContent?.trim()
     ?? null
 };
});
const submittedValues = await readSparkCompletionValues();
await page.evaluate(key => {
 const storage = window.localStorage;
 const originalSetItem = storage.setItem.bind(storage);
 let shouldFail = true;
 Object.defineProperty(storage, 'setItem', {
   configurable: true,
   value: (candidateKey: string, value: string) => {
     if (shouldFail && candidateKey === key) {
       shouldFail = false;
       throw new DOMException('Synthetic browser storage failure', 'QuotaExceededError');
     }
     originalSetItem(candidateKey, value);
   }
 });
}, storageKey);
await sparkConnectionDialog.getByRole('button', { name: 'Save connection' }).click();
assert.match(await sparkConnectionDialog.locator('[role="alert"]').innerText(), /Preview could not save/i,
 'A failed browser save should report its error without closing the form.');
assert.deepEqual(await readSparkCompletionValues(), submittedValues,
 'A failed browser save should retain date, time, notes, and participant selections.');
assert.equal(await completionSpark.count(), 1, 'A failed save should leave the Spark open.');
assert.equal(await page.getByRole('button', { name: /Plan a deliberately long one-off Spark title.*Spark connection/ }).count(), 0,
 'A failed save must not create a Connection-history row.');
await sparkConnectionDialog.getByRole('button', { name: 'Save connection' }).click();
await sparkConnectionDialog.waitFor({ state: 'detached' });
assert.equal(await completionSpark.count(), 0,
 'Successful completion should immediately remove the Spark from the Person open list.');
assert.equal(await page.getByRole('button', { name: /Plan a deliberately long one-off Spark title.*Spark connection/ }).count(), 1,
 'Successful completion should preserve its Connection-history entry.');
const savedRaw = await page.evaluate(key => window.localStorage.getItem(key), storageKey);
assert.ok(savedRaw);
const savedPreview = parsePreviewBackup(savedRaw, today);
if (!savedPreview.valid) throw new Error(`Synthetic completed Spark is invalid: ${savedPreview.message}`);
const savedSpark = savedPreview.envelope.data.personSparks.find(item => item.id === 'layout-long-spark');
assert.equal(savedSpark?.completed, true);
const savedSparkConnection = savedPreview.envelope.data.friendships.connections.find(
 item => item.sparkId === 'layout-long-spark'
);
assert.ok(savedSparkConnection);
assert.deepEqual(savedSparkConnection.participantIds, [
 personId,
 sparkPersonId,
 shortPersonId
]);
assert.equal(savedSparkConnection.notes, 'Synthetic browser retry note.');
assert.equal(savedSparkConnection.date, today);
assert.ok(submittedValues.hour && submittedValues.minute && submittedValues.period);
const hour12 = Number(submittedValues.hour);
const hour24 = (hour12 % 12) + (submittedValues.period === 'PM' ? 12 : 0);
assert.equal(savedSparkConnection.time,
 `${String(hour24).padStart(2, '0')}:${String(Number(submittedValues.minute)).padStart(2, '0')}`,
 'Successful save should persist the selected time unchanged.');

await page.reload();
await page.locator('.home-dashboard').waitFor();
const reloadedHomeSparks = page.locator('.today-sparks-section');
assert.equal(await reloadedHomeSparks.locator('.person-spark-card').filter({
 hasText: 'Plan a deliberately long one-off Spark title that wraps naturally at mobile sizes'
}).count(), 0, 'Reload should retain the completed Spark state on Home.');
await reloadedHomeSparks.getByRole('button', { name: 'View all' }).click();
const persistedLibrary = page.getByRole('dialog', { name: 'Sparks' });
assert.equal(await persistedLibrary.getByRole('tab', { name: 'Active (12)' }).count(), 1);
assert.equal(await persistedLibrary.getByRole('tab', { name: 'Completed (2)' }).count(), 1);
await persistedLibrary.getByRole('tab', { name: 'Completed (2)' }).click();
const persistedSparkCard = persistedLibrary.locator('.person-spark-card').filter({
 hasText: 'Plan a deliberately long one-off Spark title that wraps naturally at mobile sizes'
});
assert.equal(await persistedSparkCard.count(), 1,
 'Reload should retain the completed Spark in the Completed library tab.');
await persistedSparkCard.getByRole('button', {
 name: 'Expand Spark Plan a deliberately long one-off Spark title that wraps naturally at mobile sizes'
}).click();
assert.equal(await persistedSparkCard.locator('.person-spark-card__description').textContent(),
 'A long but optional description that should wrap inside the white card without pushing its controls beyond the card or viewport.');
await persistedSparkCard.getByRole('button', { name: 'Edit Spark' }).click();
const completedSparkEditor = page.getByRole('dialog', { name: 'Edit Spark' });
await completedSparkEditor.getByRole('button', { name: 'Undo completion' }).click();
const undoConfirmation = page.getByRole('dialog', { name: 'Undo this Spark completion?' });
await undoConfirmation.getByRole('button', { name: 'Undo completion' }).click();
assert.equal(await persistedLibrary.getByRole('tab', { name: 'Active (13)' }).count(), 1);
assert.equal(await persistedLibrary.getByRole('tab', { name: 'Completed (1)' }).count(), 1);
assert.equal(await persistedLibrary.locator('.person-spark-card').filter({
 hasText: 'Plan a deliberately long one-off Spark title that wraps naturally at mobile sizes'
}).count(), 1, 'Undo should restore the Spark to the Active library tab.');
const undoneRaw = await page.evaluate(key => window.localStorage.getItem(key), storageKey);
assert.ok(undoneRaw);
const undonePreview = parsePreviewBackup(undoneRaw, today);
if (!undonePreview.valid) throw new Error(`Synthetic undone Spark is invalid: ${undonePreview.message}`);
assert.equal(undonePreview.envelope.data.personSparks.find(item => item.id === 'layout-long-spark')?.completed, false);
assert.equal(undonePreview.envelope.data.friendships.connections.some(
 item => item.sparkId === 'layout-long-spark'
), false, 'Undo should remove its unchanged completion-owned Connection.');
await persistedLibrary.getByRole('button', { name: 'Close Sparks' }).click();
assert.equal(await page.locator('.today-sparks-section .person-spark-card').filter({
 hasText: 'Plan a deliberately long one-off Spark title that wraps naturally at mobile sizes'
}).count(), 1, 'Undo should restore the Spark to Home open lists.');
await context.close();
}

async function verifyDatingSuggestionPickerResponsiveLayout(browser: Browser) {
const previewData = createSamplePreviewData();
previewData.categoryPreferences = {
  ...previewData.categoryPreferences,
  marriage: false,
  dating: true
};
const envelope = createPreviewEnvelope(previewData);
const validation = parsePreviewBackup(JSON.stringify(envelope), localDateString(new Date()));
if (!validation.valid) throw new Error(`Synthetic Dating browser fixture is invalid: ${validation.message}`);

const devPort = await availablePort();
const devUrl = `http://127.0.0.1:${devPort}`;
let devServer: ReturnType<typeof spawn> | undefined;
try {
  devServer = spawn(process.execPath, [
    viteCli,
    '--host',
    '127.0.0.1',
    '--port',
    String(devPort),
    '--strictPort'
  ], { cwd: previewDirectory, stdio: 'ignore' });
  await waitForPreview(`${devUrl}/app-preview.html`, devServer);

  const context = await browser.newContext({
    viewport: { width: 1280, height: 900 },
    hasTouch: true
  });
  try {
    await context.addInitScript(({ key, value }) => {
      window.localStorage.setItem(key, value);
    }, {
      key: PREVIEW_STORAGE_KEY,
      value: JSON.stringify(envelope)
    });

    const page = await context.newPage();
    page.setDefaultTimeout(5_000);
    await page.route('**/*', route => {
      if (new URL(route.request().url()).origin === devUrl) return route.continue();
      return route.abort();
    });
    await page.goto(`${devUrl}/app-preview.html`);
    await page.locator('.home-dashboard').waitFor();
    const areaButtonNames = await page.locator('.areanav button').allTextContents();
    const persistedDatingPreference = await page.evaluate(key => {
      const raw = window.localStorage.getItem(key);
      return raw ? JSON.parse(raw).data?.categoryPreferences?.dating : null;
    }, PREVIEW_STORAGE_KEY);
    assert.ok(areaButtonNames.some(name => name.trim() === 'Dating'),
      `Dating should be visible in the synthetic preview; saved preference: ${String(persistedDatingPreference)}; buttons: ${JSON.stringify(areaButtonNames)}.`);
    await page.locator('.areanav button').filter({ hasText: 'Dating' }).click();
    await setPreviewTextSize(page, 'medium');
    await page.setViewportSize({ width: 320, height: 844 });
    const datingHeader = page.locator('.category-header--hero:visible');
    await datingHeader.waitFor({ state: 'visible' });
    const datingTagline = datingHeader.locator('.category-header__copy p');
    assert.equal(await datingTagline.textContent(), 'Structure beats good intentions.');
    const datingTaglineHeight = await datingTagline.evaluate(element => ({
      height: element.getBoundingClientRect().height,
      lineHeight: Number.parseFloat(getComputedStyle(element).lineHeight)
    }));
    assert.ok(datingTaglineHeight.height > datingTaglineHeight.lineHeight,
      'Dating tagline should wrap at 320px.');
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 320);
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.getByRole('tab', { name: 'Rhythms', exact: true }).click();

    for (const textSize of ['small', 'medium', 'large'] as const) {
      await setPreviewTextSize(page, textSize);
      for (const viewportWidth of [375, 390, 430]) {
        await page.setViewportSize({ width: viewportWidth, height: 844 });
        await page.getByRole('button', { name: 'Suggestions', exact: true }).click();
        const picker = page.getByRole('dialog', { name: 'Dating Rhythm suggestions' });
        await picker.waitFor();
        const pickerLayout = await picker.evaluate(dialog => {
          const scroll = dialog.querySelector<HTMLElement>('.rhythm-suggestion-picker__scroll');
          if (!scroll) throw new Error('Dating suggestions need the shared picker scroll region.');
          const bounds = (element: Element) => {
            const rect = element.getBoundingClientRect();
            return { left: rect.left, right: rect.right, width: rect.width };
          };
          const rows = [...dialog.querySelectorAll<HTMLElement>('.rhythm-suggestion-picker__row')];
          return {
            viewportWidth: document.documentElement.clientWidth,
            documentWidth: document.documentElement.scrollWidth,
            dialog: bounds(dialog),
            scrollClientWidth: scroll.clientWidth,
            scrollWidth: scroll.scrollWidth,
            rows: rows.map(row => {
              const details = row.querySelector<HTMLElement>('.rhythm-suggestion-picker__details');
              const action = row.querySelector<HTMLElement>('.rhythm-suggestion-picker__action');
              if (!details || !action) throw new Error('A Dating suggestion row is missing its shared copy or action.');
              const detailsRect = details.getBoundingClientRect();
              const actionRect = action.getBoundingClientRect();
              return {
                ...bounds(row),
                textFits: [...row.querySelectorAll<HTMLElement>('h4, p')]
                  .every(text => text.scrollWidth <= text.clientWidth + 1),
                actionOverlapsCopy: detailsRect.left < actionRect.right
                  && detailsRect.right > actionRect.left
                  && detailsRect.top < actionRect.bottom
                  && detailsRect.bottom > actionRect.top
              };
            })
          };
        });
        const pickerLabel = `Dating suggestion picker at ${viewportWidth}px / ${textSize} text`;
        assert.equal(pickerLayout.viewportWidth, viewportWidth, `${pickerLabel} viewport`);
        assert.equal(pickerLayout.documentWidth, viewportWidth, `${pickerLabel} must not overflow horizontally`);
        assert.ok(pickerLayout.dialog.left >= -1 && pickerLayout.dialog.right <= viewportWidth + 1,
          `${pickerLabel} dialog must stay inside the viewport.`);
        assert.ok(pickerLayout.scrollWidth <= pickerLayout.scrollClientWidth + 1,
          `${pickerLabel} scroll content must not overflow horizontally.`);
        assert.equal(pickerLayout.rows.length, 18, `${pickerLabel} must show all 18 suggestions.`);
        assert.ok(pickerLayout.rows.every(row =>
          row.left >= pickerLayout.dialog.left - 1
          && row.right <= pickerLayout.dialog.right + 1
          && row.textFits
          && !row.actionOverlapsCopy
        ), `${pickerLabel} rows, descriptions, and actions must fit without overlap.`);

        const customSuggestion = picker.locator('.rhythm-suggestion-picker__row')
          .filter({ hasText: 'Check whether expectations still align' });
        await customSuggestion.getByRole('button', { name: 'Add', exact: true }).click();
        const editor = page.getByRole('dialog', { name: 'Add Rhythm' });
        await editor.waitFor();
        assert.equal(
          await editor.getByRole('spinbutton', { name: /Repeat every/i }).inputValue(),
          '3'
        );
        await editor.getByRole('combobox', { name: 'Repeat interval unit: months' }).waitFor();
        const editorLayout = await editor.evaluate(dialog => {
          const surface = dialog.querySelector<HTMLElement>('.money-goal-dialog__surface');
          const form = dialog.querySelector<HTMLFormElement>('form.rhythm-editor');
          const scroll = form?.querySelector<HTMLElement>('.rhythm-editor__scroll');
          if (!surface || !form || !scroll) {
            throw new Error('The shared Rhythm editor needs its surface, form, and scroll region.');
          }
          const bounds = (element: Element) => {
            const rect = element.getBoundingClientRect();
            return { left: rect.left, right: rect.right, width: rect.width };
          };
          const surfaceBounds = bounds(surface);
          const controls = [...form.querySelectorAll<HTMLElement>('input, textarea, button, [role="combobox"]')]
            .filter(control => control.getClientRects().length > 0)
            .map(control => bounds(control));
          return {
            viewportWidth: document.documentElement.clientWidth,
            documentWidth: document.documentElement.scrollWidth,
            dialog: bounds(dialog),
            surface: surfaceBounds,
            formClientWidth: form.clientWidth,
            formScrollWidth: form.scrollWidth,
            editorClientWidth: scroll.clientWidth,
            editorScrollWidth: scroll.scrollWidth,
            controls
          };
        });
        const editorLabel = `Dating Rhythm editor at ${viewportWidth}px / ${textSize} text`;
        assert.equal(editorLayout.viewportWidth, viewportWidth, `${editorLabel} viewport`);
        assert.equal(editorLayout.documentWidth, viewportWidth, `${editorLabel} must not overflow horizontally`);
        assert.ok(editorLayout.dialog.left >= -1 && editorLayout.dialog.right <= viewportWidth + 1,
          `${editorLabel} dialog must stay inside the viewport.`);
        assert.ok(editorLayout.formScrollWidth <= editorLayout.formClientWidth + 1,
          `${editorLabel} form must not overflow horizontally.`);
        assert.ok(editorLayout.editorScrollWidth <= editorLayout.editorClientWidth + 1,
          `${editorLabel} scroll content must not overflow horizontally.`);
        assert.ok(editorLayout.controls.every(control =>
          control.left >= editorLayout.surface.left - 1
          && control.right <= editorLayout.surface.right + 1
        ), `${editorLabel} controls must remain within the shared editor surface.`);

        await editor.getByRole('button', { name: 'Cancel', exact: true }).click();
        await picker.waitFor();
        await picker.getByRole('button', { name: 'Close Dating Rhythm suggestions' }).click();
        await picker.waitFor({ state: 'detached' });
      }
    }
    const storedKeys = await page.evaluate(() => Object.keys(window.localStorage).sort());
    assert.deepEqual(storedKeys, [PREVIEW_STORAGE_KEY],
      'The synthetic browser fixture may persist only under the versioned preview key.');
  } finally {
    await context.close();
  }
} finally {
  if (devServer?.pid && devServer.exitCode === null && devServer.signalCode === null) {
    devServer.kill('SIGKILL');
  }
}
}

async function verifyTodayNowEmptyStateResponsiveLayout(browser: Browser): Promise<void> {
const page = await browser.newPage({ viewport: { width: 375, height: 844 } });
try {
  const [tokens, styles] = await Promise.all([
    readFile(path.resolve(previewDirectory, '..', 'brand/tend-tokens.css'), 'utf8'),
    readFile(path.resolve(previewDirectory, 'src/styles.css'), 'utf8')
  ]);
  await page.setContent(`<!doctype html>
    <html lang="en">
      <head><meta name="viewport" content="width=device-width, initial-scale=1"></head>
      <body>
        <div class="wrap tend-app-preview" data-text-size="small">
          <section class="today-plan-section" aria-label="Today empty-state fixture">
            <section class="today-plan__agenda-group today-plan__agenda-group--expanded">
              <h4 class="today-timeframe-header today-timeframe-header--expanded">
                <span class="today-timeframe-header__content">
                  <span class="today-timeframe-header__title-row">
                    <span class="today-plan__view-heading">A deliberately long custom time-block name for responsive layout verification</span>
                    <span class="today-timeframe-header__meta">
                      <span class="today-timeframe-header__progress">0 of 0</span>
                    </span>
                  </span>
                  <span class="today-timeframe-header__range">11:30pm–1:30am · Tomorrow</span>
                </span>
              </h4>
              <div class="today-plan__empty-rhythms today-plan__empty-rhythms--now" role="status">
                <p>No active Rhythms right now.</p>
                <button class="today-plan__empty-action" type="button">View all today</button>
              </div>
            </section>
            <div class="today-plan__empty-rhythms" data-empty-view="flexible">
              <p>No flexible Rhythms due today.</p>
            </div>
            <div class="today-plan__empty-rhythms" data-empty-view="all-today">
              <p>No Rhythms due today.</p>
            </div>
          </section>
        </div>
      </body>
    </html>`);
  await page.addStyleTag({ content: tokens });
  await page.addStyleTag({ content: styles });

  for (const viewportWidth of [375, 390, 430] as const) {
    await page.setViewportSize({ width: viewportWidth, height: 844 });
    for (const textSize of ['small', 'medium', 'large'] as const) {
      await page.evaluate(size => {
        const mobileSize = size === 'small'
          ? 'normal'
          : size === 'medium' ? 'large' : 'larger';
        document.documentElement.dataset.mobileTextSize = mobileSize;
        document.documentElement.dataset.mobileTextSizeLevel = size;
        const app = document.querySelector<HTMLElement>('.tend-app-preview');
        if (!app) throw new Error('The empty-state responsive fixture is missing its app wrapper.');
        app.dataset.textSize = size;
      }, textSize);

      const layout = await page.evaluate(() => {
        const fixture = document.querySelector<HTMLElement>('.today-plan-section');
        const header = fixture?.querySelector<HTMLElement>('.today-timeframe-header');
        const title = header?.querySelector<HTMLElement>('.today-plan__view-heading');
        const card = fixture?.querySelector<HTMLElement>('.today-plan__empty-rhythms--now');
        const message = card?.querySelector<HTMLElement>('p');
        const action = card?.querySelector<HTMLElement>('.today-plan__empty-action');
        if (!fixture || !header || !title || !card || !message || !action) {
          throw new Error('The Now empty-state browser fixture is incomplete.');
        }
        const bounds = (element: HTMLElement) => {
          const rect = element.getBoundingClientRect();
          return { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom };
        };
        const headerBounds = bounds(header);
        const titleBounds = bounds(title);
        const cardBounds = bounds(card);
        const messageBounds = bounds(message);
        const actionBounds = bounds(action);
        const emptyViews = [...fixture.querySelectorAll<HTMLElement>('[data-empty-view]')];
        return {
          viewportWidth: document.documentElement.clientWidth,
          documentWidth: document.documentElement.scrollWidth,
          headerBounds,
          titleBounds,
          cardBounds,
          messageBounds,
          actionBounds,
          cardPadding: getComputedStyle(card).padding,
          messageFontSize: Number.parseFloat(getComputedStyle(message).fontSize),
          messageLineHeight: Number.parseFloat(getComputedStyle(message).lineHeight),
          actionWhiteSpace: getComputedStyle(action).whiteSpace,
          actionHeight: action.getBoundingClientRect().height,
          emptyViews: emptyViews.map(empty => {
            const emptyMessage = empty.querySelector<HTMLElement>('p');
            if (!emptyMessage) throw new Error('An equivalent empty-state message is missing.');
            return {
              padding: getComputedStyle(empty).padding,
              fontSize: Number.parseFloat(getComputedStyle(emptyMessage).fontSize),
              lineHeight: Number.parseFloat(getComputedStyle(emptyMessage).lineHeight)
            };
          })
        };
      });

      assert.equal(layout.viewportWidth, viewportWidth);
      assert.equal(layout.documentWidth, viewportWidth,
        `Today empty states must not overflow at ${viewportWidth}px / ${textSize}.`);
      assert.ok(Math.abs(layout.cardBounds.top - layout.headerBounds.bottom - 12) < 1,
        `Now empty card must have a 12px gap after its time-block header at ${viewportWidth}px / ${textSize}.`);
      assert.ok(Math.abs(layout.cardBounds.left - layout.headerBounds.left) < 1);
      assert.ok(Math.abs(layout.cardBounds.right - layout.headerBounds.right) < 1);
      assert.ok(Math.abs(layout.messageFontSize - 16 * (textSize === 'small' ? 1 : textSize === 'medium' ? 1.125 : 1.25)) < 0.1);
      assert.ok(layout.messageLineHeight >= layout.messageFontSize * 1.45);
      assert.equal(layout.cardPadding, '16px');
      assert.equal(layout.actionWhiteSpace, 'nowrap');
      assert.ok(layout.actionHeight >= 44);
      assert.ok(layout.titleBounds.left >= layout.headerBounds.left - 1);
      assert.ok(layout.titleBounds.right <= layout.headerBounds.right + 1);
      for (const emptyView of layout.emptyViews) {
        assert.equal(emptyView.padding, '16px');
        assert.ok(Math.abs(emptyView.fontSize - layout.messageFontSize) < 0.1);
        assert.ok(Math.abs(emptyView.lineHeight - layout.messageLineHeight) < 0.1);
      }

      const shouldStack = viewportWidth <= 400 || textSize !== 'small';
      if (shouldStack) {
        assert.ok(layout.actionBounds.top >= layout.messageBounds.bottom - 1,
          `View all today must sit below the message at ${viewportWidth}px / ${textSize}.`);
        assert.ok(Math.abs((layout.actionBounds.left + layout.actionBounds.right) / 2
          - (layout.cardBounds.left + layout.cardBounds.right) / 2) < 1);
      } else {
        assert.ok(Math.abs(layout.actionBounds.top + layout.actionBounds.bottom
          - layout.messageBounds.top - layout.messageBounds.bottom) < 2,
        `View all today should share the message row at ${viewportWidth}px / ${textSize}.`);
        assert.ok(layout.actionBounds.left >= layout.messageBounds.right + 8);
      }
    }
  }
} finally {
  await page.close();
}
}

async function verifyRhythmActivityMetadataResponsiveLayout(browser: Browser): Promise<void> {
  const page = await browser.newPage({ viewport: { width: 375, height: 844 } });
  try {
    const [tokens, styles] = await Promise.all([
      readFile(path.resolve(previewDirectory, '..', 'brand/tend-tokens.css'), 'utf8'),
      readFile(path.resolve(previewDirectory, 'src/styles.css'), 'utf8')
    ]);
    await page.setContent(`<!doctype html>
      <html lang="en">
        <head><meta name="viewport" content="width=device-width, initial-scale=1"></head>
        <body style="margin:0">
          <div class="wrap tend-app-preview" data-text-size="large">
            <article class="today-rhythm-details-dialog today-rhythm-details-dialog--inline"
              style="width:100%;max-width:430px">
              <div class="today-rhythm-details__surface">
                <div class="today-rhythm-details__body">
                  <div class="today-rhythm-details__content today-rhythm-details__content--inline">
                    <div class="today-rhythm-details__workout-plan" role="group" aria-label="Workout plan">
                      <span class="rhythm-card__details-summary-badge">Recommended</span>
                      <span>Full body strength and mobility for a longer recovery day</span>
                      <span class="rhythm-card__details-summary-badge">47 min</span>
                    </div>
                    <div class="today-rhythm-details__workout-plan" role="group" aria-label="Activity plan">
                      <span class="rhythm-card__details-summary-badge">Run</span>
                      <span>Target · 6.2 mi</span>
                    </div>
                  </div>
                </div>
              </div>
            </article>
          </div>
        </body>
      </html>`);
    await page.addStyleTag({ content: tokens });
    await page.addStyleTag({ content: styles });

    for (const viewportWidth of [320, 375, 390, 430] as const) {
      await page.setViewportSize({ width: viewportWidth, height: 844 });
      const layout = await page.evaluate(() => {
        document.documentElement.style.setProperty('--app-text-scale', '1.5');
        const content = document.querySelector<HTMLElement>('.today-rhythm-details__content');
        const rows = [...document.querySelectorAll<HTMLElement>('.today-rhythm-details__workout-plan')];
        if (!content || rows.length !== 2) throw new Error('Rhythm activity metadata fixture is incomplete.');
        return {
          viewportWidth: document.documentElement.clientWidth,
          documentWidth: document.documentElement.scrollWidth,
          contentWidth: content.clientWidth,
          contentScrollWidth: content.scrollWidth,
          rows: rows.map(row => {
            const rowBounds = row.getBoundingClientRect();
            const children = [...row.children].map(child => {
              const bounds = child.getBoundingClientRect();
              return {
                left: bounds.left,
                right: bounds.right,
                top: bounds.top,
                bottom: bounds.bottom,
                scrollWidth: (child as HTMLElement).scrollWidth,
                clientWidth: (child as HTMLElement).clientWidth
              };
            });
            return {
              left: rowBounds.left,
              right: rowBounds.right,
              width: row.clientWidth,
              scrollWidth: row.scrollWidth,
              children
            };
          })
        };
      });
      assert.equal(layout.viewportWidth, viewportWidth);
      assert.equal(layout.documentWidth, viewportWidth,
        `Rhythm activity metadata must not overflow at ${viewportWidth}px / largest text.`);
      assert.ok(layout.contentScrollWidth <= layout.contentWidth + 1,
        `Rhythm card content must not overflow at ${viewportWidth}px / largest text.`);
      for (const row of layout.rows) {
        assert.ok(row.scrollWidth <= row.width + 1,
          `Metadata row must wrap within its card at ${viewportWidth}px / largest text.`);
        for (const child of row.children) {
          assert.ok(child.left >= row.left - 1 && child.right <= row.right + 1,
            `Badge and metadata text stay in bounds at ${viewportWidth}px / largest text.`);
          assert.ok(child.scrollWidth <= child.clientWidth + 1,
            `Metadata text remains reachable and wraps at ${viewportWidth}px / largest text.`);
        }
        for (let index = 0; index < row.children.length; index += 1) {
          for (let nextIndex = index + 1; nextIndex < row.children.length; nextIndex += 1) {
            const first = row.children[index]!;
            const second = row.children[nextIndex]!;
            const shareRow = first.top < second.bottom && second.top < first.bottom;
            if (shareRow) {
              assert.ok(first.right <= second.left + 1 || second.right <= first.left + 1,
                `Metadata items do not overlap at ${viewportWidth}px / largest text.`);
            }
          }
        }
      }
    }
  } finally {
    await page.close();
  }
}

async function verifyRhythmConnectionIndicatorLayout(browser: Browser): Promise<void> {
  const page = await browser.newPage({ viewport: { width: 375, height: 844 } });
  try {
    const [tokens, styles, sharedConnectionSvg] = await Promise.all([
      readFile(path.resolve(previewDirectory, '..', 'brand/tend-tokens.css'), 'utf8'),
      readFile(path.resolve(previewDirectory, 'src/styles.css'), 'utf8'),
      readFile(path.resolve(previewDirectory, 'src/assets/tend-approved-icons/foundations/connection.svg'), 'utf8')
    ]);
    const svgStart = sharedConnectionSvg.indexOf('>');
    const svgEnd = sharedConnectionSvg.lastIndexOf('</svg>');
    if (svgStart < 0 || svgEnd <= svgStart) throw new Error('Approved Connection icon SVG is malformed.');
    const connectionIcon = `<svg class="person-link-icon" viewBox="0 0 64 64" fill="none"
      stroke="currentColor" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"
      aria-hidden="true" focusable="false">${sharedConnectionSvg.slice(svgStart + 1, svgEnd)}</svg>`;
    const people = Array.from({ length: 5 }, (_, index) => `
      <button type="button" class="rhythm-person-badge">
        <span class="person-badge-visual">
          <span class="person-badge-avatar">P${index + 1}</span>
          <span class="person-badge-name">PersonWithLongName${index + 1}</span>
        </span>
      </button>
    `).join('');
    await page.setContent(`<!doctype html>
      <html lang="en">
        <head><meta name="viewport" content="width=device-width, initial-scale=1"><style>body{margin:0;padding:16px}</style></head>
        <body class="tend-app-preview">
          <div class="today-rhythm-details__association-row">
            <div class="today-rhythm-details__association-metadata-row">
              <div class="today-rhythm-details__association-people" role="group" aria-label="People associated with a Rhythm">
                ${people}
                <span class="rhythm-connection-indicator" role="img" aria-label="Also logs a connection."
                  title="Also logs a connection." data-tooltip="Also logs a connection." tabindex="0">
                  ${connectionIcon}
                </span>
              </div>
            </div>
          </div>
          <section class="rhythm-editor__section">
            <h3 class="rhythm-editor__section-heading">
              <span class="rhythm-editor__section-icon" aria-hidden="true">${connectionIcon}</span>
              <span class="rhythm-editor__section-title">Connections</span>
              <span class="rhythm-editor__section-divider" aria-hidden="true"></span>
            </h3>
          </section>
        </body>
      </html>`);
    await page.addStyleTag({ content: tokens });
    await page.addStyleTag({ content: styles });

    for (const textScale of [1, 1.125, 1.25, 1.5]) {
      for (const viewportWidth of [375, 390, 430]) {
        await page.setViewportSize({ width: viewportWidth, height: 844 });
        const layout = await page.evaluate(scale => {
          document.documentElement.style.setProperty('--app-text-scale', String(scale));
          const group = document.querySelector<HTMLElement>('.today-rhythm-details__association-people');
          const indicator = group?.querySelector<HTMLElement>('.rhythm-connection-indicator');
          const indicatorSvg = indicator?.querySelector<SVGSVGElement>('svg');
          const editorIcon = document.querySelector<HTMLElement>('.rhythm-editor__section-icon');
          const editorSvg = editorIcon?.querySelector<SVGSVGElement>('svg');
          if (!group || !indicator || !indicatorSvg || !editorIcon || !editorSvg) {
            throw new Error('Connection icon fixture is incomplete.');
          }
          const items = [...group.children].map(element => {
            const rect = element.getBoundingClientRect();
            return { left: rect.left, right: rect.right, top: Math.round(rect.top) };
          });
          indicator.focus();
          const iconMetrics = (svg: SVGSVGElement) => {
            const box = svg.getBBox();
            const bounds = svg.getBoundingClientRect();
            return {
              width: bounds.width,
              height: bounds.height,
              color: getComputedStyle(svg.parentElement!).color,
              stroke: getComputedStyle(svg.querySelector('path')!).stroke,
              viewBox: svg.getAttribute('viewBox'),
              strokeWidth: svg.getAttribute('stroke-width'),
              graphicBox: { x: box.x, y: box.y, width: box.width, height: box.height }
            };
          };
          return {
            viewportWidth: document.documentElement.clientWidth,
            documentWidth: document.documentElement.scrollWidth,
            group: group.getBoundingClientRect().toJSON(),
            itemCount: items.length,
            rowCount: new Set(items.map(item => item.top)).size,
            itemsInViewport: items.every(item => item.left >= 0 && item.right <= window.innerWidth),
            tooltipVisibility: getComputedStyle(indicator, '::after').visibility,
            indicator: {
              ...iconMetrics(indicatorSvg),
              bounds: indicator.getBoundingClientRect().toJSON()
            },
            editor: {
              ...iconMetrics(editorSvg),
              bounds: editorIcon.getBoundingClientRect().toJSON()
            }
          };
        }, textScale);
        const label = `${viewportWidth}px / ${textScale}x text`;
        assert.equal(layout.viewportWidth, viewportWidth, `${label} viewport`);
        assert.equal(layout.documentWidth, viewportWidth, `${label} must not overflow horizontally`);
        assert.equal(layout.itemCount, 6, `${label} should retain all badges and the indicator`);
        assert.ok(layout.rowCount > 1, `${label} association badges should wrap naturally`);
        assert.ok(layout.itemsInViewport, `${label} wrapped items must stay within the viewport`);
        assert.equal(layout.tooltipVisibility, 'visible', `${label} keyboard focus should reveal the tooltip`);
        for (const [location, icon, expectedSize] of [
          ['Rhythm card', layout.indicator, 18],
          ['Rhythm editor', layout.editor, 22]
        ] as const) {
          assert.equal(icon.width, expectedSize, `${label} ${location} icon width`);
          assert.equal(icon.height, expectedSize, `${label} ${location} icon height`);
          assert.equal(icon.viewBox, '0 0 64 64', `${label} ${location} approved viewBox`);
          assert.equal(icon.strokeWidth, '5', `${label} ${location} approved stroke width`);
          assert.equal(icon.stroke, icon.color, `${label} ${location} currentColor inheritance`);
          assert.ok(icon.graphicBox.x >= 0 && icon.graphicBox.y >= 0,
            `${label} ${location} geometry must not be clipped at its origin`);
          assert.ok(icon.graphicBox.x + icon.graphicBox.width <= 64
            && icon.graphicBox.y + icon.graphicBox.height <= 64,
          `${label} ${location} geometry must stay inside the approved viewBox`);
          assert.ok(icon.bounds.left >= 0 && icon.bounds.right <= viewportWidth,
            `${label} ${location} icon must remain in the viewport`);
        }
      }
    }
  } finally {
    await page.close();
  }
}

async function verifyRhythmPeopleResponsiveLayout(browser: Browser): Promise<void> {
  const page = await browser.newPage({ viewport: { width: 320, height: 844 } });
  try {
    const [tokens, styles] = await Promise.all([
      readFile(path.resolve(previewDirectory, '..', 'brand/tend-tokens.css'), 'utf8'),
      readFile(path.resolve(previewDirectory, 'src/styles.css'), 'utf8')
    ]);
    const photoButtons = ['AB', 'MR'].map((initials, index) => `
      <button id="rhythm-person-${index + 1}" type="button"
        class="rhythm-person-badge rhythm-person-badge--avatar-only"
        aria-label="Open synthetic profile for person ${index + 1}">
        <span class="person-badge-visual">
          <span class="person-badge-avatar">${initials}</span>
        </span>
      </button>
    `).join('');
    const categories = ['Faith', 'Marriage', 'Parenting'].map(label => `
      <span class="rhythm-area-badge" role="img" aria-label="${label} category">
        <span class="rhythm-area-badge__visual">${label.slice(0, 1)}</span>
      </span>
    `).join('');
    await page.setContent(`<!doctype html>
      <html lang="en">
        <head><meta name="viewport" content="width=device-width, initial-scale=1"></head>
        <body class="tend-app-preview" style="margin:0">
          <div class="rhythm-people-fixture" style="box-sizing:border-box;width:calc(100vw - 16px);margin:8px auto;padding:0">
            <div class="today-rhythm-details__association-metadata-row" id="people-row">
              <div class="today-rhythm-details__association-people today-rhythm-details__association-people--adaptive">
                <div class="rhythm-person-badge-list rhythm-person-badge-list--photos">
                  ${photoButtons}
                  <button type="button" class="rhythm-person-badge-overflow" aria-label="Show 3 hidden people">
                    <span class="rhythm-person-badge-overflow__visual">+3</span>
                  </button>
                </div>
              </div>
              <div class="today-rhythm-details__association-category-group">${categories}</div>
            </div>
            <div class="today-rhythm-details__association-metadata-row" id="single-person-row">
              <div class="today-rhythm-details__association-people">
                <button type="button" class="rhythm-person-badge" aria-label="Open synthetic profile for a person with a long name">
                  <span class="person-badge-visual">
                    <span class="person-badge-avatar">AL</span>
                    <span class="person-badge-name">Avery Brooks</span>
                  </span>
                </button>
              </div>
            </div>
            <div class="today-rhythm-details__association-metadata-row" id="long-name-row">
              <div class="today-rhythm-details__association-people">
                <button type="button" class="rhythm-person-badge" aria-label="Open synthetic profile for a person with a long name">
                  <span class="person-badge-visual">
                    <span class="person-badge-avatar">AL</span>
                    <span class="person-badge-name">AlexandriaWithAnExceptionallyLongFirstName Example</span>
                  </span>
                </button>
              </div>
            </div>
          </div>
        </body>
      </html>`);
    await page.addStyleTag({ content: tokens });
    await page.addStyleTag({ content: styles });

    for (const textScale of [1, 1.125, 1.25, 1.5]) {
      for (const viewportWidth of [320, 375, 390, 430]) {
        await page.setViewportSize({ width: viewportWidth, height: 844 });
        const layout = await page.evaluate(scale => {
          document.documentElement.style.setProperty('--app-text-scale', String(scale));
          const row = document.querySelector<HTMLElement>('#people-row');
          const people = row?.querySelector<HTMLElement>('.rhythm-person-badge-list--photos');
          const photos = [...(people?.querySelectorAll<HTMLElement>('.person-badge-avatar') ?? [])];
          const overflow = people?.querySelector<HTMLElement>('.rhythm-person-badge-overflow__visual');
          const categories = [...(row?.querySelectorAll<HTMLElement>('.rhythm-area-badge') ?? [])];
          const singleRow = document.querySelector<HTMLElement>('#single-person-row');
          const singleBadge = singleRow?.querySelector<HTMLElement>('.person-badge-visual');
          const longNameRow = document.querySelector<HTMLElement>('#long-name-row');
          const longName = longNameRow?.querySelector<HTMLElement>('.person-badge-name');
          if (!row || !people || photos.length !== 2 || !overflow || categories.length !== 3 || !singleRow || !singleBadge || !longNameRow || !longName) {
            throw new Error('Adaptive Rhythm people fixture is incomplete.');
          }
          const bounds = (element: Element) => {
            const rect = element.getBoundingClientRect();
            return { left: rect.left, right: rect.right, top: rect.top, width: rect.width, height: rect.height };
          };
          const photoBounds = photos.map(bounds);
          const overflowBounds = bounds(overflow);
          const categoryBounds = categories.map(bounds);
          const rowBounds = bounds(row);
          const longNameBounds = bounds(longName);
          return {
            viewportWidth: document.documentElement.clientWidth,
            documentWidth: document.documentElement.scrollWidth,
            row: rowBounds,
            sameMetadataLine: Math.abs(
              row.querySelector('.today-rhythm-details__association-people')!.getBoundingClientRect().y
                + row.querySelector('.today-rhythm-details__association-people')!.getBoundingClientRect().height / 2
                - row.querySelector('.today-rhythm-details__association-category-group')!.getBoundingClientRect().y
                - row.querySelector('.today-rhythm-details__association-category-group')!.getBoundingClientRect().height / 2
            ) <= 1,
            photoBounds,
            overflowBounds,
            categoryBounds,
            singleBadgeHeight: bounds(singleBadge).height,
            longName: longNameBounds,
            longNameScrollWidth: longName.scrollWidth,
            longNameClientWidth: longName.clientWidth
          };
        }, textScale);
        const label = `${viewportWidth}px / ${textScale}x text`;
        assert.equal(layout.viewportWidth, viewportWidth, `${label} viewport`);
        assert.equal(layout.documentWidth, viewportWidth, `${label} no horizontal page overflow`);
        assert.equal(layout.sameMetadataLine, true, `${label} people and Categories should share one metadata line when they fit.`);
        assert.ok(layout.photoBounds.every(photo =>
          photo.width > 0 && Math.abs(photo.width - photo.height) <= 1
        ), `${label} people photos should remain circular.`);
        assert.ok(Math.abs(layout.photoBounds[0]!.width - layout.overflowBounds.width) <= 1
          && Math.abs(layout.photoBounds[0]!.height - layout.overflowBounds.height) <= 1,
        `${label} overflow circle should match the photo diameter.`);
        assert.ok(Math.abs(layout.photoBounds[0]!.height - layout.singleBadgeHeight) <= 1,
          `${label} photos should match the existing single-person badge height.`);
        assert.ok(layout.categoryBounds.every(category =>
          category.left >= layout.row.left - 1 && category.right <= layout.row.right + 1
        ), `${label} Category icons stay within the metadata row.`);
        assert.ok(layout.longName.left >= 0 && layout.longName.right <= viewportWidth,
          `${label} long single-person name stays within the viewport.`);
        assert.ok(layout.longNameScrollWidth <= layout.longNameClientWidth + 1,
          `${label} long single-person name wraps without clipping.`);
      }
    }

    await page.setViewportSize({ width: 844, height: 390 });
    const landscape = await page.evaluate(() => ({
      viewportWidth: document.documentElement.clientWidth,
      documentWidth: document.documentElement.scrollWidth,
      peopleRow: document.querySelector('#people-row')?.getBoundingClientRect().toJSON()
    }));
    assert.equal(landscape.viewportWidth, 844);
    assert.equal(landscape.documentWidth, 844);
    assert.ok(landscape.peopleRow);

    await page.setViewportSize({ width: 1280, height: 900 });
    const desktop = await page.evaluate(() => ({
      viewportWidth: document.documentElement.clientWidth,
      documentWidth: document.documentElement.scrollWidth,
      row: document.querySelector('#people-row')?.getBoundingClientRect().toJSON()
    }));
    assert.equal(desktop.viewportWidth, 1280);
    assert.equal(desktop.documentWidth, 1280);
    assert.ok(desktop.row);
  } finally {
    await page.close();
  }
}

async function verifyConnectionHistoryRowResponsiveLayout(browser: Browser): Promise<void> {
  const page = await browser.newPage({ viewport: { width: 375, height: 844 } });
  try {
    const [tokens, styles] = await Promise.all([
      readFile(path.resolve(previewDirectory, '..', 'brand/tend-tokens.css'), 'utf8'),
      readFile(path.resolve(previewDirectory, 'src/styles.css'), 'utf8')
    ]);
    const rows = [
      {
        source: 'rhythm',
        title: 'Pray together',
        sourceLabel: 'Rhythm',
        date: 'Oct 21',
        dateTime: '2026-10-21',
        sourceClass: 'rhythm'
      },
      {
        source: 'spark',
        title: 'Watch Backrooms Movie and discuss the ending together at length',
        sourceLabel: 'Spark',
        date: 'Oct 20',
        dateTime: '2026-10-20',
        sourceClass: 'spark'
      },
      {
        source: 'manual',
        title: 'Text',
        sourceLabel: 'Manual',
        date: 'Oct 19',
        dateTime: '2026-10-19',
        sourceClass: 'manual'
      }
    ];
    const rowMarkup = rows.map(row => `
      <li class="friendships-history-item">
        <button type="button" class="tended-rhythm-done-row friendships-connection-row"
          aria-label="${row.title}, ${row.sourceLabel} connection, ${row.date}. Open details.">
          <span class="tended-rhythm-done-row__check friendships-connection-row__check friendships-connection-row__check--${row.sourceClass}">✓</span>
          <span class="friendships-connection-row__content">
            <span class="tended-rhythm-done-row__title friendships-connection-row__title">${row.title}</span>
            <span class="friendships-connection-row__source-type">${row.sourceLabel}</span>
          </span>
          <span class="tended-rhythm-done-row__time friendships-connection-row__timestamp">
            <svg class="friendships-connection-row__calendar-icon" viewBox="0 0 20 20" aria-hidden="true">
              <rect x="2.75" y="4.25" width="14.5" height="13" rx="2"></rect>
              <path d="M6 2.75v3M14 2.75v3M3 8h14"></path>
            </svg>
            <time datetime="${row.dateTime}">${row.date}</time>
          </span>
        </button>
      </li>
    `).join('');
    await page.setContent(`<!doctype html>
      <html lang="en">
        <head><meta name="viewport" content="width=device-width, initial-scale=1">
          <style>body{margin:0;padding:16px}</style>
        </head>
        <body>
          <button class="tended-rhythm-done-row" aria-label="Reference tended Rhythm">
            <span class="tended-rhythm-done-row__check" aria-hidden="true">✓</span>
            <span class="tended-rhythm-done-row__title">Tended Rhythm reference</span>
            <span class="tended-rhythm-done-row__time">Oct 21</span>
          </button>
          <ol class="friendships-history-list">${rowMarkup}</ol>
        </body>
      </html>`);
    await page.addStyleTag({ content: tokens });
    await page.addStyleTag({ content: styles });

    for (const textScale of [1, 1.125, 1.25, 1.5]) {
      for (const viewportWidth of [375, 390, 430]) {
        await page.setViewportSize({ width: viewportWidth, height: 844 });
        const layout = await page.evaluate(scale => {
          document.documentElement.style.setProperty('--app-text-scale', String(scale));
          const reference = document.querySelector<HTMLElement>('.tended-rhythm-done-row');
          const historyRows = [...document.querySelectorAll<HTMLElement>('.friendships-connection-row')];
          if (!reference || historyRows.length !== 3) throw new Error('Connection row layout fixture is incomplete.');
          const referenceStyle = getComputedStyle(reference);
          const referenceTitleStyle = getComputedStyle(reference.querySelector('.tended-rhythm-done-row__title')!);
          return {
            viewportWidth: document.documentElement.clientWidth,
            documentWidth: document.documentElement.scrollWidth,
            reference: {
              border: referenceStyle.border,
              borderRadius: referenceStyle.borderRadius,
              padding: referenceStyle.padding,
              gap: referenceStyle.gap,
              fontFamily: referenceStyle.fontFamily,
              titleFontSize: referenceTitleStyle.fontSize,
              titleFontWeight: referenceTitleStyle.fontWeight
            },
            rows: historyRows.map(row => {
              const style = getComputedStyle(row);
              const check = row.querySelector<HTMLElement>('.friendships-connection-row__check')!;
              const content = row.querySelector<HTMLElement>('.friendships-connection-row__content')!;
              const title = row.querySelector<HTMLElement>('.friendships-connection-row__title')!;
              const timestamp = row.querySelector<HTMLElement>('.friendships-connection-row__timestamp')!;
              const source = row.querySelector<HTMLElement>('.friendships-connection-row__source-type')!;
              const titleStyle = getComputedStyle(title);
              return {
                row: row.getBoundingClientRect().toJSON(),
                check: check.getBoundingClientRect().toJSON(),
                content: content.getBoundingClientRect().toJSON(),
                title: title.getBoundingClientRect().toJSON(),
                timestamp: timestamp.getBoundingClientRect().toJSON(),
                rowBackground: style.backgroundColor,
                border: style.border,
                borderRadius: style.borderRadius,
                padding: style.padding,
                gap: style.gap,
                fontFamily: style.fontFamily,
                titleFontSize: titleStyle.fontSize,
                titleFontWeight: titleStyle.fontWeight,
                titleColor: titleStyle.color,
                checkBackground: getComputedStyle(check).backgroundColor,
                checkColor: getComputedStyle(check).color,
                timestampWhiteSpace: getComputedStyle(timestamp).whiteSpace,
                source: source.textContent,
                timeCount: row.querySelectorAll('time').length,
                calendarCount: row.querySelectorAll('.friendships-connection-row__calendar-icon').length,
                titleText: title.textContent
              };
            })
          };
        }, textScale);
        const label = `${viewportWidth}px / ${textScale}x text`;
        assert.equal(layout.viewportWidth, viewportWidth, `${label} viewport`);
        assert.equal(layout.documentWidth, viewportWidth, `${label} must not overflow horizontally`);
        for (const row of layout.rows) {
          assert.ok(row.row.left >= 0 && row.row.right <= viewportWidth,
            `${label} Connection row must stay within the viewport.`);
          assert.ok(row.check.left >= row.row.left && row.check.right < row.content.left,
            `${label} checkmark must remain on the left of the title.`);
          assert.ok(row.title.width > 0 && row.content.right <= row.timestamp.left,
            `${label} title must shrink before the timestamp.`);
          assert.ok(row.timestamp.right <= row.row.right - 8,
            `${label} timestamp must stay inside the card.`);
          assert.equal(row.timestampWhiteSpace, 'nowrap', `${label} timestamp stays compact.`);
          assert.equal(row.rowBackground, 'rgb(255, 255, 255)', `${label} row stays white.`);
          assert.equal(row.border, layout.reference.border, `${label} shared border.`);
          assert.equal(row.borderRadius, layout.reference.borderRadius, `${label} shared radius.`);
          assert.equal(row.padding, layout.reference.padding, `${label} shared spacing.`);
          assert.equal(row.gap, layout.reference.gap, `${label} shared spacing.`);
          assert.equal(row.fontFamily, layout.reference.fontFamily, `${label} shared typography.`);
          assert.equal(row.titleFontSize, layout.reference.titleFontSize, `${label} shared title size.`);
          assert.equal(row.titleFontWeight, layout.reference.titleFontWeight, `${label} shared title weight.`);
          assert.equal(row.titleColor, 'rgb(32, 39, 35)', `${label} connection titles use primary text.`);
          assert.equal(row.calendarCount, 1, `${label} date uses the shared calendar icon.`);
          assert.equal(row.timeCount, 1, `${label} compact row shows one date and no time.`);
        }
        assert.equal(layout.rows[0]!.checkBackground, 'rgb(36, 107, 82)', `${label} Rhythm circle stays green.`);
        assert.equal(layout.rows[0]!.checkColor, 'rgb(255, 255, 255)', `${label} Rhythm check stays white.`);
        assert.equal(layout.rows[1]!.checkBackground, 'rgb(254, 251, 230)', `${label} Spark circle stays amber.`);
        assert.equal(layout.rows[1]!.checkColor, 'rgb(138, 98, 0)', `${label} Spark check uses dark amber.`);
        assert.equal(layout.rows[1]!.rowBackground, 'rgb(255, 255, 255)', `${label} Spark does not tint the row.`);
        assert.equal(layout.rows[2]!.source, 'Manual', `${label} manual source remains neutral and explicit.`);
      }
    }
  } finally {
    await page.close();
  }
}

async function verifyFocusPageResponsiveLayout(browser: Browser): Promise<void> {
  const page = await browser.newPage({ viewport: { width: 375, height: 844 } });
  try {
    const [tokens, styles] = await Promise.all([
      readFile(path.resolve(previewDirectory, '..', 'brand/tend-tokens.css'), 'utf8'),
      readFile(path.resolve(previewDirectory, 'src/styles.css'), 'utf8')
    ]);
    const blocks = Array.from({ length: 5 }, (_, index) => `
      <article class="focus-block">
        <header class="focus-block__header">
          <div class="focus-block__copy">
            <h4>${index === 0 ? 'Custom block with an exceptionally long user-defined name' : `Block ${index + 1}`}</h4>
            <p>9:00am–11:30am</p><span class="focus-block__date">Tomorrow</span>
          </div>
          <span class="focus-block__count">0 of 8 tended</span>
        </header>
        <div class="focus-rhythm-list">
          ${Array.from({ length: 8 }, (_, item) => `
            <article class="rhythm-card"><h4>Rhythm ${index * 8 + item + 1}</h4><p>Sample content to exercise a full-height Focus scroll surface.</p></article>
          `).join('')}
        </div>
      </article>
    `).join('');
    await page.setContent(`<!doctype html>
      <html lang="en">
        <head><meta name="viewport" content="width=device-width, initial-scale=1"></head>
        <body><div class="wrap tend-app-preview" data-text-size="small">
          <header class="apphead">
            <div class="brand">
              <a class="brand-home" href="/" aria-label="Tend Today"><img src="/brand/tend-logo.png" alt="Tend"></a>
              <div class="brand-copy"><div class="brand-tagline">Tend to what matters</div></div>
            </div>
            <div class="mobile-head-actions" aria-label="Quick controls">
              <button class="mobile-head-button mobile-head-search" aria-label="Open search">Search</button>
              <button class="settings-icon-button app-head-settings-trigger" aria-label="Open settings menu">
                <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="3.2"></circle></svg>
              </button>
            </div>
          </header>
          <div class="sticky-nav">
            <nav class="tabs" aria-label="Tools and navigation">
              <div class="utility-primary">
                <button class="utility-primary-button active" aria-current="page">Focus</button>
                <button class="utility-primary-button">Today</button>
                <button class="utility-primary-button">People</button>
                <button class="utility-primary-button">More</button>
              </div>
            </nav>
          </div>
          <main class="focus-page" aria-labelledby="focus-title">
            <div class="sectiontitle dashboard-greeting"><h2 id="focus-title">Focus</h2></div>
            <p class="focus-intro">Now and the next two blocks. Anytime Rhythms stay on Today.</p>
            <section class="focus-horizon"><h3>Now</h3>${blocks}</section>
            <section class="focus-horizon"><h3>Coming up</h3>${blocks}</section>
            <section class="focus-people"><div class="focus-section-heading"><h3>People who need attention</h3><span>Health below 70</span></div>
              <button class="focus-person"><span class="focus-avatar">AB</span><span class="focus-person__copy"><strong>Avery Brooks</strong><small>No connection logged</small></span><span class="focus-person__score">19</span><span class="focus-person__chevron">›</span></button>
            </section>
          </main>
        </div></body>
      </html>`);
    await page.addStyleTag({ content: tokens });
    await page.addStyleTag({ content: styles });

    for (const textScale of [1, 1.125, 1.25]) {
      for (const viewportWidth of [320, 375, 390, 430, 768, 1280]) {
        await page.setViewportSize({ width: viewportWidth, height: 844 });
        const layout = await page.evaluate(scale => {
          document.documentElement.style.setProperty('--app-text-scale', String(scale));
          const focus = document.querySelector<HTMLElement>('.focus-page');
          const focusHeading = document.querySelector<HTMLElement>('.focus-page .dashboard-greeting h2');
          const intro = document.querySelector<HTMLElement>('.focus-intro');
          const appHeader = document.querySelector<HTMLElement>('.apphead');
          const nav = document.querySelector<HTMLElement>('.sticky-nav');
          const blockHeader = document.querySelector<HTMLElement>('.focus-block__header');
          const person = document.querySelector<HTMLElement>('.focus-person');
          if (!focus || !focusHeading || !intro || !appHeader || !nav || !blockHeader || !person) {
            throw new Error('Focus layout fixture is incomplete.');
          }
          const bounds = (element: HTMLElement) => {
            const rect = element.getBoundingClientRect();
            return { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom, width: rect.width };
          };
          return {
            viewportWidth: document.documentElement.clientWidth,
            documentWidth: document.documentElement.scrollWidth,
            focus: bounds(focus),
            focusHeading: bounds(focusHeading),
            intro: bounds(intro),
            appHeader: bounds(appHeader),
            header: bounds(blockHeader),
            person: bounds(person),
            pagePosition: getComputedStyle(focus).position,
            pageOverflowY: getComputedStyle(focus).overflowY,
            appHeaderBorderBottomWidth: getComputedStyle(appHeader).borderBottomWidth,
            navPosition: getComputedStyle(nav).position,
            navBottom: getComputedStyle(nav).bottom,
            fontSize: getComputedStyle(document.querySelector('.focus-block__copy h4')!).fontSize,
            documentScrollHeight: document.documentElement.scrollHeight,
            wrapPaddingBottom: getComputedStyle(document.querySelector('.wrap')!).paddingBottom
          };
        }, textScale);
        const label = `${viewportWidth}px / ${textScale}x text`;
        assert.equal(layout.viewportWidth, viewportWidth, `${label} viewport width`);
        assert.ok(layout.documentWidth <= viewportWidth,
          `${label} must not overflow horizontally`);
        assert.ok(layout.focus.left >= 0 && layout.focus.right <= viewportWidth,
          `${label} Focus page must fit within the viewport`);
        assert.ok(layout.focusHeading.top >= layout.appHeader.bottom,
          `${label} Focus heading must follow the shared header and divider`);
        assert.ok(layout.header.left >= 0 && layout.header.right <= viewportWidth,
          `${label} long time-block header must remain in the viewport`);
        assert.ok(layout.person.left >= 0 && layout.person.right <= viewportWidth,
          `${label} Person card must remain in the viewport`);
        assert.ok(layout.documentScrollHeight > 844, `${label} Focus content must use normal document scrolling`);
        assert.equal(layout.pagePosition, 'static', `${label} Focus must not be fixed or modal-positioned`);
        assert.equal(layout.pageOverflowY, 'visible', `${label} Focus must not introduce a nested scroll container`);
        assert.equal(layout.appHeaderBorderBottomWidth, '1px', `${label} shared header divider must remain visible`);
        assert.ok(Number.parseFloat(layout.fontSize) >= 16,
          `${label} time-block labels must remain readable at enlarged text sizes`);
        if (viewportWidth <= 720) {
          assert.equal(layout.navPosition, 'fixed', `${label} bottom navigation must stay visible`);
          assert.equal(layout.navBottom, '0px', `${label} bottom navigation must align with the safe-area container`);
          assert.ok(Number.parseFloat(layout.wrapPaddingBottom) >= 120,
            `${label} page must reserve space above the fixed bottom navigation`);
        } else {
          assert.equal(layout.navPosition, 'sticky', `${label} desktop navigation must remain in the shared shell`);
        }
        const scrolled = await page.evaluate(() => {
          window.scrollTo(0, document.documentElement.scrollHeight);
          const focus = document.querySelector<HTMLElement>('.focus-page');
          const nav = document.querySelector<HTMLElement>('.sticky-nav');
          if (!focus || !nav) throw new Error('Focus page scroll fixture is incomplete.');
          return {
            scrollY: window.scrollY,
            focusBottom: focus.getBoundingClientRect().bottom,
            navTop: nav.getBoundingClientRect().top
          };
        });
        assert.ok(scrolled.scrollY > 0, `${label} should scroll the page to lower Focus content`);
        if (viewportWidth <= 720) {
          assert.ok(scrolled.focusBottom <= scrolled.navTop,
            `${label} final Focus content must clear the fixed bottom navigation`);
        }
      }
    }
  } finally {
    await page.close();
  }
}

async function verifyPeopleResponsiveLayout(browser: Browser): Promise<void> {
  const page = await browser.newPage({ viewport: { width: 320, height: 844 } });
  try {
    const [tokens, styles] = await Promise.all([
      readFile(path.resolve(previewDirectory, '..', 'brand/tend-tokens.css'), 'utf8'),
      readFile(path.resolve(previewDirectory, 'src/styles.css'), 'utf8')
    ]);
    await page.setContent(`<!doctype html>
      <html lang="en">
        <head><meta name="viewport" content="width=device-width, initial-scale=1"></head>
        <body><div class="wrap tend-app-preview">
          <main class="category-page people-view" aria-labelledby="people-view-title">
            <div class="sectiontitle dashboard-greeting"><h2 id="people-view-title">People</h2></div>
            <div class="people-view__filters" role="group" aria-label="Filter People by classification">
              <button class="people-view__filter" aria-pressed="true"><span></span>Marriage</button>
              <button class="people-view__filter" aria-pressed="false"><span></span>Parenting</button>
              <button class="people-view__filter" aria-pressed="false"><span></span>Friends</button>
              <button class="people-view__filter" aria-pressed="false"><span></span>Dating</button>
            </div>
            <div class="people-view__actions"><button class="btn mini">Add person</button></div>
            <div class="people-view__list"><article class="people-card">Avery Brooks</article></div>
          </main>
          <main class="focus-page" aria-labelledby="focus-title">
            <div class="sectiontitle dashboard-greeting"><h2 id="focus-title">Focus</h2></div>
          </main>
        </div></body>
      </html>`);
    await page.addStyleTag({ content: tokens });
    await page.addStyleTag({ content: styles });

    for (const textScale of [1, 1.125, 1.25]) {
      for (const viewportWidth of [320, 375, 430, 768, 1280]) {
        await page.setViewportSize({ width: viewportWidth, height: 844 });
        const layout = await page.evaluate(scale => {
          document.documentElement.style.setProperty('--app-text-scale', String(scale));
          const people = document.querySelector<HTMLElement>('.people-view');
          const focusHeading = document.querySelector<HTMLElement>('.focus-page .dashboard-greeting h2');
          const peopleHeading = document.querySelector<HTMLElement>('.people-view .dashboard-greeting h2');
          const filters = document.querySelector<HTMLElement>('.people-view__filters');
          const add = document.querySelector<HTMLElement>('.people-view__actions');
          const cards = document.querySelector<HTMLElement>('.people-view__list');
          if (!people || !focusHeading || !peopleHeading || !filters || !add || !cards) {
            throw new Error('People layout fixture is incomplete.');
          }
          const focusStyle = getComputedStyle(focusHeading);
          const peopleStyle = getComputedStyle(peopleHeading);
          const focusHeadingStack = focusHeading.parentElement;
          const peopleHeadingStack = peopleHeading.parentElement;
          if (!focusHeadingStack || !peopleHeadingStack) throw new Error('People and Focus need shared heading stacks.');
          const focusStackStyle = getComputedStyle(focusHeadingStack);
          const peopleStackStyle = getComputedStyle(peopleHeadingStack);
          return {
            viewportWidth: document.documentElement.clientWidth,
            documentWidth: document.documentElement.scrollWidth,
            peopleWidth: people.getBoundingClientRect().width,
            filterWidth: filters.clientWidth,
            filterContentWidth: filters.scrollWidth,
            filterOverflowX: getComputedStyle(filters).overflowX,
            headingFontSize: peopleStyle.fontSize,
            focusHeadingFontSize: focusStyle.fontSize,
            headingFontWeight: peopleStyle.fontWeight,
            focusHeadingFontWeight: focusStyle.fontWeight,
            headingLineHeight: peopleStyle.lineHeight,
            focusHeadingLineHeight: focusStyle.lineHeight,
            headingMarginTop: peopleStackStyle.marginTop,
            focusHeadingMarginTop: focusStackStyle.marginTop,
            headingMarginBottom: peopleStackStyle.marginBottom,
            focusHeadingMarginBottom: focusStackStyle.marginBottom,
            addBelowFilters: Boolean(filters.compareDocumentPosition(add) & Node.DOCUMENT_POSITION_FOLLOWING),
            cardsBelowAdd: Boolean(add.compareDocumentPosition(cards) & Node.DOCUMENT_POSITION_FOLLOWING)
          };
        }, textScale);
        const label = `${viewportWidth}px / ${textScale}x text`;
        assert.equal(layout.viewportWidth, viewportWidth);
        assert.equal(layout.documentWidth, viewportWidth, `${label} People must not cause page overflow.`);
        assert.ok(layout.peopleWidth <= viewportWidth);
        assert.equal(layout.filterOverflowX, 'auto', `${label} relationship filters should scroll horizontally.`);
        assert.ok(layout.filterWidth <= viewportWidth);
        assert.equal(layout.headingFontSize, layout.focusHeadingFontSize);
        assert.equal(layout.headingFontWeight, layout.focusHeadingFontWeight);
        assert.equal(layout.headingLineHeight, layout.focusHeadingLineHeight);
        assert.equal(layout.headingMarginTop, layout.focusHeadingMarginTop);
        assert.equal(layout.headingMarginBottom, layout.focusHeadingMarginBottom);
        assert.equal(layout.addBelowFilters, true);
        assert.equal(layout.cardsBelowAdd, true);
        if (viewportWidth === 320) {
          assert.ok(layout.filterContentWidth > layout.filterWidth,
            `${label} should retain all four filters in one horizontally scrollable row.`);
        }
      }
    }
  } finally {
    await page.close();
  }
}

async function verifyCalendarSettingsResponsiveLayout(browser: Browser): Promise<void> {
const page = await browser.newPage({ viewport: { width: 375, height: 844 } });
try {
  const [tokens, styles] = await Promise.all([
    readFile(path.resolve(previewDirectory, '..', 'brand/tend-tokens.css'), 'utf8'),
    readFile(path.resolve(previewDirectory, 'src/styles.css'), 'utf8')
  ]);
  await page.setContent(`<!doctype html>
    <html lang="en">
      <head><meta name="viewport" content="width=device-width, initial-scale=1"></head>
      <body>
        <div class="wrap tend-app-preview" data-text-size="small">
          <div class="calendar-sources-settings">
            <label class="settings-switch settings-switch--row">
              <span class="settings-switch__label">Show calendar events on Today</span>
              <input type="checkbox" checked>
            </label>
            <section class="calendar-sources-settings__setup" aria-label="Calendar setup">
              <ol class="calendar-sources-settings__steps" aria-label="Calendar setup steps">
                <li><span aria-hidden="true">1</span><p>Open your calendar's sharing settings on iCloud.com.</p></li>
                <li><span aria-hidden="true">2</span><p>Turn on Public Calendar and copy its link.</p></li>
                <li><span aria-hidden="true">3</span><p>Select Add calendar and paste the link.</p></li>
              </ol>
              <p class="calendar-sources-settings__capability">Supports public iCloud calendars.</p>
            </section>
            <p class="calendar-sources-settings__privacy">Keep your calendar link private—anyone with it may be able to view its events.</p>
            <details class="calendar-sources-settings__disclosure calendar-sources-settings__processing">
              <summary>About calendar processing</summary>
              <p>Enabled sources are sent to the configured same-origin reader for event retrieval.</p>
            </details>
            <p class="calendar-sources-settings__empty">No calendars added yet.</p>
            <div class="calendar-sources-settings__add-actions">
              <button class="btn mini" type="button">Add calendar</button>
            </div>
          </div>
        </div>
      </body>
    </html>`);
  await page.addStyleTag({ content: tokens });
  await page.addStyleTag({ content: styles });

  for (const viewportWidth of [375, 390, 430] as const) {
    await page.setViewportSize({ width: viewportWidth, height: 844 });
    for (const textSize of ['small', 'medium', 'large'] as const) {
      await page.evaluate(size => {
        const mobileSize = size === 'small'
          ? 'normal'
          : size === 'medium' ? 'large' : 'larger';
        document.documentElement.dataset.mobileTextSize = mobileSize;
        document.documentElement.dataset.mobileTextSizeLevel = size;
        const app = document.querySelector<HTMLElement>('.tend-app-preview');
        if (!app) throw new Error('The Calendar settings fixture is missing its app wrapper.');
        app.dataset.textSize = size;
      }, textSize);
      const layout = await page.evaluate(() => {
        const settings = document.querySelector<HTMLElement>('.calendar-sources-settings');
        const toggle = settings?.querySelector<HTMLElement>('.settings-switch--row');
        const steps = settings?.querySelector<HTMLElement>('.calendar-sources-settings__steps');
        const circles = [...(steps?.querySelectorAll<HTMLElement>('li > span') ?? [])];
        const privacy = settings?.querySelector<HTMLElement>('.calendar-sources-settings__privacy');
        const add = settings?.querySelector<HTMLElement>('.calendar-sources-settings__add-actions > button');
        if (!settings || !toggle || !steps || !privacy || !add || circles.length !== 3) {
          throw new Error('The Calendar settings responsive fixture is incomplete.');
        }
        const toggleBounds = toggle.getBoundingClientRect();
        const addBounds = add.getBoundingClientRect();
        const stepFontSizes = [...steps.querySelectorAll<HTMLElement>('li p')]
          .map(step => Number.parseFloat(getComputedStyle(step).fontSize));
        return {
          viewportWidth: document.documentElement.clientWidth,
          documentWidth: document.documentElement.scrollWidth,
          settingsWidth: settings.getBoundingClientRect().width,
          toggleWidth: toggleBounds.width,
          toggleHeight: toggleBounds.height,
          toggleBorder: getComputedStyle(toggle).borderTopWidth,
          circleSizes: circles.map(circle => {
            const rect = circle.getBoundingClientRect();
            return { width: rect.width, height: rect.height };
          }),
          stepFontSizes,
          privacyBackground: getComputedStyle(privacy).backgroundColor,
          privacyPadding: getComputedStyle(privacy).padding,
          addHeight: addBounds.height,
          addWidth: addBounds.width
        };
      });
      const label = `Calendar Settings at ${viewportWidth}px / ${textSize} text`;
      assert.equal(layout.viewportWidth, viewportWidth);
      assert.equal(layout.documentWidth, viewportWidth, `${label} must not overflow horizontally.`);
      assert.ok(layout.settingsWidth > 0 && layout.settingsWidth <= viewportWidth);
      assert.ok(Math.abs(layout.toggleWidth - layout.settingsWidth) < 1,
        `${label} display row should use the Settings content width.`);
      assert.ok(layout.toggleHeight >= 44);
      assert.equal(layout.toggleBorder, '1px');
      assert.deepEqual(layout.circleSizes, [
        { width: 22, height: 22 },
        { width: 22, height: 22 },
        { width: 22, height: 22 }
      ]);
      assert.ok(layout.stepFontSizes.every(size => size >= 15));
      assert.equal(layout.privacyBackground, 'rgba(0, 0, 0, 0)');
      assert.equal(layout.privacyPadding, '0px');
      assert.ok(layout.addHeight >= 44);
      assert.ok(layout.addWidth > 0 && layout.addWidth <= layout.settingsWidth);
    }
  }
} finally {
  await page.close();
}
}

async function verifyCanonicalPrayerFreshDeviceRoundTrip(browser: Browser): Promise<void> {
  type BrowserPrayerLog = { id: string; prayedAt?: string; prayedOn?: string };
  type BrowserPrayerRequest = {
    id: string;
    personId: string | null;
    title: string;
    updatedAt: string;
    sharedWith?: string[];
    prayerLogs: BrowserPrayerLog[];
  };
  type BrowserRoundTripResult = {
    document: { data: { prayerRequests: BrowserPrayerRequest[] } };
    revision: number;
    savedRevision: number;
    state: Record<string, unknown>;
  };

  const port = await availablePort();
  const devUrl = `http://127.0.0.1:${port}`;
  let devServer: ReturnType<typeof spawn> | undefined;
  const contexts: Awaited<ReturnType<Browser['newContext']>>[] = [];

  try {
    devServer = spawn(process.execPath, [
      viteCli,
      '--host',
      '127.0.0.1',
      '--port',
      String(port),
      '--strictPort'
    ], { cwd: previewDirectory, stdio: 'ignore' });
    await waitForPreview(`${devUrl}/app-preview.html`, devServer);

    const previousEnvelopeData = createEmptyPreviewData();
    previousEnvelopeData.people = [
      { id: 'avery', displayName: 'Avery' },
      { id: 'morgan', displayName: 'Morgan' }
    ];
    previousEnvelopeData.prayerRequests = [{
      id: 'global-prayer',
      personId: 'morgan',
      title: 'Synthetic account-level Prayer',
      status: 'active',
      createdAt: '2026-11-20T00:00:00.000Z',
      updatedAt: '2026-11-20T00:00:00.000Z',
      prayerLogs: [{
        id: 'global-prayer-log',
        prayedAt: '2026-11-22T12:00:00.000Z'
      }]
    }];
    const initialState = {
      people: [
        { id: 'avery', name: 'Avery', unknownPersonField: { preserve: true } },
        { id: 'morgan', name: 'Morgan' }
      ],
      prayers: [
        {
          id: 'global-prayer',
          personId: null,
          sharedWith: ['morgan'],
          faithOwner: 'me',
          text: 'Synthetic account-level Prayer',
          added: '2026-11-20',
          prayerLogs: [Date.parse('2026-11-22T12:00:00.000Z')],
          unknownPrayerField: { preserve: ['exactly'] }
        },
        {
          id: 'person-prayer',
          personId: 'avery',
          sharedWith: ['avery', 'morgan'],
          text: 'Synthetic Person-associated Prayer',
          added: '2026-11-20',
          prayerLogs: [Date.parse('2026-11-23T12:00:00.000Z')],
          unknownPrayerField: { preserve: true }
        }
      ],
      unrelatedAccountField: { preserve: true },
      tend2AuthenticatedEnvelope: createPreviewEnvelope(previousEnvelopeData)
    };

    const runAdapter = async (
      state: Record<string, unknown>,
      revision: number,
      action: 'laptop-save' | 'device-save' | 'reload'
    ): Promise<BrowserRoundTripResult> => {
      const context = await browser.newContext();
      contexts.push(context);
      const page = await context.newPage();
      page.setDefaultTimeout(5_000);
      await page.route('**/*', route => {
        if (new URL(route.request().url()).origin === devUrl) return route.continue();
        return route.abort();
      });
      await page.goto(`${devUrl}/app-preview.html`);
      return page.evaluate(async ({ state, revision, action, apiModuleUrl, stateModuleUrl }) => {
        const { createCanonicalAccountApi } = await import(apiModuleUrl);
        const { createPreviewEnvelope } = await import(stateModuleUrl);
        let canonicalState = structuredClone(state);
        let canonicalRevision = revision;
        const client = {
          from(table: string) {
            if (table !== 'tend_user_state') throw new Error(`Unexpected table: ${table}`);
            return {
              select() {
                return {
                  async maybeSingle() {
                    return {
                      data: {
                        state: structuredClone(canonicalState),
                        schema_version: 1,
                        revision: canonicalRevision,
                        updated_at: '2026-11-24T12:00:00.000Z'
                      },
                      error: null
                    };
                  }
                };
              }
            };
          },
          async rpc(name: string, parameters: Record<string, unknown>) {
            if (name !== 'tend_save_user_state') throw new Error(`Unexpected RPC: ${name}`);
            if (parameters.p_expected_revision !== canonicalRevision) {
              return { data: null, error: { code: '40001' } };
            }
            const nextState = parameters.p_state;
            if (typeof nextState !== 'object' || nextState === null || Array.isArray(nextState)) {
              throw new Error('The adapter attempted to save a non-object account state.');
            }
            canonicalState = structuredClone(nextState) as Record<string, unknown>;
            canonicalRevision += 1;
            return {
              data: [{ revision: canonicalRevision, updated_at: '2026-11-25T12:00:00.000Z' }],
              error: null
            };
          }
        };
        const api = createCanonicalAccountApi(client);
        const loaded = await api.read();
        if (!loaded) throw new Error('The populated synthetic account was not available.');
        if (action === 'reload') {
          return {
            document: loaded.document,
            revision: loaded.revision,
            savedRevision: loaded.revision,
            state: canonicalState
          };
        }

        const documentData = structuredClone(loaded.document.data) as {
          prayerRequests: BrowserPrayerRequest[];
          [key: string]: unknown;
        };
        const personPrayer = documentData.prayerRequests.find(
          prayer => prayer.id === 'person-prayer'
        );
        if (!personPrayer) throw new Error('The Person-associated Prayer was not projected.');
        if (action === 'laptop-save') {
          personPrayer.title = 'Laptop-edited synthetic Prayer';
          personPrayer.updatedAt = '2026-11-24T13:00:00.000Z';
        } else {
          personPrayer.prayerLogs.push({
            id: 'fresh-device-log',
            prayedAt: '2026-11-24T14:00:00.000Z'
          });
          personPrayer.updatedAt = '2026-11-24T14:00:00.000Z';
        }
        const document = createPreviewEnvelope(documentData);
        const savedRevision = await api.save(document, loaded.revision);
        return {
          document: loaded.document,
          revision: loaded.revision,
          savedRevision,
          state: canonicalState
        };
      }, {
        state,
        revision,
        action,
        apiModuleUrl: `${devUrl}/src/storage/canonical-account.ts`,
        stateModuleUrl: `${devUrl}/src/domain/preview-state.ts`
      });
    };

    const laptopSave = await runAdapter(initialState, 1, 'laptop-save');
    assert.equal(laptopSave.savedRevision, 2);
    const freshDeviceSave = await runAdapter(laptopSave.state, laptopSave.savedRevision, 'device-save');
    assert.equal(freshDeviceSave.revision, 2, 'The clean device must load the laptop revision.');
    const accountPrayer = freshDeviceSave.document.data.prayerRequests.find(
      prayer => prayer.id === 'global-prayer'
    );
    assert.ok(accountPrayer);
    assert.equal(accountPrayer.personId, null, 'The clean device must not invent a Person owner.');
    assert.deepEqual(accountPrayer.sharedWith, ['morgan']);
    const personPrayer = freshDeviceSave.document.data.prayerRequests.find(
      prayer => prayer.id === 'person-prayer'
    );
    assert.ok(personPrayer);
    assert.equal(personPrayer.personId, 'avery');
    assert.deepEqual(personPrayer.sharedWith, ['morgan']);
    assert.equal(freshDeviceSave.savedRevision, 3);

    const laptopReload = await runAdapter(freshDeviceSave.state, freshDeviceSave.savedRevision, 'reload');
    assert.equal(laptopReload.revision, 3, 'The laptop reload must observe the fresh-device save.');
    const reloadedPrayer = laptopReload.document.data.prayerRequests.find(
      prayer => prayer.id === 'person-prayer'
    );
    assert.ok(reloadedPrayer);
    assert.equal(reloadedPrayer.title, 'Laptop-edited synthetic Prayer');
    assert.deepEqual(
      reloadedPrayer.prayerLogs.map(log => log.prayedAt),
      ['2026-11-23T12:00:00.000Z', '2026-11-24T14:00:00.000Z']
    );

    const prayers = laptopReload.state.prayers;
    assert.ok(Array.isArray(prayers));
    assert.deepEqual(prayers[0], initialState.prayers[0],
      'The null-associated Prayer and its raw logs/unknown fields must remain exact.');
    assert.deepEqual(prayers[1], {
      ...initialState.prayers[1],
      prayerLogs: [
        Date.parse('2026-11-23T12:00:00.000Z'),
        Date.parse('2026-11-24T14:00:00.000Z')
      ],
      text: 'Laptop-edited synthetic Prayer',
      updatedAt: '2026-11-24T14:00:00.000Z',
      answered: false,
      archived: false,
      prayed: 2,
      lastPrayed: '2026-11-24T14:00:00.000Z'
    });
    assert.deepEqual(laptopReload.state.people, initialState.people);
    assert.deepEqual(laptopReload.state.unrelatedAccountField, initialState.unrelatedAccountField);
  } finally {
    await Promise.all(contexts.map(context => context.close()));
    if (devServer?.pid && devServer.exitCode === null && devServer.signalCode === null) {
      devServer.kill('SIGTERM');
    }
  }
}

async function main() {
  const outputDirectory = await mkdtemp(path.join(os.tmpdir(), 'tend-pages-css-'));
  const catalogOutputDirectory = await mkdtemp(path.join(os.tmpdir(), 'tend-catalog-css-'));
  const port = await availablePort();
  const baseUrl = `http://127.0.0.1:${port}`;
  let previewServer: ReturnType<typeof spawn> | undefined;
  const catalogPort = await availablePort();
  const catalogUrl = `http://127.0.0.1:${catalogPort}`;
  const catalogServer = createServer(async (request, response) => {
    const requestPath = decodeURIComponent(new URL(request.url ?? '/', catalogUrl).pathname);
    const filePath = path.resolve(catalogOutputDirectory, `.${requestPath}`);
    if (!filePath.startsWith(`${catalogOutputDirectory}${path.sep}`)) {
      response.writeHead(404).end();
      return;
    }
    try {
      const contents = await readFile(filePath);
      const contentType = filePath.endsWith('.html')
        ? 'text/html'
        : filePath.endsWith('.js') ? 'text/javascript'
          : filePath.endsWith('.css') ? 'text/css'
            : 'application/octet-stream';
      response.writeHead(200, { 'content-type': contentType }).end(contents);
    } catch {
      response.writeHead(404).end();
    }
  });
  let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;

  try {
    await run(process.execPath, [
      viteCli,
      'build',
      '--mode',
      'pages',
      '--outDir',
      outputDirectory,
      '--emptyOutDir'
    ], {
      cwd: previewDirectory,
      env: {
        ...process.env,
        VITE_PREVIEW_ACCESS_READY: 'true',
        VITE_TEND_SUPABASE_URL: 'https://synthetic-test.supabase.co',
        VITE_TEND_SUPABASE_PUBLISHABLE_KEY: 'synthetic-browser-test-key'
      }
    });

    previewServer = spawn(process.execPath, [
      viteCli,
      'preview',
      '--mode',
      'pages',
      '--outDir',
      outputDirectory,
      '--host',
      '127.0.0.1',
      '--port',
      String(port),
      '--strictPort'
    ], { cwd: previewDirectory, stdio: 'inherit' });
    await waitForPreview(`${baseUrl}/app-preview.html`, previewServer);
    browser = await chromium.launch({ headless: true });
    await verifyCanonicalPrayerFreshDeviceRoundTrip(browser);
    await verifyClassicSparkPalette(browser);
    await run(process.execPath, [
      viteCli,
      'build',
      '--outDir',
      catalogOutputDirectory,
      '--emptyOutDir'
    ], { cwd: previewDirectory, env: process.env });
    await new Promise<void>((resolve, reject) => {
      catalogServer.once('error', reject);
      catalogServer.listen(catalogPort, '127.0.0.1', resolve);
    });

    const dashboardPrayerFixture = createSamplePreviewData();
    const dashboardPrayerNow = new Date().toISOString();
    dashboardPrayerFixture.savedRhythms = [{
      id: 'sample-pray-together',
      title: 'Pray together',
      description: 'A synthetic saved Rhythm for account-facing layout coverage.',
      cadence: 'Daily',
      timeLabel: 'Morning',
      personIds: ['sample-person-avery'],
      categoryIds: ['faith']
    }];
    dashboardPrayerFixture.prayerRequests = [{
      id: 'browser-no-person-prayer-request',
      personId: null,
      sharedWith: [],
      title: 'Account-level no-person Prayer',
      details: 'Synthetic account-level request for All items browser coverage.',
      status: 'active',
      createdAt: new Date(Date.parse(dashboardPrayerNow) - 86_400_000).toISOString(),
      updatedAt: dashboardPrayerNow,
      prayerLogs: []
    }, {
      id: 'browser-active-prayer-request',
      personId: 'sample-person-avery',
      sharedWith: ['sample-person-morgan'],
      title: 'Synthetic responsive Prayer request',
      details: 'Synthetic account request used to verify the rendered active-prayer dialog.',
      status: 'active',
      createdAt: new Date(Date.parse(dashboardPrayerNow) - 86_400_000).toISOString(),
      updatedAt: dashboardPrayerNow,
      prayerLogs: []
    }];
    const dashboardPrayerEnvelope = createPreviewEnvelope(dashboardPrayerFixture);
    const dashboardPrayerKey = `${PREVIEW_ACCOUNT_STORAGE_PREFIX}:c0000000-0000-4000-8000-000000000003`;
    const dashboardPrayerValue = JSON.stringify(dashboardPrayerEnvelope);
    const aheadFixture = structuredClone(dashboardPrayerFixture);
    const aheadToday = '2026-12-07';
    const aheadStart = addCalendarDays(aheadToday, -30);
    const aheadTimeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
    const aheadDueDate = addCalendarDays(aheadToday, 14);
    const aheadSchedule: RhythmSchedule = {
      frequency: 'monthly',
      pattern: { kind: 'dayOfMonth', day: Number(aheadDueDate.slice(8, 10)) }
    };
    const aheadCategoryIds: CategoryId[] = ['faith'];
    const aheadCategoryIdsWithMarriage: CategoryId[] = ['faith', 'marriage'];
    aheadFixture.textSize = 'large';
    const planningRhythmId = 'user-rhythm-60000000-0000-4000-8000-000000000111';
    const longPlanningRhythm = {
      ...aheadFixture.savedRhythms[0]!,
      id: planningRhythmId,
      title: 'Double Date with Hannah & Lucas, planning the weekend together',
      cadence: 'Monthly',
      schedule: aheadSchedule,
      timeOfDay: 'morning' as const,
      personIds: ['sample-person-avery', 'sample-person-morgan', 'sample-person-jordan'],
      categoryIds: aheadCategoryIdsWithMarriage,
      primaryFoundationId: 'faith-scripture',
      priority: {
        startDate: aheadDueDate,
        endDateExclusive: addCalendarDays(aheadDueDate, 7)
      },
      planningLeadTime: 'same-day' as const,
      createdLocalDate: aheadStart,
      createdTimeZone: aheadTimeZone,
      scoring: {
        trackingStartDate: aheadStart,
        timeZone: aheadTimeZone,
        scheduleHistory: [
          createRhythmSeason(planningRhythmId, aheadStart, aheadSchedule, 'morning')
        ]
      }
    };
    const dateNightRhythm = {
      ...longPlanningRhythm,
      id: 'user-rhythm-60000000-0000-4000-8000-000000000113',
      title: 'Date Night',
      personIds: ['sample-person-avery', 'sample-person-morgan'],
      categoryIds: ['marriage' as CategoryId]
    };
    const bedtimePrayerRhythm = {
      ...longPlanningRhythm,
      id: 'user-rhythm-60000000-0000-4000-8000-000000000114',
      title: 'Bedtime Prayer + Chat',
      personIds: ['sample-person-avery'],
      categoryIds: aheadCategoryIds
    };
    const dailyRhythmId = 'user-rhythm-60000000-0000-4000-8000-000000000112';
    const dailyRoutine = {
      ...longPlanningRhythm,
      id: dailyRhythmId,
      title: 'A compact daily routine for responsive layout',
      cadence: 'Daily',
      schedule: { frequency: 'daily' as const },
      scoring: {
        trackingStartDate: aheadStart,
        timeZone: aheadTimeZone,
        scheduleHistory: [
          createRhythmSeason(dailyRhythmId, aheadStart, { frequency: 'daily' }, 'morning')
        ]
      }
    };
    aheadFixture.savedRhythms = [longPlanningRhythm, dateNightRhythm, bedtimePrayerRhythm, dailyRoutine];
    aheadFixture.rhythmHistoryIds = [planningRhythmId, dateNightRhythm.id, bedtimePrayerRhythm.id, dailyRhythmId];
    aheadFixture.prayerRequests = aheadFixture.prayerRequests.map(request =>
      request.id === 'browser-active-prayer-request'
        ? {
            ...request,
            title: 'Bedtime Prayer',
            createdAt: new Date(`${aheadStart}T12:00:00.000Z`).toISOString(),
            schedule: { frequency: 'daily' as const },
            timeOfDay: 'evening' as const
          }
        : request
    );
    await verifyAheadResponsiveLayout(browser, baseUrl, aheadFixture, dashboardPrayerKey, aheadToday);

    const reviewFixture = structuredClone(dashboardPrayerFixture);
    const reviewToday = localDateString(new Date());
    const reviewStart = addCalendarDays(reviewToday, -30);
    const reviewTimeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
    const reviewDailyId = 'user-rhythm-60000000-0000-4000-8000-000000000101';
    const reviewMonthlyId = 'user-rhythm-60000000-0000-4000-8000-000000000102';
    const reviewDailySchedule: RhythmSchedule = { frequency: 'daily' };
    const reviewMonthlySchedule: RhythmSchedule = {
      frequency: 'monthly',
      pattern: { kind: 'dayOfMonth', day: Number(addCalendarDays(reviewToday, 14).slice(8, 10)) }
    };
    const reviewRhythm = (
      id: string,
      title: string,
      schedule: RhythmSchedule,
      categoryIds: CategoryId[],
      primaryFoundationId: string
    ) => ({
      id,
      title,
      automation: 'manual' as const,
      status: 'Not confirmed' as const,
      cadence: schedule.frequency === 'daily' ? 'Daily' : 'Monthly',
      timeLabel: 'Morning' as const,
      timeOfDay: 'morning' as const,
      personIds: [],
      categoryIds,
      schedule,
      primaryFoundationId,
      secondaryFoundationIds: [],
      createdLocalDate: reviewStart,
      createdTimeZone: reviewTimeZone,
      planningLeadTime: '1-week' as const,
      scoring: {
        trackingStartDate: reviewStart,
        timeZone: reviewTimeZone,
        scheduleHistory: [createRhythmSeason(id, reviewStart, schedule, 'morning')]
      }
    });
    reviewFixture.textSize = 'large';
    reviewFixture.surveyTab = 'review';
    reviewFixture.savedRhythms = [
      reviewRhythm(
        reviewDailyId,
        'Daily Review Rhythm',
        reviewDailySchedule,
        ['faith'],
        'faith-scripture'
      ),
      reviewRhythm(
        reviewMonthlyId,
        'A deliberately long monthly Review Rhythm name that wraps',
        reviewMonthlySchedule,
        ['parenting'],
        'parenting-guidance-equipping'
      )
    ];
    reviewFixture.rhythmHistoryIds = [reviewDailyId, reviewMonthlyId];
    const reviewCompletionDate = addCalendarDays(reviewToday, -1);
    const reviewCompletionInstant = localDateTimeInZone(
      reviewCompletionDate,
      '09:00',
      reviewTimeZone
    ).toISOString();
    reviewFixture.datedRhythmCompletions = [{
      id: 'browser-survey-review-completion',
      rhythmId: reviewDailyId,
      effectiveDate: reviewCompletionDate,
      localTime: '09:00',
      timeZone: reviewTimeZone,
      completedAt: reviewCompletionInstant,
      recordedAt: reviewCompletionInstant
    }];
    reviewFixture.completedRhythmIds = [reviewDailyId];
    const reviewPreview = JSON.stringify(createPreviewEnvelope(reviewFixture));
    const reviewValidation = parsePreviewBackup(reviewPreview, reviewToday);
    if (!reviewValidation.valid) throw new Error(reviewValidation.message);
    await verifySurveyReviewResponsiveLayout(browser, baseUrl, reviewFixture, dashboardPrayerKey);
    await verifyScoringFeedbackResponsiveLayout(browser, baseUrl);

    const seasonImpactFixture = createSamplePreviewData();
    const seasonImpactRhythmId = 'user-rhythm-60000000-0000-4000-8000-000000000003';
    const today = localDateString(new Date());
    const firstSeasonStart = addCalendarDays(today, -90);
    const middleSeasonStart = addCalendarDays(today, -60);
    const currentSeasonStart = addCalendarDays(today, -30);
    const weekdays = [0, 1, 2, 3, 4, 5, 6] as const;
    const reviewSchedule: RhythmSchedule = {
      frequency: 'weekly',
      weekdays: [weekdays[new Date().getDay()]!]
    };
    seasonImpactFixture.todayView = 'all-today';
    seasonImpactFixture.savedRhythms = [{
      id: seasonImpactRhythmId,
      title: 'Responsive season review',
      description: 'Synthetic account Rhythm for impact layout checks.',
      cadence: 'Monday, Wednesday, Friday',
      timeLabel: 'Morning',
      timeOfDay: 'morning',
      personIds: [],
      categoryIds: [],
      schedule: reviewSchedule,
      scoring: {
        trackingStartDate: firstSeasonStart,
        timeZone: 'UTC',
        scheduleHistory: [
          {
            ...createRhythmSeason(seasonImpactRhythmId, firstSeasonStart, reviewSchedule, 'morning', 'browser-season-first'),
            name: 'First Season'
          },
          {
            ...createRhythmSeason(seasonImpactRhythmId, middleSeasonStart, reviewSchedule, 'morning', 'browser-season-middle'),
            name: 'Middle Season'
          },
          {
            ...createRhythmSeason(seasonImpactRhythmId, currentSeasonStart, reviewSchedule, 'morning', 'browser-season-current'),
            name: 'Current Season'
          }
        ]
      },
      createdLocalDate: firstSeasonStart,
      createdTimeZone: 'UTC'
    }];
    seasonImpactFixture.rhythmHistoryIds.push(seasonImpactRhythmId);
    const loggedDate = addCalendarDays(middleSeasonStart, 2);
    const completedAt = `${loggedDate}T08:00:00.000Z`;
    seasonImpactFixture.datedRhythmCompletions = [{
      id: 'browser-season-impact-log',
      rhythmId: seasonImpactRhythmId,
      effectiveDate: loggedDate,
      localTime: '08:00',
      timeZone: 'UTC',
      completedAt,
      recordedAt: new Date(Date.parse(completedAt) + 1_000).toISOString(),
      memory: 'Synthetic impact layout log'
    }];
    await verifySeasonImpactResponsiveLayout(browser, baseUrl, seasonImpactFixture, dashboardPrayerKey);

    for (const identity of ['signed-out', 'dashboard'] as const) {
      const context = await browser.newContext({
        viewport: { width: 1280, height: 900 },
        hasTouch: identity === 'dashboard'
      });
      await context.addInitScript(({
        initialIdentity,
        prayerKey,
        prayerValue
      }: {
        initialIdentity: string;
        prayerKey: string;
        prayerValue: string;
      }) => {
        const session = initialIdentity === 'dashboard'
          ? { user: { id: 'c0000000-0000-4000-8000-000000000003', email: 'browser-test@example.test' } }
          : null;
        if (initialIdentity === 'dashboard') {
          window.localStorage.setItem(prayerKey, prayerValue);
        }
        Object.assign(window, {
          supabase: {
            createClient: () => ({
              auth: {
                onAuthStateChange(callback: (event: string, value: typeof session) => void) {
                  callback('INITIAL_SESSION', session);
                  return { data: { subscription: { unsubscribe() {} } } };
                },
                async signInWithPassword() { return { error: null, data: { session } }; },
                async resetPasswordForEmail() { return { error: null }; },
                async updateUser() { return { error: null }; },
                async signOut() { return { error: null }; }
              }
            })
          }
        });
      }, {
        initialIdentity: identity,
        prayerKey: dashboardPrayerKey,
        prayerValue: dashboardPrayerValue
      });

      const page = await context.newPage();
      const classicCssRequests: string[] = [];
      const tokenStylesheetResponses: number[] = [];
      page.on('response', response => {
        if (new URL(response.url()).pathname === '/brand/tend-tokens.css') {
          tokenStylesheetResponses.push(response.status());
        }
      });
      await page.route('**/tend.css', async route => {
        classicCssRequests.push(route.request().url());
        await route.abort();
      });
      await page.route('https://cdn.jsdelivr.net/**', route => route.abort());
      await page.route('https://fonts.googleapis.com/**', route => route.abort());
      await page.route('https://fonts.gstatic.com/**', route => route.abort());
      await page.goto(`${baseUrl}/app-preview.html?identity=${identity}`);
      await page.waitForFunction(() =>
        getComputedStyle(document.documentElement)
          .getPropertyValue('--tend-tool-zone-background').trim() === '#EEF2F7'
      );
      assert.deepEqual(tokenStylesheetResponses, [200],
        'The production artifact must load the shared ToolZone token stylesheet.');

      if (identity === 'signed-out') {
        await page.getByRole('heading', { name: 'Sign in with Tend' }).waitFor();
        await page.setViewportSize({ width: 375, height: 812 });
        await page.getByRole('button', { name: 'Sign in' }).waitFor({ state: 'visible' });
        await page.getByRole('button', { name: 'Sign up' }).waitFor({ state: 'visible' });
        await page.getByRole('button', { name: 'Forgot password?' }).waitFor({ state: 'visible' });
        await page.getByText(/^Build /).waitFor({ state: 'visible' });

        const verifyCompactAuthCard = async () => {
          const layout = await page.evaluate(() => {
            const card = document.querySelector('.preview-login__card');
            const buildLabel = card?.querySelector('.preview-login__build');
            if (!card || !buildLabel) {
              throw new Error('The authentication card or build label is missing.');
            }
            const cardStyle = getComputedStyle(card);
            return {
              classicFooterPresent: Boolean(card.querySelector('.preview-login__classic')),
              bottomGap: card.getBoundingClientRect().bottom - buildLabel.getBoundingClientRect().bottom,
              expectedBottomGap: Number.parseFloat(cardStyle.paddingBottom)
                + Number.parseFloat(cardStyle.borderBottomWidth)
            };
          });
          assert.equal(layout.classicFooterPresent, false);
          assert.ok(Math.abs(layout.bottomGap - layout.expectedBottomGap) < 1,
            'The build label should be the last auth-card content, without leftover footer spacing.');
        };

        const styles = await page.evaluate(() => {
          const body = getComputedStyle(document.body);
          const heading = document.querySelector('.preview-login__card h1');
          const button = document.querySelector('.preview-login__form button[type="submit"]');
          if (!heading || !button) {
            throw new Error('Sign-in view is missing expected elements.');
          }
          return {
            bodyBackground: body.backgroundColor,
            bodyFontFamily: body.fontFamily,
            bodyLineHeight: body.lineHeight,
            headingLetterSpacing: getComputedStyle(heading).letterSpacing,
            buttonCursor: getComputedStyle(button).cursor
          };
        });
        assert.equal(styles.bodyBackground, 'rgb(247, 249, 247)');
        assert.match(styles.bodyFontFamily, /Inter/);
        assert.notEqual(styles.bodyLineHeight, 'normal');
        assert.notEqual(styles.headingLetterSpacing, 'normal');
        assert.equal(styles.buttonCursor, 'pointer');
        await verifyCompactAuthCard();

        await page.getByRole('button', { name: 'Sign up' }).click();
        await page.getByRole('heading', { name: 'Create your Tend account' }).waitFor();
        await page.getByRole('button', { name: 'Create account' }).waitFor({ state: 'visible' });
        await page.getByText(/^Build /).waitFor({ state: 'visible' });
        await verifyCompactAuthCard();

        await page.getByRole('button', { name: 'Back to sign in' }).click();
        await page.getByRole('heading', { name: 'Sign in with Tend' }).waitFor();
        await page.getByRole('button', { name: 'Forgot password?' }).click();
        await page.getByRole('heading', { name: 'Reset your password' }).waitFor();
        await page.getByRole('button', { name: 'Send reset link' }).waitFor({ state: 'visible' });
        await page.getByText(/^Build /).waitFor({ state: 'visible' });
        await verifyCompactAuthCard();
      } else {
        await page.locator('.home-dashboard').waitFor();
        await page.setViewportSize({ width: 375, height: 812 });
        const initialTextSize = await page.locator('.app-head-settings-trigger').getAttribute('data-text-size');
        if (initialTextSize !== 'small' && initialTextSize !== 'medium' && initialTextSize !== 'large') {
          throw new Error('The preview has no recognized text-size preference.');
        }
        await verifyHeaderSettingsMenuLayout(page);

        await page.getByRole('button', { name: 'Health & Fitness' }).click();
        await page.getByRole('tab', { name: 'Foundations' }).click();
        await page.getByRole('button', { name: /Open Strength foundation details/ }).click();
        await page.getByRole('region', { name: 'Body insights' }).waitFor({ state: 'visible' });
        await verifyStrengthReviewResponsiveLayout(page);
        await verifyFitnessSessionResumeBannerLayout(page, '.strength-page');
        await verifyToolZoneResponsiveLayout(page, 'Body insights');
        await verifyBodyToolPalette(page, {
          settingsButtonName: 'Strength settings',
          settingsDialogName: 'Strength settings',
          settingsCloseName: 'Close Strength settings',
          mapName: 'Front muscle training status map'
        });
        await page.getByRole('tab', { name: 'Workouts' }).click();
        await verifyFitnessLogDialogLayout(page, {
          dialogName: 'Log workout',
          closeButtonName: 'Close workout log',
          dateLabel: 'Workout date',
          saveLabel: 'Save workout',
          hasMinutes: false
        });
        await page.getByRole('tab', { name: 'Insights' }).click();

        await page.getByRole('button', { name: 'All Foundations' }).click();
        await page.getByRole('button', { name: /Open Flexibility foundation details/ }).click();
        await page.getByRole('region', { name: 'Body insights' }).waitFor({ state: 'visible' });
        await verifyFitnessSessionResumeBannerLayout(page, '.flexibility-view');
        await verifyToolZoneResponsiveLayout(page, 'Body insights');
        await verifyBodyToolPalette(page, {
          settingsButtonName: 'Stretch interval settings',
          settingsDialogName: 'Stretch intervals',
          settingsCloseName: 'Close stretch intervals',
          mapName: 'Front Stretch schedule stretching map'
        });
        await page.getByRole('tab', { name: 'Routines' }).click();
        await verifyFitnessLogDialogLayout(page, {
          dialogName: 'Log a stretch',
          closeButtonName: 'Close stretch session',
          dateLabel: 'Date',
          saveLabel: 'Save stretch',
          hasMinutes: true,
          optionLabels: [
            'Hamstrings', 'Calves', 'Glutes', 'Abs', 'Hip flexors',
            'Quads', 'Chest', 'Shoulders', 'Back', 'Neck'
          ]
        });
        await page.getByRole('tab', { name: 'Insights' }).click();

        await page.getByRole('button', { name: 'All Foundations' }).click();
        await page.getByRole('button', { name: 'Home' }).click();
        await page.getByRole('button', { name: 'Finances' }).click();
        await page.getByRole('tab', { name: 'Goals' }).click();
        await page.getByRole('region', { name: 'Progress tracker' }).waitFor({ state: 'visible' });
        await verifyToolZoneResponsiveLayout(page, 'Progress tracker');
        await page.getByRole('button', { name: 'Home' }).click();
        await setPreviewTextSize(page, initialTextSize);

        await page.route('https://geocoding-api.open-meteo.com/**', route => route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            results: [{
              id: 1,
              name: 'Springfield',
              admin1: 'Oregon',
              country: 'United States',
              country_code: 'US',
              latitude: 44.05,
              longitude: -123.02
            }]
          })
        }));
        await page.route('https://api.open-meteo.com/**', route => {
          const currentTime = new Date();
          currentTime.setUTCMinutes(0, 0, 0);
          const timestamp = currentTime.toISOString().slice(0, 16);
          return route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify({
              timezone: 'GMT',
              utc_offset_seconds: 0,
              current: { time: timestamp, temperature_2m: 42, weather_code: 3, is_day: 1 },
              hourly: {
                time: [timestamp],
                temperature_2m: [42],
                weather_code: [3],
                is_day: [1]
              }
            })
          });
        });
        await page.setViewportSize({ width: 375, height: 812 });
        const styles = await page.evaluate(() => {
          const wrap = document.querySelector<HTMLElement>('.wrap');
          const header = document.querySelector<HTMLElement>('.apphead');
          const search = document.querySelector<HTMLElement>('.utility-search');
          const card = document.querySelector<HTMLElement>('.overall-card');
          const section = document.querySelector<HTMLElement>('.today-prayer-section');
          const module = document.querySelector<HTMLElement>('.today-prayer-section .prayer-entry-module');
          if (!wrap || !header || !search || !card || !section || !module) {
            throw new Error('Dashboard view is missing expected shell or Prayer module elements.');
          }
          return {
            wrapMaxWidth: getComputedStyle(wrap).maxWidth,
            headerDisplay: getComputedStyle(header).display,
            searchMinWidth: getComputedStyle(search).minWidth,
            cardBackground: getComputedStyle(card).backgroundColor,
            sectionPadding: getComputedStyle(section).padding,
            moduleDisplay: getComputedStyle(module).display,
            moduleColumns: getComputedStyle(module).gridTemplateColumns,
            moduleWidth: module.getBoundingClientRect().width
          };
        });
        assert.equal(styles.wrapMaxWidth, '1100px');
        assert.equal(styles.headerDisplay, 'flex');
        assert.equal(styles.searchMinWidth, '180px');
        assert.notEqual(styles.cardBackground, 'rgba(0, 0, 0, 0)');
        assert.equal(styles.sectionPadding, '0px');
        assert.equal(styles.moduleDisplay, 'grid');
        assert.equal(styles.moduleColumns.trim().split(/\s+/).length, 1);
        assert.ok(styles.moduleWidth > 0);

        await page.getByRole('button', { name: 'Open settings menu' }).click();
        await page.getByRole('button', { name: 'App settings' }).click();
        await page.getByRole('button', { name: /Weather/ }).click();
        await page.getByRole('button', { name: 'Choose city' }).click();
        await page.getByRole('searchbox', { name: 'City or postal code' }).fill('Springfield');
        await page.getByRole('button', { name: 'Search', exact: true }).click();
        const forecastResponse = page.waitForResponse(response =>
          response.url().startsWith('https://api.open-meteo.com/')
        );
        await page.getByRole('button', { name: /Springfield/ }).click();
        await forecastResponse;
        await page.getByRole('button', { name: 'Today', exact: true }).click();
        await page.locator('.today-plan__title-weather').waitFor();

        await page.getByRole('button', { name: 'Open settings menu' }).click();
        await page.getByRole('button', { name: 'App settings' }).click();
        await page.getByRole('button', { name: 'All items' }).click();
        await page.locator('.all-items-page').waitFor();
        await page.setViewportSize({ width: 375, height: 812 });
        const standardRhythmCard = (scope: Locator) => scope
          .locator('.today-rhythm-details-dialog--inline')
          .filter({ has: page.getByRole('heading', { name: 'Pray together' }) });
        const rhythmPresentation = async (card: Locator) => card.evaluate(element => {
          const history = element.querySelector<HTMLElement>('.today-rhythm-details__history-button');
          const tend = element.querySelector<HTMLElement>('.rhythm-card__tend');
          const footer = element.querySelector<HTMLElement>('.today-rhythm-details__footer');
          const title = element.querySelector<HTMLElement>('.today-rhythm-details__title-score-row h3');
          if (!history || !tend || !footer || !title) {
            throw new Error('The shared inline Rhythm card is missing a standard action or footer.');
          }
          const rect = (item: HTMLElement) => {
            const bounds = item.getBoundingClientRect();
            return { width: Math.round(bounds.width), height: Math.round(bounds.height) };
          };
          const style = getComputedStyle(element);
          return {
            background: style.backgroundColor,
            border: style.borderColor,
            borderRadius: style.borderRadius,
            padding: style.padding,
            titleFontSize: getComputedStyle(title).fontSize,
            history: rect(history),
            tend: rect(tend),
            tendBackground: getComputedStyle(tend).backgroundColor,
            footerBorder: getComputedStyle(footer).borderTopColor,
            footerPadding: getComputedStyle(footer).paddingTop,
            peopleBadges: element.querySelectorAll('.today-rhythm-details__association-people').length
          };
        });
        const allItemsRhythm = standardRhythmCard(page.locator('.all-items-page'));
        await allItemsRhythm.waitFor();
        const allItemsPresentation = await rhythmPresentation(allItemsRhythm);

        await page.getByRole('button', { name: 'Today', exact: true }).click();
        await page.getByRole('tab', { name: 'All today' }).click();
        const timeframeDisclosures = page.locator('.today-plan__agenda-rail .today-timeframe-header__disclosure');
        for (let index = 0; index < await timeframeDisclosures.count(); index += 1) {
          const disclosure = timeframeDisclosures.nth(index);
          if (await disclosure.getAttribute('aria-expanded') === 'false') await disclosure.click();
        }
        const homeRhythm = standardRhythmCard(page.locator('.home-dashboard'));
        await homeRhythm.waitFor();
        const homePresentation = await rhythmPresentation(homeRhythm);

        await page.getByRole('button', { name: 'People', exact: true }).click();
        await page.getByRole('button', { name: 'Open profile for Avery Brooks' }).click();
        const personProfile = page.getByRole('main', { name: 'Avery Brooks' });
        await personProfile.getByRole('tab', { name: 'Rhythms' }).click();
        const personRhythm = standardRhythmCard(personProfile);
        await personRhythm.waitFor();
        const personPresentation = await rhythmPresentation(personRhythm);
        assert.deepEqual(homePresentation, allItemsPresentation,
          'All items and Home must render the shared Rhythm card consistently at 375px.');
        assert.deepEqual(personPresentation, allItemsPresentation,
          'All items and People must render the shared Rhythm card consistently at 375px.');

        await personProfile.getByRole('button', { name: /Back to/ }).click();
        await page.getByRole('button', { name: 'Open settings menu' }).click();
        await page.getByRole('button', { name: 'App settings' }).click();
        await page.getByRole('button', { name: 'All items' }).click();
        await page.locator('.all-items-page').waitFor();
        for (const width of [320, 375, 390, 430]) {
          await page.setViewportSize({ width, height: 812 });
          const layout = await page.locator('.all-items-page__filters').evaluate(filters => {
            const rect = filters.getBoundingClientRect();
            return {
              viewportWidth: document.documentElement.clientWidth,
              documentWidth: document.documentElement.scrollWidth,
              filters: { left: rect.left, right: rect.right },
              search: (() => {
                const bounds = document.querySelector('.all-items-page__search')
                  ?.getBoundingClientRect();
                return bounds ? { left: bounds.left, right: bounds.right } : null;
              })(),
              triggers: [...filters.querySelectorAll('.all-items-filter__trigger')].map(trigger => {
                const bounds = trigger.getBoundingClientRect();
                return { left: bounds.left, right: bounds.right };
              })
            };
          });
          assert.equal(layout.viewportWidth, width);
          assert.equal(layout.documentWidth, width, `All items must not overflow horizontally at ${width}px.`);
          assert.ok(layout.filters.left >= 0 && layout.filters.right <= width);
          assert.ok(layout.search && layout.search.left >= 0 && layout.search.right <= width,
            `All items search must fit within ${width}px.`);
          assert.equal(layout.triggers.length, 4);
          assert.ok(layout.triggers.every(bounds => bounds.left >= 0 && bounds.right <= width));
          const timeTrigger = page.getByRole('button', { name: 'Time of day: All times' });
          await timeTrigger.click();
          const menuBounds = await page.locator(
            '.all-items-filter__dropdown--open .all-items-filter__menu'
          ).evaluate(menu => {
            const rect = menu.getBoundingClientRect();
            return { left: rect.left, right: rect.right };
          });
          assert.ok(menuBounds.left >= 0 && menuBounds.right <= width,
            `Open filter dropdown must fit within ${width}px.`);
          await timeTrigger.click();
        }
        await page.getByRole('button', { name: 'Type: All types' }).click();
        await page.getByRole('group', { name: 'Type options' })
          .getByRole('checkbox', { name: 'Prayer requests' }).click();
        await page.getByRole('button', { name: 'Person: All people' }).click();
        await page.getByRole('group', { name: 'Person options' })
          .getByRole('checkbox', { name: 'No person' }).click();
        await page.getByRole('group', { name: 'Person association' }).getByText('No person').waitFor();
        assert.match((await page.getByRole('status').textContent()) ?? '', /1 item/);
        await page.getByRole('button', { name: 'Person: No person' }).click();
        await page.getByRole('button', { name: 'View prayer history for Account-level no-person Prayer' }).click();
        const prayerHistory = page.getByRole('dialog', { name: 'Prayer history' });
        await prayerHistory.getByRole('button', { name: 'Edit prayer request Account-level no-person Prayer' }).click();
        const prayerEditor = page.getByRole('dialog', { name: 'Prayer request details' });
        await prayerEditor.getByLabel('Title').waitFor();
        await prayerEditor.getByRole('button', { name: 'Cancel' }).click();
        await prayerHistory.waitFor({ state: 'visible' });
        await prayerHistory.getByRole('button', { name: 'Close prayer history' }).click();
        await page.getByRole('button', { name: 'Type: Prayer requests' }).waitFor({ state: 'visible' });
        await page.getByRole('button', { name: 'Person: No person' }).waitFor({ state: 'visible' });
        await page.getByRole('button', { name: 'Today', exact: true }).click();
        await page.locator('.home-dashboard').waitFor();

        const expectedSizes = [
          { size: 'small', phoneFontSize: '13px', desktopFontSize: '14px' },
          { size: 'medium', phoneFontSize: '14.625px', desktopFontSize: '15.75px' },
          { size: 'large', phoneFontSize: '16.25px', desktopFontSize: '17.5px' }
        ] as const;

        for (const expected of expectedSizes) {
          await setPreviewTextSize(page, expected.size);
          for (const viewportWidth of [375, 390, 430]) {
            await page.setViewportSize({ width: viewportWidth, height: 844 });
            await page.waitForTimeout(180);
            const phoneStyles = await page.evaluate(() => {
              const headerActions = document.querySelector<HTMLElement>('.mobile-head-actions');
              const appHeader = document.querySelector<HTMLElement>('.apphead');
              const mobileSearch = document.querySelector<HTMLButtonElement>('.mobile-head-search');
              const sizeToggle = document.querySelector<HTMLButtonElement>('.app-head-settings-trigger');
              const brandTagline = document.querySelector<HTMLElement>('.brand-tagline');
              const homeDashboard = document.querySelector<HTMLElement>('.home-dashboard');
              const dashboardGreeting = homeDashboard?.querySelector<HTMLElement>(':scope > .sectiontitle.dashboard-greeting');
              const greetingHeading = dashboardGreeting?.querySelector<HTMLElement>('h2');
              const overallHealthCard = homeDashboard?.querySelector<HTMLElement>(':scope > .overall-card');
              const stickyNav = document.querySelector<HTMLElement>('.sticky-nav');
              const areaNavigation = document.querySelector<HTMLElement>('.nav-row-areas');
              const utilitySearch = document.querySelector<HTMLElement>('.utility-search');
              const menuGrid = document.querySelector<HTMLElement>('.home-dashboard .today-category-menu');
              const firstMenuArea = document.querySelector<HTMLElement>('.home-dashboard .today-category-menu .menu-area');
              const calendarSection = document.querySelector<HTMLElement>('.today-calendar-section');
              const calendarHeadingRow = document.querySelector<HTMLElement>('.calendar-heading-row');
              const calendarHeading = document.querySelector<HTMLElement>('.calendar-heading-row h2');
              const prayerHeading = document.querySelector<HTMLElement>('.today-prayer-section > .sectiontitle h2');
              const todayTitleRow = document.querySelector<HTMLElement>('.today-plan__title-row');
              const todayTitleMain = todayTitleRow?.querySelector<HTMLElement>('.today-plan__title-main');
              const todayHeading = todayTitleMain?.querySelector<HTMLElement>('.today-plan__heading');
              const todayWeather = todayTitleMain?.querySelector<HTMLElement>('.today-plan__title-weather');
              const todayWeatherImage = todayWeather?.querySelector<HTMLElement>('[role="img"]');
              const todayWeatherCompact = todayWeather?.querySelector<HTMLElement>('.today-weather--compact');
              const todayWeatherIcon = todayWeatherCompact?.querySelector<SVGSVGElement>('svg');
              const todayProgress = todayTitleRow?.querySelector<HTMLElement>('.today-plan__title-progress');
              const timeframeWeather = document.querySelector<HTMLElement>('.today-timeframe-header .today-plan__weather');
              let calendarRange = document.querySelector<HTMLElement>('.calendar-range-control');
              let calendarRangeLabel = document.querySelector<HTMLElement>('.calendar-range-label');
              const currentTool = document.querySelector<HTMLButtonElement>('.utility-primary-button[aria-current="page"]');
              if (!calendarRange && calendarHeadingRow) {
                calendarRange = document.createElement('div');
                calendarRange.className = 'calendar-range-control';
                calendarRange.setAttribute('role', 'group');
                calendarRange.setAttribute('aria-label', 'Synthetic Calendar date range');
                for (const [label, dotMarkup] of [
                  ['Today', '<circle class="calendar-range-icon__dot calendar-range-icon__dot--today" cx="12" cy="15.75" r="3"></circle>'],
                  ['Week', [5.8, 7.87, 9.93, 12, 14.07, 16.13, 18.2].map(x => `<circle class="calendar-range-icon__dot" cx="${x}" cy="15.75" r="1.05"></circle>`).join('')],
                  ['Month', [7.1, 10.37, 13.63, 16.9].flatMap(x => [13, 16.25, 19.5].map(y => `<circle class="calendar-range-icon__dot" cx="${x}" cy="${y}" r="1.05"></circle>`)).join('')]
                ] as const) {
                  const button = document.createElement('button');
                  button.type = 'button';
                  button.className = 'calendar-range-control__button';
                  button.setAttribute('aria-label', label);
                  button.setAttribute('aria-pressed', String(label === 'Today'));
                  button.title = label;
                  button.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3.5" y="5.5" width="17" height="16" rx="2.5"></rect><path d="M8 3.75v3.5M16 3.75v3.5M3.75 10.25h16.5"></path>${dotMarkup}</svg>`;
                  calendarRange.append(button);
                }
                calendarHeadingRow.append(calendarRange);
              }
              if (!calendarRangeLabel && calendarSection) {
                calendarRangeLabel = document.createElement('p');
                calendarRangeLabel.className = 'calendar-range-label';
                calendarRangeLabel.textContent = 'Synthetic week range';
                calendarSection.querySelector('.calendar-section-title')?.append(calendarRangeLabel);
              }
              if (!headerActions || !appHeader || !mobileSearch || !sizeToggle || !brandTagline
                || !homeDashboard || !dashboardGreeting || !greetingHeading || !overallHealthCard || !stickyNav
                || !areaNavigation || !utilitySearch || !menuGrid || !firstMenuArea || !currentTool
                || !calendarSection || !calendarHeadingRow || !calendarHeading || !prayerHeading
                || !calendarRange || !calendarRangeLabel || !todayTitleRow || !todayTitleMain
                || !todayHeading || !todayWeather || !todayWeatherImage || !todayWeatherCompact
                || !todayWeatherIcon || !todayProgress) {
                throw new Error('Dashboard is missing an expected mobile shell or Health category element.');
              }
              if (dashboardGreeting.nextElementSibling !== overallHealthCard) {
                throw new Error('Overall Health must follow the plain greeting in normal page flow.');
              }
              const searchStyle = getComputedStyle(mobileSearch);
              const toggleStyle = getComputedStyle(sizeToggle);
              const toolStyle = getComputedStyle(currentTool);
              const appHeaderRect = appHeader.getBoundingClientRect();
              const homeRect = homeDashboard.getBoundingClientRect();
              const greetingRect = dashboardGreeting.getBoundingClientRect();
              const headingStyle = getComputedStyle(greetingHeading);
              const greetingStyle = getComputedStyle(dashboardGreeting);
              const healthCardRect = overallHealthCard.getBoundingClientRect();
              const healthCardStyle = getComputedStyle(overallHealthCard);
              const pageStyle = getComputedStyle(document.body);
              const gridStyle = getComputedStyle(menuGrid);
              const gridRect = menuGrid.getBoundingClientRect();
              const areaRect = firstMenuArea.getBoundingClientRect();
              const titleMainRect = todayTitleMain.getBoundingClientRect();
              const weatherRect = todayWeather.getBoundingClientRect();
              const compactWeatherRect = todayWeatherCompact.getBoundingClientRect();
              const weatherIconRect = todayWeatherIcon.getBoundingClientRect();
              const temperature = todayWeatherCompact.querySelector<HTMLElement>('.today-weather__reading strong');
              if (!temperature) throw new Error('Compact weather is missing its temperature.');
              const temperatureRect = temperature.getBoundingClientRect();
              const progressRect = todayProgress.getBoundingClientRect();
              const titleMainStyle = getComputedStyle(todayTitleMain);
              const weatherStyle = getComputedStyle(todayWeather);
              const compactWeatherStyle = getComputedStyle(todayWeatherCompact);
              const weatherIconStyle = getComputedStyle(todayWeatherIcon);
              const condition = todayWeather.querySelector<HTMLElement>('.today-weather__reading > span');
              const navRect = stickyNav.getBoundingClientRect();
              const calendarHeadingRect = calendarHeading.getBoundingClientRect();
              const calendarHeadingStyle = getComputedStyle(calendarHeading);
              const prayerHeadingStyle = getComputedStyle(prayerHeading);
              const calendarRangeRect = calendarRange.getBoundingClientRect();
              const calendarButtons = [...calendarRange.querySelectorAll<HTMLButtonElement>('button')];
              const calendarIcons = calendarButtons.map(button => button.querySelector<SVGSVGElement>('svg'));
              const calendarContent = document.querySelector<HTMLElement>('.calendar-agenda-content');
              if (!calendarContent) throw new Error('Calendar content is missing.');
              const placeholder = document.createElement('div');
              placeholder.className = 'calendar-event calendar-event--status calendar-event--loading';
              placeholder.setAttribute('role', 'status');
              placeholder.setAttribute('aria-live', 'polite');
              const placeholderTile = document.createElement('span');
              placeholderTile.className = 'calendar-event__date-tile calendar-event__date-tile--status';
              placeholderTile.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3.5" y="5.5" width="17" height="16" rx="2.5"></rect><path d="M8 3.75v3.5M16 3.75v3.5M3.75 10.25h16.5"></path></svg>';
              const placeholderDetails = document.createElement('span');
              placeholderDetails.className = 'calendar-event__details';
              const placeholderTitle = document.createElement('span');
              placeholderTitle.className = 'calendar-event__loading-label';
              placeholderTitle.textContent = 'Loading events…';
              placeholderDetails.append(placeholderTitle);
              placeholder.append(placeholderTile, placeholderDetails);
              calendarContent.append(placeholder);
              const placeholderRect = placeholder.getBoundingClientRect();
              const placeholderStyle = getComputedStyle(placeholder);
              const placeholderTileStyle = getComputedStyle(placeholderTile);
              const longPlaceholder = placeholder.cloneNode(true) as HTMLElement;
              longPlaceholder.querySelector('.calendar-event__loading-label')!.textContent =
                'Calendar events could not be loaded. The browser could not connect to the Calendar reader. Code: reader-network-failed. Retry.';
              calendarContent.append(longPlaceholder);
              const longPlaceholderHeight = longPlaceholder.getBoundingClientRect().height;
              const tileRect = placeholderTile.getBoundingClientRect();
              const iconRect = placeholderTile.querySelector('svg')!.getBoundingClientRect();
              const loadingLabelStyle = getComputedStyle(placeholderTitle);
              const loadingLabelRect = placeholderTitle.getBoundingClientRect();
              const placeholderMetrics = {
                width: placeholderRect.width,
                sectionWidth: calendarContent.getBoundingClientRect().width,
                renderedHeight: placeholderRect.height,
                minHeight: placeholderStyle.minHeight,
                longTextHeight: longPlaceholderHeight,
                overflow: placeholderStyle.overflow,
                border: placeholderStyle.borderTopWidth,
                radius: placeholderStyle.borderTopLeftRadius,
                padding: placeholderStyle.padding,
                tileWidth: placeholderTile.getBoundingClientRect().width,
                tileHeight: tileRect.height,
                tileGridRows: placeholderTileStyle.gridTemplateRows,
                tileAlignSelf: placeholderTileStyle.alignSelf,
                tileJustifySelf: placeholderTileStyle.justifySelf,
                iconCenterOffsetX: iconRect.left + iconRect.width / 2 - (tileRect.left + tileRect.width / 2),
                iconCenterOffsetY: iconRect.top + iconRect.height / 2 - (tileRect.top + tileRect.height / 2),
                labelCenterOffsetY: loadingLabelRect.top + loadingLabelRect.height / 2 - (tileRect.top + tileRect.height / 2),
                labelFontSize: loadingLabelStyle.fontSize,
                labelFontWeight: loadingLabelStyle.fontWeight,
                labelColor: loadingLabelStyle.color,
                titleScrollHeight: placeholderTitle.scrollHeight,
                titleClientHeight: placeholderTitle.clientHeight,
                tileAlignment: placeholderStyle.gridTemplateAreas,
                tileColor: placeholderTileStyle.color,
                liveRole: placeholder.getAttribute('role'),
                livePoliteness: placeholder.getAttribute('aria-live'),
                textScale: Number.parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--app-text-scale'))
              };
              placeholder.remove();
              longPlaceholder.remove();
              return {
                viewportWidth: document.documentElement.clientWidth,
                documentWidth: document.documentElement.scrollWidth,
                homeLayout: {
                  heroAbsent: document.querySelector('.today-dawn-hero') === null,
                  supportingSentenceAbsent: dashboardGreeting.querySelector('.dashboard-greeting__subline') === null,
                  left: homeRect.left,
                  right: homeRect.right,
                  greetingLeft: greetingRect.left,
                  greetingRight: greetingRect.right,
                  greetingText: greetingHeading.textContent?.trim() ?? '',
                  greetingTopGap: greetingRect.top - appHeaderRect.bottom,
                  greetingMargin: greetingStyle.margin,
                  greetingPadding: greetingStyle.padding,
                  headingFontWeight: headingStyle.fontWeight,
                  headingHorizontalOverflow: greetingHeading.scrollWidth - greetingHeading.clientWidth,
                  headingVerticalOverflow: greetingHeading.scrollHeight - greetingHeading.clientHeight,
                  cardTopGap: healthCardRect.top - greetingRect.bottom,
                  cardPadding: healthCardStyle.padding,
                  cardRadius: [
                    healthCardStyle.borderTopLeftRadius,
                    healthCardStyle.borderTopRightRadius,
                    healthCardStyle.borderBottomRightRadius,
                    healthCardStyle.borderBottomLeftRadius
                  ],
                  cardBackground: healthCardStyle.backgroundColor,
                  cardBackdropFilter: healthCardStyle.backdropFilter,
                  scoreMeter: overallHealthCard.querySelector('[role="meter"]') !== null,
                  pageBackground: pageStyle.backgroundColor,
                  pageBackgroundImage: pageStyle.backgroundImage,
                  mainBackgroundImage: getComputedStyle(homeDashboard).backgroundImage,
                  categoryMenuContained: overallHealthCard.contains(menuGrid),
                  separateCategoryShellAbsent: document.querySelector('.today-category-menu-shell') === null
                },
                brandTagline: {
                  whiteSpace: getComputedStyle(brandTagline).whiteSpace,
                  height: brandTagline.getBoundingClientRect().height,
                  right: brandTagline.getBoundingClientRect().right,
                  clientWidth: brandTagline.clientWidth,
                  scrollWidth: brandTagline.scrollWidth,
                  textRight: (() => {
                    const textRange = document.createRange();
                    textRange.selectNodeContents(brandTagline);
                    return textRange.getBoundingClientRect().right;
                  })(),
                  actionsLeft: headerActions.getBoundingClientRect().left
                },
                overflowingElements: [...document.querySelectorAll<HTMLElement>('*')]
                  .filter(element => !element.closest('.areanav') && element.getBoundingClientRect().right > document.documentElement.clientWidth + 1)
                  .slice(0, 8)
                  .map(element => ({
                    tag: element.tagName,
                    className: typeof element.className === 'string' ? element.className : '',
                    right: element.getBoundingClientRect().right,
                    width: element.getBoundingClientRect().width
                  })),
                headerActionsDisplay: getComputedStyle(headerActions).display,
                bottomNavigation: {
                  position: getComputedStyle(stickyNav).position,
                  top: navRect.top,
                  bottom: navRect.bottom,
                  paddingBottom: getComputedStyle(stickyNav).paddingBottom
                },
                areaNavigationDisplay: getComputedStyle(areaNavigation).display,
                utilitySearchDisplay: getComputedStyle(utilitySearch).display,
                mobileSearch: {
                  width: searchStyle.width,
                  height: searchStyle.height,
                  borderStyle: searchStyle.borderStyle,
                  borderRadius: searchStyle.borderRadius,
                  background: searchStyle.backgroundColor
                },
                toggle: {
                  textSize: sizeToggle.dataset.textSize,
                  label: sizeToggle.getAttribute('aria-label'),
                  expanded: sizeToggle.getAttribute('aria-expanded'),
                  popup: sizeToggle.getAttribute('aria-haspopup'),
                  width: toggleStyle.width,
                  height: toggleStyle.height,
                  borderStyle: toggleStyle.borderStyle,
                  borderRadius: toggleStyle.borderRadius,
                  background: toggleStyle.backgroundColor,
                  color: toggleStyle.color
                },
                primary: {
                  display: toolStyle.display,
                  current: currentTool.getAttribute('aria-current'),
                  background: toolStyle.backgroundColor,
                  borderStyle: toolStyle.borderStyle,
                  borderRadius: toolStyle.borderRadius,
                  color: toolStyle.color,
                  fontSize: toolStyle.fontSize
                },
                categoryGrid: {
                  display: gridStyle.display,
                  columns: gridStyle.gridTemplateColumns.trim().split(/\s+/).length,
                  width: gridRect.width,
                  itemWidth: areaRect.width,
                  itemCount: menuGrid.querySelectorAll('.menu-area').length
                },
                todayWeather: {
                  heading: todayHeading.textContent?.trim(),
                  accessibleName: todayWeatherImage.getAttribute('aria-label'),
                  conditionClass: condition?.className,
                  weatherCount: document.querySelectorAll('.today-plan__title-weather').length,
                  timeframeWeather: Boolean(timeframeWeather),
                  titleMainDisplay: titleMainStyle.display,
                  titleMainAlignItems: titleMainStyle.alignItems,
                  weatherDisplay: weatherStyle.display,
                  weatherAlignItems: weatherStyle.alignItems,
                  weatherMinHeight: weatherStyle.minHeight,
                  compactWeatherDisplay: compactWeatherStyle.display,
                  compactWeatherAlignItems: compactWeatherStyle.alignItems,
                  weatherIconAlignSelf: weatherIconStyle.alignSelf,
                  compactWeatherHeight: compactWeatherRect.height,
                  iconTemperatureCenterDelta: Math.abs(
                    weatherIconRect.top + weatherIconRect.height / 2
                    - temperatureRect.top - temperatureRect.height / 2
                  ),
                  titleRight: titleMainRect.right,
                  weatherRight: weatherRect.right,
                  progressLeft: progressRect.left,
                  progressRight: progressRect.right,
                  rowRight: todayTitleRow.getBoundingClientRect().right,
                  overlapsProgress: titleMainRect.left < progressRect.right
                    && titleMainRect.right > progressRect.left
                    && titleMainRect.top < progressRect.bottom
                    && titleMainRect.bottom > progressRect.top
                },
                calendarRange: {
                  headingText: calendarHeading.textContent?.trim(),
                  headingFontFamily: calendarHeadingStyle.fontFamily,
                  headingFontSize: calendarHeadingStyle.fontSize,
                  headingFontWeight: calendarHeadingStyle.fontWeight,
                  headingColor: calendarHeadingStyle.color,
                  headingLineHeight: calendarHeadingStyle.lineHeight,
                  prayerHeadingFontFamily: prayerHeadingStyle.fontFamily,
                  prayerHeadingFontSize: prayerHeadingStyle.fontSize,
                  prayerHeadingFontWeight: prayerHeadingStyle.fontWeight,
                  prayerHeadingColor: prayerHeadingStyle.color,
                  prayerHeadingLineHeight: prayerHeadingStyle.lineHeight,
                  headingSectionClass: calendarHeading.closest('.sectiontitle')?.className,
                  buttonNames: calendarButtons.map(button => button.getAttribute('aria-label')),
                  buttonTitles: calendarButtons.map(button => button.title),
                  buttonSizes: calendarButtons.map(button => {
                    const rect = button.getBoundingClientRect();
                    return { width: rect.width, height: rect.height, pressed: button.getAttribute('aria-pressed') };
                  }),
                  icons: calendarIcons.map((icon, index) => {
                    if (!icon) return null;
                    const rect = icon.getBoundingClientRect();
                    return {
                      viewBox: icon.getAttribute('viewBox'),
                      width: rect.width,
                      height: rect.height,
                      stroke: getComputedStyle(icon).stroke,
                      buttonColor: getComputedStyle(calendarButtons[index]!).color,
                      strokeWidth: getComputedStyle(icon).strokeWidth,
                      outline: [...icon.children].slice(0, 2).map(shape => shape.outerHTML),
                      dotCount: icon.querySelectorAll('.calendar-range-icon__dot').length
                    };
                  }),
                  right: calendarRangeRect.right,
                  labelTop: calendarRangeLabel.getBoundingClientRect().top,
                  rowBottom: calendarHeadingRow.getBoundingClientRect().bottom,
                  headingOverlap: calendarHeadingRect.left < calendarRangeRect.right
                    && calendarHeadingRect.right > calendarRangeRect.left
                    && calendarHeadingRect.top < calendarRangeRect.bottom
                    && calendarHeadingRect.bottom > calendarRangeRect.top,
                  sectionRight: calendarSection.getBoundingClientRect().right
                },
                calendarPlaceholder: placeholderMetrics
              };
            });
            assert.equal(phoneStyles.viewportWidth, viewportWidth);
            assert.equal(phoneStyles.documentWidth, viewportWidth, `Phone shell controls must not cause page-level horizontal overflow at ${viewportWidth}px / ${expected.size}: ${JSON.stringify(phoneStyles.overflowingElements)}`);
            assert.equal(phoneStyles.homeLayout.heroAbsent, true);
            assert.equal(phoneStyles.homeLayout.supportingSentenceAbsent, true);
            assert.ok(phoneStyles.homeLayout.left >= 12);
            assert.ok(phoneStyles.homeLayout.right <= viewportWidth - 12);
            assert.equal(phoneStyles.homeLayout.greetingLeft, phoneStyles.homeLayout.left);
            assert.equal(phoneStyles.homeLayout.greetingRight, phoneStyles.homeLayout.right);
            assert.match(phoneStyles.homeLayout.greetingText, /^Good (morning|afternoon|evening)$/);
            assert.ok(phoneStyles.homeLayout.greetingTopGap >= 24);
            assert.equal(phoneStyles.homeLayout.greetingMargin, '32px 0px 12px');
            assert.equal(phoneStyles.homeLayout.greetingPadding, '0px');
            assert.equal(phoneStyles.homeLayout.headingFontWeight, '600');
            assert.ok(phoneStyles.homeLayout.headingHorizontalOverflow <= 1,
              `Greeting must fit the normal page width at ${viewportWidth}px / ${expected.size}.`);
            assert.ok(phoneStyles.homeLayout.headingVerticalOverflow <= 1,
              `Greeting must not be clipped at ${viewportWidth}px / ${expected.size}.`);
            assert.ok(phoneStyles.homeLayout.cardTopGap >= 8 && phoneStyles.homeLayout.cardTopGap <= 16,
              `Overall Health must follow the greeting with normal spacing at ${viewportWidth}px / ${expected.size}.`);
            assert.equal(phoneStyles.homeLayout.cardPadding, '24px');
            assert.deepEqual(phoneStyles.homeLayout.cardRadius, ['20px', '20px', '20px', '20px']);
            assert.equal(phoneStyles.homeLayout.cardBackground, 'rgb(255, 255, 255)');
            assert.equal(phoneStyles.homeLayout.cardBackdropFilter, 'none');
            assert.equal(phoneStyles.homeLayout.scoreMeter, true);
            assert.equal(phoneStyles.homeLayout.pageBackground, 'rgb(247, 249, 247)');
            assert.equal(phoneStyles.homeLayout.pageBackgroundImage, 'none');
            assert.equal(phoneStyles.homeLayout.mainBackgroundImage, 'none');
            assert.equal(phoneStyles.homeLayout.categoryMenuContained, true);
            assert.equal(phoneStyles.homeLayout.separateCategoryShellAbsent, true);
            assert.equal(phoneStyles.brandTagline.whiteSpace, 'nowrap');
            assert.ok(phoneStyles.brandTagline.height < 25);
            assert.ok(phoneStyles.brandTagline.right <= viewportWidth);
            assert.ok(phoneStyles.brandTagline.textRight <= phoneStyles.brandTagline.actionsLeft,
              `The tagline must not overlap mobile actions at ${viewportWidth}px / ${expected.size}: ${JSON.stringify(phoneStyles.brandTagline)}`);
            assert.ok(phoneStyles.brandTagline.textRight <= viewportWidth,
              `The tagline text must remain inside the viewport at ${viewportWidth}px / ${expected.size}.`);
            assert.equal(phoneStyles.headerActionsDisplay, 'flex');
            assert.equal(phoneStyles.bottomNavigation.position, 'fixed');
            assert.equal(phoneStyles.bottomNavigation.bottom, 844);
            assert.ok(Number.parseFloat(phoneStyles.bottomNavigation.paddingBottom) >= 7);
            assert.equal(phoneStyles.areaNavigationDisplay, 'none');
            assert.equal(phoneStyles.utilitySearchDisplay, 'none');
            assert.equal(phoneStyles.mobileSearch.width, '46px');
            assert.equal(phoneStyles.mobileSearch.height, '46px');
            assert.equal(phoneStyles.mobileSearch.borderStyle, 'solid');
            assert.equal(phoneStyles.mobileSearch.borderRadius, '13px');
            assert.equal(phoneStyles.mobileSearch.background, 'rgb(255, 255, 255)');
            assert.equal(phoneStyles.toggle.textSize, expected.size);
            assert.equal(phoneStyles.toggle.label, 'Open settings menu');
            assert.equal(phoneStyles.toggle.expanded, 'false');
            assert.equal(phoneStyles.toggle.popup, 'dialog');
            assert.equal(phoneStyles.toggle.width, '46px');
            assert.equal(phoneStyles.toggle.height, '46px');
            assert.equal(phoneStyles.toggle.borderStyle, 'solid');
            assert.equal(phoneStyles.toggle.borderRadius, '13px');
            assert.equal(phoneStyles.toggle.background, 'rgb(255, 255, 255)');
            assert.equal(phoneStyles.toggle.color, 'rgb(32, 39, 35)');
            assert.equal(phoneStyles.primary.display, 'flex');
            assert.equal(phoneStyles.primary.current, 'page');
            assert.equal(phoneStyles.primary.background, 'rgb(229, 242, 235)');
            assert.equal(phoneStyles.primary.borderStyle, 'solid');
            assert.equal(phoneStyles.primary.borderRadius, '12px');
            assert.equal(phoneStyles.primary.color, 'rgb(36, 107, 82)');
            assert.equal(phoneStyles.primary.fontSize, expected.phoneFontSize);
            assert.equal(phoneStyles.categoryGrid.display, 'grid');
            assert.equal(phoneStyles.categoryGrid.columns, 1, `Health categories must use a readable single column at ${viewportWidth}px / ${expected.size}.`);
            assert.ok(phoneStyles.categoryGrid.itemCount > 0);
            assert.ok(Math.abs(phoneStyles.categoryGrid.itemWidth - phoneStyles.categoryGrid.width) < 1,
              `Health category items must fill the grid at ${viewportWidth}px / ${expected.size}.`);
            assert.equal(phoneStyles.todayWeather.heading, 'Today');
            assert.equal(phoneStyles.todayWeather.accessibleName, 'Current conditions: Cloudy, 42 degrees');
            assert.equal(phoneStyles.todayWeather.conditionClass, 'visually-hidden');
            assert.equal(phoneStyles.todayWeather.weatherCount, 1);
            assert.equal(phoneStyles.todayWeather.timeframeWeather, false);
            assert.equal(phoneStyles.todayWeather.titleMainDisplay, 'flex');
            assert.equal(phoneStyles.todayWeather.titleMainAlignItems, 'baseline');
            assert.equal(phoneStyles.todayWeather.weatherDisplay, 'flex');
            assert.equal(phoneStyles.todayWeather.weatherAlignItems, 'baseline');
            assert.equal(phoneStyles.todayWeather.weatherMinHeight, '28px');
            assert.equal(phoneStyles.todayWeather.compactWeatherDisplay, 'grid');
            assert.equal(phoneStyles.todayWeather.compactWeatherAlignItems, 'baseline');
            assert.equal(phoneStyles.todayWeather.weatherIconAlignSelf, 'center');
            assert.ok(phoneStyles.todayWeather.iconTemperatureCenterDelta <= 1,
              `The weather icon should center against the temperature line at ${viewportWidth}px / ${expected.size}.`);
            assert.ok(phoneStyles.todayWeather.weatherRight <= phoneStyles.todayWeather.progressLeft
              || !phoneStyles.todayWeather.overlapsProgress,
              `Today weather and tended controls must wrap without overlapping at ${viewportWidth}px / ${expected.size}.`);
            assert.ok(phoneStyles.todayWeather.progressRight <= phoneStyles.todayWeather.rowRight + 1,
              `The tended control must remain in the title row at ${viewportWidth}px / ${expected.size}.`);
            assert.deepEqual(phoneStyles.calendarRange.buttonNames, ['Today', 'Week', 'Month']);
            assert.deepEqual(phoneStyles.calendarRange.buttonTitles, ['Today', 'Week', 'Month']);
            assert.equal(phoneStyles.calendarRange.headingText, 'Coming Up');
            assert.equal(phoneStyles.calendarRange.headingSectionClass, 'sectiontitle calendar-section-title');
            assert.equal(phoneStyles.calendarRange.headingFontFamily, phoneStyles.calendarRange.prayerHeadingFontFamily);
            assert.equal(phoneStyles.calendarRange.headingFontSize, phoneStyles.calendarRange.prayerHeadingFontSize);
            assert.equal(phoneStyles.calendarRange.headingFontWeight, phoneStyles.calendarRange.prayerHeadingFontWeight);
            assert.equal(phoneStyles.calendarRange.headingColor, phoneStyles.calendarRange.prayerHeadingColor);
            assert.equal(phoneStyles.calendarRange.headingLineHeight, phoneStyles.calendarRange.prayerHeadingLineHeight);
            assert.deepEqual(phoneStyles.calendarRange.buttonSizes.map(button => [button.width, button.height]), [
              [44, 44],
              [44, 44],
              [44, 44]
            ], `Calendar range targets must remain at least 44px at ${viewportWidth}px / ${expected.size}.`);
            assert.deepEqual(phoneStyles.calendarRange.icons.map(icon => icon && [
              icon.viewBox,
              icon.width,
              icon.height,
              icon.strokeWidth
            ]), [
              ['0 0 24 24', 22, 22, '1.8px'],
              ['0 0 24 24', 22, 22, '1.8px'],
              ['0 0 24 24', 22, 22, '1.8px']
            ]);
            phoneStyles.calendarRange.icons.forEach(icon => {
              assert.equal(icon?.stroke, icon?.buttonColor,
                `Calendar icon strokes must follow currentColor at ${viewportWidth}px / ${expected.size}.`);
            });
            assert.deepEqual(phoneStyles.calendarRange.icons.map(icon => icon?.outline), [
              phoneStyles.calendarRange.icons[0]?.outline,
              phoneStyles.calendarRange.icons[0]?.outline,
              phoneStyles.calendarRange.icons[0]?.outline
            ]);
            assert.deepEqual(phoneStyles.calendarRange.icons.map(icon => icon?.dotCount), [1, 7, 12]);
            assert.equal(phoneStyles.calendarRange.buttonSizes[0]?.pressed, 'true');
            assert.ok(phoneStyles.calendarRange.right <= phoneStyles.calendarRange.sectionRight + 1,
              `Calendar range controls must stay within the section at ${viewportWidth}px / ${expected.size}.`);
            assert.equal(phoneStyles.calendarRange.headingOverlap, false,
              `Calendar range controls must wrap rather than overlap the heading at ${viewportWidth}px / ${expected.size}.`);
            assert.ok(phoneStyles.calendarRange.labelTop >= phoneStyles.calendarRange.rowBottom,
              `Calendar range label must remain laid out at ${viewportWidth}px / ${expected.size}.`);
            assert.equal(phoneStyles.calendarPlaceholder.width, phoneStyles.calendarPlaceholder.sectionWidth);
            assert.equal(phoneStyles.calendarPlaceholder.minHeight, '66px');
            assert.equal(phoneStyles.calendarPlaceholder.overflow, 'visible');
            assert.equal(phoneStyles.calendarPlaceholder.border, '1px');
            assert.equal(phoneStyles.calendarPlaceholder.radius, '12px');
            assert.equal(phoneStyles.calendarPlaceholder.padding, '9px 10px');
            assert.equal(phoneStyles.calendarPlaceholder.tileWidth, 44);
            assert.equal(phoneStyles.calendarPlaceholder.tileHeight, 46);
            assert.equal(phoneStyles.calendarPlaceholder.tileGridRows, '44px');
            assert.equal(phoneStyles.calendarPlaceholder.tileAlignSelf, 'center');
            assert.equal(phoneStyles.calendarPlaceholder.tileJustifySelf, 'center');
            assert.equal(phoneStyles.calendarPlaceholder.tileAlignment, '"date details"');
            assert.ok(Math.abs(phoneStyles.calendarPlaceholder.iconCenterOffsetX) < 0.5);
            assert.ok(Math.abs(phoneStyles.calendarPlaceholder.iconCenterOffsetY) < 0.5);
            assert.ok(Math.abs(phoneStyles.calendarPlaceholder.labelCenterOffsetY) < 0.5,
              `Calendar status text must center with its icon tile at ${viewportWidth}px / ${expected.size}; offset was ${phoneStyles.calendarPlaceholder.labelCenterOffsetY}px.`);
            assert.equal(phoneStyles.calendarPlaceholder.labelFontSize, `${14 * phoneStyles.calendarPlaceholder.textScale}px`);
            assert.equal(phoneStyles.calendarPlaceholder.labelFontWeight, '400');
            assert.equal(phoneStyles.calendarPlaceholder.labelColor, 'rgb(94, 107, 99)');
            assert.equal(phoneStyles.calendarPlaceholder.liveRole, 'status');
            assert.equal(phoneStyles.calendarPlaceholder.livePoliteness, 'polite');
            assert.ok(phoneStyles.calendarPlaceholder.renderedHeight >= 66);
            assert.ok(phoneStyles.calendarPlaceholder.longTextHeight > phoneStyles.calendarPlaceholder.renderedHeight,
              `Calendar status cards must grow for wrapped text at ${viewportWidth}px / ${expected.size}.`);
            assert.ok(phoneStyles.calendarPlaceholder.titleScrollHeight >= phoneStyles.calendarPlaceholder.titleClientHeight);
            const pastEventStyles = await page.evaluate(() => {
              const content = document.querySelector<HTMLElement>('.today-calendar-section .calendar-agenda-content');
              if (!content) throw new Error('Calendar agenda content is missing from the CSS fixture.');
              const list = document.createElement('ol');
              list.className = 'calendar-events';
              const makeRow = (isPast: boolean) => {
                const row = document.createElement('li');
                row.className = `calendar-event${isPast ? ' calendar-event--past' : ''}`;
                const date = document.createElement('time');
                date.className = 'calendar-event__date-tile';
                date.innerHTML = '<span class="calendar-event__month">NOV</span><span class="calendar-event__day">30</span>';
                const details = document.createElement('span');
                details.className = 'calendar-event__details';
                details.innerHTML = '<strong>Synthetic event with naturally wrapping title</strong><span class="calendar-event__date-time">Mon, Nov 30 · 2:00 PM–3:00 PM</span>';
                const relative = document.createElement('span');
                relative.className = 'calendar-event__relative';
                relative.textContent = 'Today';
                row.append(date, details, relative);
                return row;
              };
              const normal = makeRow(false);
              const past = makeRow(true);
              list.append(normal, past);
              content.append(list);
              const normalRect = normal.getBoundingClientRect();
              const pastRect = past.getBoundingClientRect();
              const normalMonth = normal.querySelector<HTMLElement>('.calendar-event__month')!;
              const pastMonth = past.querySelector<HTMLElement>('.calendar-event__month')!;
              const pastTitle = past.querySelector<HTMLElement>('.calendar-event__details strong')!;
              const pastDate = past.querySelector<HTMLElement>('.calendar-event__date-time')!;
              const result = {
                normalBackground: getComputedStyle(normal).backgroundColor,
                pastBackground: getComputedStyle(past).backgroundColor,
                normalDateTileBackground: getComputedStyle(normal.querySelector<HTMLElement>('.calendar-event__date-tile')!).backgroundColor,
                pastDateTileBackground: getComputedStyle(past.querySelector<HTMLElement>('.calendar-event__date-tile')!).backgroundColor,
                normalMonthBackground: getComputedStyle(normalMonth).backgroundColor,
                pastMonthBackground: getComputedStyle(pastMonth).backgroundColor,
                pastMonthColor: getComputedStyle(pastMonth).color,
                pastDayColor: getComputedStyle(past.querySelector<HTMLElement>('.calendar-event__day')!).color,
                pastTitleColor: getComputedStyle(pastTitle).color,
                pastDateColor: getComputedStyle(pastDate).color,
                pastRelativeColor: getComputedStyle(past.querySelector<HTMLElement>('.calendar-event__relative')!).color,
                pastPadding: getComputedStyle(past).padding,
                pastRadius: getComputedStyle(past).borderTopLeftRadius,
                pastOpacity: getComputedStyle(past).opacity,
                pastDecoration: getComputedStyle(pastTitle).textDecorationLine,
                normalWidth: normalRect.width,
                pastWidth: pastRect.width,
                normalHeight: normalRect.height,
                pastHeight: pastRect.height,
                viewportWidth: window.innerWidth
              };
              list.remove();
              return result;
            });
            assert.equal(pastEventStyles.pastBackground, 'rgb(255, 255, 255)');
            assert.equal(pastEventStyles.pastBackground, pastEventStyles.normalBackground);
            assert.equal(pastEventStyles.pastDateTileBackground, pastEventStyles.normalDateTileBackground);
            assert.notEqual(pastEventStyles.pastMonthBackground, pastEventStyles.normalMonthBackground);
            assert.equal(pastEventStyles.pastMonthBackground, 'rgb(232, 234, 237)');
            assert.equal(pastEventStyles.pastMonthColor, 'rgb(95, 99, 104)');
            assert.equal(pastEventStyles.pastDayColor, 'rgb(98, 103, 107)');
            assert.equal(pastEventStyles.pastTitleColor, 'rgb(98, 103, 107)');
            assert.equal(pastEventStyles.pastDateColor, 'rgb(98, 103, 107)');
            assert.equal(pastEventStyles.pastRelativeColor, 'rgb(98, 103, 107)');
            assert.equal(pastEventStyles.pastPadding, '9px 10px');
            assert.equal(pastEventStyles.pastRadius, '12px');
            assert.equal(pastEventStyles.pastOpacity, '1');
            assert.equal(pastEventStyles.pastTitleColor, pastEventStyles.pastDateColor);
            assert.equal(pastEventStyles.pastTitleColor, pastEventStyles.pastRelativeColor);
            assert.equal(pastEventStyles.pastDecoration, 'none');
            assert.equal(pastEventStyles.pastWidth, pastEventStyles.normalWidth);
            assert.equal(pastEventStyles.pastHeight, pastEventStyles.normalHeight);
            assert.ok(pastEventStyles.pastWidth <= pastEventStyles.viewportWidth);

            const peoplePickerStyles = await page.evaluate(() => {
              const dialog = document.createElement('dialog');
              dialog.className = 'money-goal-dialog money-goal-dialog--association-picker money-goal-dialog--people-picker dialog--phone-fullscreen';
              dialog.open = true;
              dialog.style.position = 'fixed';
              dialog.style.inset = '0';
              dialog.style.margin = '0';

              const surface = document.createElement('div');
              surface.className = 'money-goal-dialog__surface';
              const rhythmTitle = document.createElement('h2');
              rhythmTitle.textContent = 'A long unsaved Rhythm title that should wrap naturally on a phone';
              surface.append(rhythmTitle);

              const picker = document.createElement('section');
              picker.className = 'rhythm-association-picker';
              const heading = document.createElement('h3');
              heading.textContent = 'Choose people';
              picker.append(heading);
              const groups = document.createElement('div');
              groups.className = 'rhythm-association-picker__groups';
              groups.textContent = 'People groups';
              picker.append(groups);
              const options = document.createElement('div');
              options.className = 'rhythm-association-picker__options';
              for (let index = 0; index < 24; index += 1) {
                const option = document.createElement('button');
                option.className = 'rhythm-association-picker__option';
                option.textContent = `Synthetic person ${index + 1}`;
                options.append(option);
              }
              picker.append(options);
              const actions = document.createElement('div');
              actions.className = 'money-goal-dialog__actions rhythm-association-picker__actions';
              actions.innerHTML = '<button type="button">Done</button><button type="button">Cancel</button>';
              picker.append(actions);
              surface.append(picker);
              dialog.append(surface);
              document.body.append(dialog);

              const dialogRect = dialog.getBoundingClientRect();
              const titleStyle = getComputedStyle(rhythmTitle);
              const optionsStyle = getComputedStyle(options);
              const actionRect = actions.getBoundingClientRect();
              const titleRect = rhythmTitle.getBoundingClientRect();
              const headingRect = heading.getBoundingClientRect();
              const result = {
                width: dialogRect.width,
                height: dialogRect.height,
                viewportWidth: window.innerWidth,
                viewportHeight: window.innerHeight,
                surfacePadding: getComputedStyle(surface).padding,
                titleWidth: titleRect.width,
                titleScrollWidth: rhythmTitle.scrollWidth,
                titleOverflowWrap: titleStyle.overflowWrap,
                titleTop: titleRect.top,
                headingTop: headingRect.top,
                optionsOverflowY: optionsStyle.overflowY,
                optionsHeight: options.clientHeight,
                optionsScrollHeight: options.scrollHeight,
                actionsTop: actionRect.top,
                actionsBottom: actionRect.bottom,
                dialogBottom: dialogRect.bottom
              };
              dialog.remove();
              return result;
            });
            assert.equal(peoplePickerStyles.width, peoplePickerStyles.viewportWidth);
            assert.equal(peoplePickerStyles.height, peoplePickerStyles.viewportHeight);
            assert.match(peoplePickerStyles.surfacePadding, /18px/);
            assert.match(peoplePickerStyles.surfacePadding, /12px/);
            assert.equal(peoplePickerStyles.titleOverflowWrap, 'anywhere');
            assert.ok(peoplePickerStyles.titleWidth > 0);
            assert.ok(peoplePickerStyles.titleScrollWidth <= peoplePickerStyles.titleWidth);
            assert.ok(peoplePickerStyles.headingTop > peoplePickerStyles.titleTop);
            assert.equal(peoplePickerStyles.optionsOverflowY, 'auto');
            assert.ok(peoplePickerStyles.optionsHeight > 0);
            assert.ok(peoplePickerStyles.optionsScrollHeight > peoplePickerStyles.optionsHeight,
              `People options must scroll independently at ${viewportWidth}px / ${expected.size}.`);
            assert.ok(peoplePickerStyles.actionsTop > peoplePickerStyles.headingTop);
            assert.ok(peoplePickerStyles.actionsBottom <= peoplePickerStyles.dialogBottom);
          }

          await page.setViewportSize({ width: 1280, height: 900 });
          const desktopStyles = await page.evaluate(() => {
            const headerActions = document.querySelector<HTMLElement>('.mobile-head-actions');
            const headerGear = document.querySelector<HTMLElement>('.app-head-settings-trigger');
            const mobileSearch = document.querySelector<HTMLElement>('.mobile-head-search');
            const currentTool = document.querySelector<HTMLButtonElement>('.utility-primary-button[aria-current="page"]');
            const areaShortcut = document.querySelector<HTMLButtonElement>('.areanav button');
            const search = document.querySelector<HTMLElement>('.utility-search');
            if (!headerActions || !headerGear || !mobileSearch || !currentTool || !areaShortcut || !search) {
              throw new Error('Dashboard is missing desktop shell navigation controls.');
            }
            const toolStyle = getComputedStyle(currentTool);
            const areaStyle = getComputedStyle(areaShortcut);
            return {
              viewportWidth: document.documentElement.clientWidth,
              documentWidth: document.documentElement.scrollWidth,
              headerActionsDisplay: getComputedStyle(headerActions).display,
              headerGearDisplay: getComputedStyle(headerGear).display,
              mobileSearchDisplay: getComputedStyle(mobileSearch).display,
              searchDisplay: getComputedStyle(search).display,
              primary: {
                display: toolStyle.display,
                current: currentTool.getAttribute('aria-current'),
                background: toolStyle.backgroundColor,
                borderStyle: toolStyle.borderStyle,
                borderWidth: toolStyle.borderWidth,
                borderRadius: toolStyle.borderRadius,
                color: toolStyle.color,
                fontSize: toolStyle.fontSize
              },
              area: {
                display: areaStyle.display,
                background: areaStyle.backgroundColor,
                borderStyle: areaStyle.borderStyle,
                borderRadius: areaStyle.borderRadius
              }
            };
          });
          assert.equal(desktopStyles.viewportWidth, 1280);
          assert.equal(desktopStyles.documentWidth, 1280, 'Desktop shell controls must not cause page-level horizontal overflow.');
          assert.equal(desktopStyles.headerActionsDisplay, 'flex');
          assert.equal(desktopStyles.headerGearDisplay, 'grid');
          assert.equal(desktopStyles.mobileSearchDisplay, 'none');
          assert.equal(desktopStyles.searchDisplay, 'flex');
          assert.ok(desktopStyles.primary.display.includes('flex'));
          assert.equal(desktopStyles.primary.current, 'page');
          assert.equal(desktopStyles.primary.background, 'rgb(229, 242, 235)');
          assert.equal(desktopStyles.primary.borderStyle, 'solid');
          assert.equal(desktopStyles.primary.borderWidth, '1px');
          assert.equal(desktopStyles.primary.borderRadius, '12px');
          assert.equal(desktopStyles.primary.color, 'rgb(36, 107, 82)');
          assert.equal(desktopStyles.primary.fontSize, expected.desktopFontSize);
          assert.ok(desktopStyles.area.display.includes('flex'));
          assert.equal(desktopStyles.area.background, 'rgba(0, 0, 0, 0)');
          assert.equal(desktopStyles.area.borderStyle, 'solid');
          assert.equal(desktopStyles.area.borderRadius, '10px');

          await page.setViewportSize({ width: 375, height: 812 });
          await page.getByRole('button', { name: 'Open settings menu' }).click();
          await page.getByRole('button', { name: 'Save & sync' }).click();
          assert.equal(await page.getByText('Make Tend your own.', { exact: true }).count(), 0,
            'Save & sync must not render App settings sections.');
          assert.equal(await page.getByRole('heading', { name: 'Save & sync', level: 2 }).count(), 1);
          const moreStatus = page.locator('.preview-account-sync');
          await moreStatus.waitFor({ state: 'visible' });
          for (const viewportWidth of [375, 390, 430]) {
            await page.setViewportSize({ width: viewportWidth, height: 812 });
            const moreLayout = await page.evaluate(() => {
              const page = document.querySelector<HTMLElement>('.settings-page');
              const status = document.querySelector<HTMLElement>('.preview-account-sync');
              const heading = document.querySelector<HTMLElement>('.settings-page h2');
              const back = document.querySelector<HTMLElement>('.settings-page__back');
              if (!page || !status || !heading || !back) throw new Error('Save & sync is missing its header, Back control, or account status.');
              const headingRect = heading.getBoundingClientRect();
              const backRect = back.getBoundingClientRect();
              const statusRect = status.getBoundingClientRect();
              return {
                documentWidth: document.documentElement.scrollWidth,
                viewportWidth: document.documentElement.clientWidth,
                headingBottom: headingRect.bottom,
                backTop: backRect.top,
                statusTop: statusRect.top,
                backWidth: backRect.width,
                statusWidth: statusRect.width,
                appSettingsSections: document.querySelectorAll('.settings-page__directory, .settings-page__more-options').length,
                accountRows: document.querySelectorAll('.preview-account-sync__account').length
              };
            });
            assert.equal(moreLayout.documentWidth, viewportWidth,
              `Save & sync must not overflow at ${viewportWidth}px / ${expected.size}.`);
            assert.equal(moreLayout.viewportWidth, viewportWidth);
            assert.ok(moreLayout.backWidth > 0 && moreLayout.statusWidth > 0);
            assert.ok(moreLayout.headingBottom <= moreLayout.backTop);
            assert.ok(moreLayout.backTop < moreLayout.statusTop);
            assert.equal(moreLayout.appSettingsSections, 0,
              'Save & sync must keep App settings sections out of the dedicated view.');
            assert.equal(moreLayout.accountRows, 1,
              'The signed-in account should appear once in the Save & sync status.');
          }
          await page.getByRole('button', { name: 'Back to settings panel' }).click();
          await page.getByRole('button', { name: 'App settings' }).click();
          await page.setViewportSize({ width: 375, height: 812 });
          const directoryLayout = await page.evaluate(() => {
            const directory = document.querySelector<HTMLElement>('.settings-page__directory');
            if (!directory) throw new Error('Settings directory is missing.');
            const sections = [...directory.querySelectorAll<HTMLElement>('.settings-section')];
            const rows = [...directory.querySelectorAll<HTMLElement>('.settings-link')];
            return {
              documentWidth: document.documentElement.scrollWidth,
              viewportWidth: document.documentElement.clientWidth,
              headings: sections.map(section => section.querySelector('h3')?.textContent?.trim()),
              sectionStyles: sections.map(section => {
                const style = getComputedStyle(section);
                return { border: style.borderTopWidth, background: style.backgroundColor, shadow: style.boxShadow };
              }),
              rows: rows.map(row => {
                const rect = row.getBoundingClientRect();
                return {
                  left: rect.left,
                  right: rect.right,
                  height: rect.height,
                  icon: row.querySelector<HTMLElement>('.settings-link__icon')?.getBoundingClientRect().width ?? 0
                };
              })
            };
          });
          assert.deepEqual(directoryLayout.headings, ['Personalize', 'Connections', 'Your data']);
          assert.equal(directoryLayout.documentWidth, 375);
          assert.equal(directoryLayout.viewportWidth, 375);
          assert.ok(directoryLayout.sectionStyles.every(style =>
            style.border === '0px' && style.background === 'rgba(0, 0, 0, 0)' && style.shadow === 'none'
          ), 'Settings section headings should sit directly on the page background.');
          assert.ok(directoryLayout.rows.every(row =>
            row.left >= 0 && row.right <= 375 && row.height >= 68 && row.icon >= 34
          ), 'Settings rows and icon tiles must fit the phone viewport.');
          await page.getByRole('button', { name: 'Time blocks' }).click();
          const sleepLayout = await page.evaluate(() => {
            const sleep = document.querySelector<HTMLElement>('.time-block-settings__sleep');
            const input = sleep?.querySelector<HTMLInputElement>('input[type="time"]');
            const explanation = sleep?.querySelector<HTMLElement>('.time-block-settings__sleep-range');
            if (!sleep || !input || !explanation) {
              throw new Error('Time block Settings is missing the Sleep boundary field or explanation.');
            }
            const inputRect = input.getBoundingClientRect();
            const explanationRect = explanation.getBoundingClientRect();
            return {
              inputTop: inputRect.top,
              inputBottom: inputRect.bottom,
              explanationTop: explanationRect.top,
              explanationBottom: explanationRect.bottom,
              explanationLeft: explanationRect.left,
              sleepRight: sleep.getBoundingClientRect().right,
              documentWidth: document.documentElement.scrollWidth,
              viewportWidth: document.documentElement.clientWidth
            };
          });
          assert.ok(sleepLayout.explanationTop >= sleepLayout.inputBottom,
            `Sleep explanation must stack below its field at ${expected.size} text size: ${JSON.stringify(sleepLayout)}.`);
          assert.ok(sleepLayout.explanationLeft >= 0);
          assert.ok(sleepLayout.explanationBottom > sleepLayout.explanationTop);
          assert.ok(sleepLayout.sleepRight <= 375);
          assert.equal(sleepLayout.documentWidth, sleepLayout.viewportWidth);
          await page.getByRole('button', { name: '‹ Settings' }).click();
          await page.getByRole('button', { name: 'Backup & recovery' }).click();
          for (const viewportWidth of [375, 390, 430]) {
            await page.setViewportSize({ width: viewportWidth, height: 812 });
            const recoveryLayout = await page.evaluate(() => {
              const rows = [...document.querySelectorAll<HTMLElement>('.preview-backup-import--recovery .preview-backup-import__row')];
              if (rows.length < 2) throw new Error('Synthetic Backup & recovery must show export and import actions.');
              return {
                documentWidth: document.documentElement.scrollWidth,
                viewportWidth: document.documentElement.clientWidth,
                rows: rows.map(row => {
                  const rect = row.getBoundingClientRect();
                  return { left: rect.left, right: rect.right, width: rect.width, height: rect.height };
                })
              };
            });
            assert.equal(recoveryLayout.documentWidth, viewportWidth,
              `Backup & recovery must not overflow at ${viewportWidth}px / ${expected.size}.`);
            assert.equal(recoveryLayout.viewportWidth, viewportWidth);
            assert.ok(recoveryLayout.rows.every(row =>
              row.left >= 0 && row.right <= viewportWidth && row.width > 0 && row.height > 0
            ));
          }
          const backgroundScrollY = await page.evaluate(() => {
            const sentinel = document.createElement('div');
            sentinel.id = 'synthetic-background-scroll-sentinel';
            sentinel.style.height = '2400px';
            sentinel.style.pointerEvents = 'none';
            sentinel.style.visibility = 'hidden';
            sentinel.setAttribute('aria-hidden', 'true');
            document.body.append(sentinel);
            const maximum = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
            window.scrollTo(0, Math.min(180, maximum));
            return window.scrollY;
          });
          assert.ok(backgroundScrollY > 0, 'The recovery fixture should have a scrollable background to restore.');
          await page.getByText('Advanced recovery').click();
          await page.getByRole('button', { name: /Account recovery/ }).click();
          const recoveryDialog = page.getByRole('dialog', { name: 'Account recovery' });
          await recoveryDialog.waitFor();
          await page.evaluate(() => {
            const region = document.querySelector<HTMLElement>('.preview-account-backup-dialog .money-goal-dialog__scroll-region');
            if (!region) throw new Error('Account recovery is missing its scrollable content region.');
            const diagnostic = document.createElement('p');
            diagnostic.className = 'preview-account-backup__error';
            diagnostic.setAttribute('role', 'alert');
            diagnostic.textContent = `Synthetic long recovery diagnostic: ${'saved source remains unchanged. '.repeat(120)}`;
            region.append(diagnostic);
          });
          for (const viewportWidth of [375, 390, 430]) {
            await page.setViewportSize({ width: viewportWidth, height: 812 });
            const recoveryModal = await page.evaluate(() => {
              const dialog = document.querySelector<HTMLElement>('.preview-account-backup-dialog');
              const surface = dialog?.querySelector<HTMLElement>('.money-goal-dialog__surface');
              const header = dialog?.querySelector<HTMLElement>('.money-goal-dialog__persistent-header');
              const close = dialog?.querySelector<HTMLButtonElement>('.money-goal-dialog__close');
              const region = dialog?.querySelector<HTMLElement>('.money-goal-dialog__scroll-region');
              if (!dialog || !surface || !header || !close || !region) {
                throw new Error('Account recovery is missing its persistent close header or scroll region.');
              }
              const dialogRect = dialog.getBoundingClientRect();
              const headerRect = header.getBoundingClientRect();
              const closeRect = close.getBoundingClientRect();
              const regionRect = region.getBoundingClientRect();
              const surfaceStyle = getComputedStyle(surface);
              const regionStyle = getComputedStyle(region);
              const dialogStyle = getComputedStyle(dialog);
              region.scrollTop = region.scrollHeight;
              return {
                hasScrollableLayout: dialog.classList.contains('money-goal-dialog--scrollable-body'),
                dialogOverflow: dialogStyle.overflow,
                surfaceDisplay: surfaceStyle.display,
                surfaceOverflow: surfaceStyle.overflow,
                viewportWidth: window.innerWidth,
                documentWidth: document.documentElement.scrollWidth,
                dialogWidth: dialogRect.width,
                dialogHeight: dialogRect.height,
                dialogBottom: dialogRect.bottom,
                dialogBackground: dialogStyle.backgroundColor,
                headerTop: headerRect.top,
                closeTop: closeRect.top,
                closeBottom: closeRect.bottom,
                closeWidth: closeRect.width,
                closeHeight: closeRect.height,
                regionTop: regionRect.top,
                regionBottom: regionRect.bottom,
                regionOverflowY: regionStyle.overflowY,
                regionOverscroll: regionStyle.overscrollBehaviorY,
                touchAction: regionStyle.touchAction,
                regionClientHeight: region.clientHeight,
                regionScrollHeight: region.scrollHeight,
                regionScrollTop: region.scrollTop,
                surfacePadding: surfaceStyle.padding,
                bodyPosition: document.body.style.position,
                bodyOverflow: document.body.style.overflow,
                closeInHeader: header.contains(close)
              };
            });
            assert.equal(recoveryModal.viewportWidth, viewportWidth);
            assert.equal(recoveryModal.documentWidth, viewportWidth,
              `Account recovery must not cause horizontal overflow at ${viewportWidth}px / ${expected.size}.`);
            assert.ok(recoveryModal.dialogWidth > 0 && recoveryModal.dialogHeight > 0);
            assert.notEqual(recoveryModal.dialogBackground, 'rgba(0, 0, 0, 0)',
              'The modal surface must be opaque over the underlying page.');
            assert.equal(recoveryModal.hasScrollableLayout, true);
            assert.equal(recoveryModal.dialogOverflow, 'hidden');
            assert.equal(recoveryModal.surfaceDisplay, 'flex');
            assert.equal(recoveryModal.surfaceOverflow, 'hidden');
            assert.equal(recoveryModal.closeInHeader, true);
            assert.ok(recoveryModal.closeTop >= 0 && recoveryModal.closeBottom <= 812);
            assert.deepEqual([recoveryModal.closeWidth, recoveryModal.closeHeight], [44, 44]);
            assert.ok(recoveryModal.regionTop > recoveryModal.headerTop);
            assert.ok(recoveryModal.regionBottom <= recoveryModal.dialogBottom);
            assert.equal(recoveryModal.regionOverflowY, 'auto');
            assert.equal(recoveryModal.regionOverscroll, 'contain');
            assert.equal(recoveryModal.touchAction, 'pan-y');
            assert.ok(recoveryModal.regionClientHeight > 0);
            assert.ok(recoveryModal.regionScrollHeight > recoveryModal.regionClientHeight);
            assert.ok(recoveryModal.regionScrollTop > 0);
            assert.equal(recoveryModal.bodyPosition, 'fixed');
            assert.equal(recoveryModal.bodyOverflow, 'hidden');
            assert.match(recoveryModal.surfacePadding, /18px/);
            assert.match(recoveryModal.surfacePadding, /12px/);
          }
          await page.setViewportSize({ width: 667, height: 375 });
          await page.evaluate(() => {
            const region = document.querySelector<HTMLElement>('.preview-account-backup-dialog .money-goal-dialog__scroll-region');
            const close = document.querySelector<HTMLButtonElement>('.preview-account-backup-dialog .money-goal-dialog__close');
            if (!region || !close) throw new Error('Account recovery controls disappeared in landscape.');
            region.scrollTop = 0;
            close.focus();
          });
          await page.keyboard.press('Tab');
          assert.equal(await page.evaluate(() =>
            document.activeElement === document.querySelector('.preview-account-backup-dialog .money-goal-dialog__scroll-region')
          ), true, 'Keyboard users should be able to focus the independently scrollable region.');
          const keyboardScrollBefore = await page.locator('.preview-account-backup-dialog .money-goal-dialog__scroll-region')
            .evaluate(element => ({ top: element.scrollTop, height: element.clientHeight, total: element.scrollHeight }));
          await page.keyboard.press('PageDown');
          const keyboardScrollAfter = await page.locator('.preview-account-backup-dialog .money-goal-dialog__scroll-region')
            .evaluate(element => ({ top: element.scrollTop, height: element.clientHeight, total: element.scrollHeight }));
          assert.ok(keyboardScrollAfter.top > keyboardScrollBefore.top,
            `The scroll region should respond to keyboard scrolling in landscape: ${JSON.stringify({ keyboardScrollBefore, keyboardScrollAfter })}.`);
          const landscapeModal = await page.evaluate(() => {
            const dialog = document.querySelector<HTMLElement>('.preview-account-backup-dialog');
            const close = dialog?.querySelector<HTMLButtonElement>('.money-goal-dialog__close');
            const region = dialog?.querySelector<HTMLElement>('.money-goal-dialog__scroll-region');
            if (!dialog || !close || !region) throw new Error('Account recovery is incomplete in landscape.');
            const closeRect = close.getBoundingClientRect();
            return {
              viewportWidth: window.innerWidth,
              viewportHeight: window.innerHeight,
              documentWidth: document.documentElement.scrollWidth,
              dialogWidth: dialog.getBoundingClientRect().width,
              dialogHeight: dialog.getBoundingClientRect().height,
              closeBottom: closeRect.bottom,
              regionBottom: region.getBoundingClientRect().bottom
            };
          });
          assert.equal(landscapeModal.viewportWidth, 667);
          assert.equal(landscapeModal.viewportHeight, 375);
          assert.equal(landscapeModal.documentWidth, 667);
          assert.equal(landscapeModal.dialogWidth, 667);
          assert.equal(landscapeModal.dialogHeight, 375);
          assert.ok(landscapeModal.closeBottom <= 375);
          assert.ok(landscapeModal.regionBottom <= 375);
          await page.getByRole('button', { name: 'Close Account recovery' }).click();
          assert.equal(await page.evaluate(() =>
            document.activeElement?.classList.contains('preview-account-backup__entry') ?? false
          ), true, 'Closing Account recovery should restore focus to its opener.');
          assert.notEqual(await page.evaluate(() => document.body.style.position), 'fixed');
          assert.notEqual(await page.evaluate(() => document.body.style.overflow), 'hidden');
          assert.equal(await page.evaluate(() => window.scrollY), backgroundScrollY,
            'Closing Account recovery should restore the background scroll position.');
          await page.evaluate(() => {
            document.getElementById('synthetic-background-scroll-sentinel')?.remove();
            window.scrollTo(0, 0);
          });
          await page.getByRole('button', { name: '‹ Settings' }).click();
          await page.getByRole('button', { name: 'Back to settings panel' }).click();
          await page.getByRole('button', { name: 'Save & sync' }).click();
          for (const viewportWidth of [375, 390, 430]) {
            await page.setViewportSize({ width: viewportWidth, height: 812 });
            const syncLayout = await page.evaluate(() => {
              const section = document.querySelector<HTMLElement>('.preview-account-sync');
              const notice = section?.querySelector<HTMLElement>('.preview-account-sync__status');
              const rect = section?.getBoundingClientRect();
              if (!section || !notice || !rect) throw new Error('Save & sync is missing its visible account status.');
              return {
                documentWidth: document.documentElement.scrollWidth,
                viewportWidth: document.documentElement.clientWidth,
                sectionLeft: rect.left,
                sectionRight: rect.right,
                noticeWidth: notice.getBoundingClientRect().width,
                noticeHeight: notice.getBoundingClientRect().height,
                nestedCards: section.querySelectorAll('.card').length
              };
            });
            assert.equal(syncLayout.documentWidth, viewportWidth,
              `Save & sync must not overflow at ${viewportWidth}px / ${expected.size}.`);
            assert.equal(syncLayout.viewportWidth, viewportWidth);
            assert.ok(syncLayout.sectionLeft >= 0 && syncLayout.sectionRight <= viewportWidth);
            assert.ok(syncLayout.noticeWidth > 0 && syncLayout.noticeHeight > 0);
            assert.equal(syncLayout.nestedCards, 0);
          }
          assert.equal(await page.getByRole('button', { name: 'Preview data tools' }).count(), 0,
            'Synthetic-only tools must not appear in the signed-in production interface.');
          await setPreviewTextSize(page, 'large');
          const gearDestinations = [
            { row: 'App settings', title: 'Settings', visibleRegion: 'Personalize', hasSync: false },
            { row: 'Backup & recovery', title: 'Settings', visibleRegion: 'Backup & recovery', hasSync: false },
            { row: 'Save & sync', title: 'Save & sync', visibleRegion: 'Save & sync', hasSync: true }
          ] as const;
          for (const viewportWidth of [320, 390]) {
            await page.setViewportSize({ width: viewportWidth, height: 812 });
            const destinationLayouts: Array<{
              titleTop: number;
              titleBottom: number;
              backTop: number;
              backBottom: number;
              backHeight: number;
            }> = [];
            for (const destination of gearDestinations) {
              await page.getByRole('button', { name: 'Open settings menu' }).click();
              const settingsPanel = page.getByRole('dialog', { name: 'Settings' });
              const destinationButton = destination.row === 'Save & sync'
                ? settingsPanel.getByRole('button', { name: /^Save & sync/ })
                : settingsPanel.getByRole('button', { name: destination.row, exact: true });
              await destinationButton.click();
              await page.getByRole('heading', { name: destination.title, level: 2 }).waitFor();
              if (destination.visibleRegion === 'Personalize') {
                await page.getByRole('region', { name: 'Personalize' }).waitFor();
              } else if (destination.visibleRegion === 'Backup & recovery') {
                await page.getByRole('heading', { name: 'Backup & recovery', level: 3 }).waitFor();
              } else {
                await page.getByRole('region', { name: 'Save & sync' }).waitFor();
              }
              const destinationLayout = await page.evaluate(() => {
                const page = document.querySelector<HTMLElement>('.settings-page');
                const header = page?.querySelector<HTMLElement>('.settings-page__heading');
                const back = page?.querySelector<HTMLElement>('.settings-page__back[aria-label="Back to settings panel"]');
                const title = header?.querySelector<HTMLElement>('h2');
                if (!page || !header || !back || !title) {
                  throw new Error('A gear destination is missing its page title or shared Back control.');
                }
                const pageRect = page.getBoundingClientRect();
                const titleRect = title.getBoundingClientRect();
                const backRect = back.getBoundingClientRect();
                const visibleSync = [...page.querySelectorAll<HTMLElement>('.preview-account-sync')]
                  .some(section => !section.closest('[hidden]'));
                return {
                  documentWidth: document.documentElement.scrollWidth,
                  viewportWidth: document.documentElement.clientWidth,
                  pageWidth: pageRect.width,
                  titleTop: titleRect.top,
                  titleBottom: titleRect.bottom,
                  backLeft: backRect.left,
                  backRight: backRect.right,
                  backTop: backRect.top,
                  backBottom: backRect.bottom,
                  backWidth: backRect.width,
                  backHeight: backRect.height,
                  backCenter: backRect.left + backRect.width / 2,
                  pageCenter: pageRect.left + pageRect.width / 2,
                  backJustify: getComputedStyle(back).justifyContent,
                  visibleSync
                };
              });
              assert.equal(destinationLayout.viewportWidth, viewportWidth);
              assert.equal(destinationLayout.documentWidth, viewportWidth,
                `${destination.row} must not overflow at ${viewportWidth}px with Large text.`);
              assert.ok(destinationLayout.titleBottom <= destinationLayout.backTop,
                `${destination.row} title should precede Back: ${JSON.stringify(destinationLayout)}.`);
              assert.ok(Math.abs(destinationLayout.backWidth - destinationLayout.pageWidth) <= 1,
                `${destination.row} Back should span the page: ${JSON.stringify(destinationLayout)}.`);
              assert.ok(Math.abs(destinationLayout.backCenter - destinationLayout.pageCenter) <= 1,
                `${destination.row} Back should be centered: ${JSON.stringify(destinationLayout)}.`);
              assert.equal(destinationLayout.backJustify, 'center');
              assert.equal(destinationLayout.visibleSync, destination.hasSync,
                `${destination.row} should show sync content only on the Save & sync destination.`);
              destinationLayouts.push(destinationLayout);

              await page.getByRole('button', { name: 'Back to settings panel' }).click();
              const returnedPanel = page.getByRole('dialog', { name: 'Settings' });
              await returnedPanel.waitFor({ state: 'visible' });
              await returnedPanel.getByRole('button', { name: 'Close settings' }).click();
              await page.getByRole('navigation', { name: 'Tools and navigation' })
                .getByRole('button', { name: 'Today', exact: true }).waitFor();
            }
            const backHeights = destinationLayouts.map(layout => layout.backHeight);
            assert.ok(Math.max(...backHeights) - Math.min(...backHeights) <= 1,
              `Gear destination Back heights should align at ${viewportWidth}px / Large: ${JSON.stringify(destinationLayouts)}.`);
            for (const key of ['titleTop', 'titleBottom', 'backTop', 'backBottom'] as const) {
              const values = destinationLayouts.map(layout => layout[key]);
              assert.ok(Math.max(...values) - Math.min(...values) <= 1,
                `${key} should align across gear destinations at ${viewportWidth}px / Large: ${JSON.stringify(destinationLayouts)}.`);
            }
          }
          await setPreviewTextSize(page, 'large');
          await page.getByRole('navigation', { name: 'Tools and navigation' })
            .getByRole('button', { name: 'Today', exact: true }).click();
          await page.setViewportSize({ width: 1280, height: 900 });

          for (const viewportWidth of [320, 390]) {
            await page.setViewportSize({ width: viewportWidth, height: 844 });
            const comingUpLayout = await page.evaluate(() => {
              const section = document.querySelector<HTMLElement>('.today-calendar-section');
              const content = section?.querySelector<HTMLElement>('.calendar-agenda-content');
              const addCard = content?.querySelector<HTMLButtonElement>('.calendar-add-card');
              if (!section || !content || !addCard) {
                throw new Error('Coming Up is missing its Add calendars card.');
              }
              const list = document.createElement('ol');
              list.className = 'calendar-events';
              const baselineCard = document.createElement('li');
              baselineCard.className = 'calendar-event';
              baselineCard.style.position = 'absolute';
              baselineCard.style.visibility = 'hidden';
              const baselineDate = document.createElement('time');
              baselineDate.className = 'calendar-event__date-tile';
              const baselineMonth = document.createElement('span');
              baselineMonth.className = 'calendar-event__month';
              baselineMonth.textContent = 'DEC';
              const baselineDay = document.createElement('span');
              baselineDay.className = 'calendar-event__day';
              baselineDay.textContent = '1';
              baselineDate.append(baselineMonth, baselineDay);
              const baselineDetails = document.createElement('span');
              baselineDetails.className = 'calendar-event__details';
              baselineDetails.innerHTML = '<strong>Calendar event</strong><span class="calendar-event__date-time">Tue, Dec 1 · 10:00 AM</span>';
              const baselineRelative = document.createElement('span');
              baselineRelative.className = 'calendar-event__relative';
              baselineRelative.textContent = 'In 104 days';
              baselineCard.append(baselineDate, baselineDetails, baselineRelative);
              const item = document.createElement('li');
              const card = document.createElement('button');
              card.type = 'button';
              card.className = 'calendar-event calendar-event--occasion calendar-event--occasion-anniversary calendar-event__occasion-button';
              const date = document.createElement('time');
              date.className = 'calendar-event__date-tile';
              date.dateTime = '2026-12-01';
              date.innerHTML = '<span class="calendar-event__month">DEC</span><span class="calendar-event__day">1</span>';
              const details = document.createElement('span');
              details.className = 'calendar-event__details';
              details.innerHTML = '<strong>Anniversary · A very long synthetic Person name that must wrap without clipping</strong><span class="calendar-event__date-time">Tue, Dec 1 · All day</span>';
              const person = document.createElement('span');
              person.className = 'calendar-event__occasion-avatar';
              const avatar = document.createElement('span');
              avatar.className = 'person-badge-avatar';
              avatar.textContent = 'AL';
              person.append(avatar);
              const occasionBadge = document.createElement('span');
              occasionBadge.className = 'calendar-event__occasion-badge';
              occasionBadge.innerHTML = '<svg viewBox="0 0 24 24"><path d="M5 10h14"></path></svg>';
              const relative = document.createElement('span');
              relative.className = 'calendar-event__relative';
              relative.textContent = 'In 104 days';
              details.append(relative);
              card.append(date, details, person);
              person.append(occasionBadge);
              item.append(card);
              list.append(baselineCard, item);
              content.append(list);

              const cardRect = card.getBoundingClientRect();
              const dateRect = date.getBoundingClientRect();
              const detailsRect = details.getBoundingClientRect();
              const title = details.querySelector<HTMLElement>('strong');
              const relativeRect = relative.getBoundingClientRect();
              if (!title) throw new Error('Occasion card is missing its title.');
              const titleStyle = getComputedStyle(title);
              const occasionGridStyle = getComputedStyle(card);
              const personRect = person.getBoundingClientRect();
              const badgeRect = occasionBadge.getBoundingClientRect();
              const addRect = addCard.getBoundingClientRect();
              const baselineMonthStyle = getComputedStyle(baselineMonth);
              const occasionMonthStyle = getComputedStyle(date.querySelector<HTMLElement>('.calendar-event__month')!);
              const baselineDateStyle = getComputedStyle(baselineDate);
              const occasionDateStyle = getComputedStyle(date);
              const metrics = {
                viewportWidth: document.documentElement.clientWidth,
                documentWidth: document.documentElement.scrollWidth,
                sectionWidth: section.getBoundingClientRect().width,
                cardLeft: cardRect.left,
                cardRight: cardRect.right,
                cardScrollWidth: card.scrollWidth,
                cardClientWidth: card.clientWidth,
                dateRight: dateRect.right,
                detailsLeft: detailsRect.left,
                detailsRight: detailsRect.right,
                detailsTop: detailsRect.top,
                detailsBottom: detailsRect.bottom,
                titleRight: title.getBoundingClientRect().right,
                relativeLeft: relativeRect.left,
                relativeRight: relativeRect.right,
                relativeTop: relativeRect.top,
                relativeBottom: relativeRect.bottom,
                personLeft: personRect.left,
                personRight: personRect.right,
                personTop: personRect.top,
                personBottom: personRect.bottom,
                personWidth: personRect.width,
                personHeight: personRect.height,
                badgeLeft: badgeRect.left,
                badgeRight: badgeRect.right,
                badgeTop: badgeRect.top,
                badgeBottom: badgeRect.bottom,
                badgeOverlapsAvatarLowerRight: badgeRect.left > personRect.left
                  && badgeRect.top > personRect.top
                  && badgeRect.right >= personRect.right - 1
                  && badgeRect.bottom >= personRect.bottom - 1
                  && badgeRect.left < personRect.right
                  && badgeRect.top < personRect.bottom,
                personAndBadgeInsideCard: personRect.left >= cardRect.left
                  && personRect.right <= cardRect.right
                  && personRect.top >= cardRect.top
                  && personRect.bottom <= cardRect.bottom
                  && badgeRect.left >= cardRect.left
                  && badgeRect.right <= cardRect.right
                  && badgeRect.top >= cardRect.top
                  && badgeRect.bottom <= cardRect.bottom,
                badgeInsideCardPadding: badgeRect.left >= cardRect.left + 7
                  && badgeRect.right <= cardRect.right - 7,
                ordinaryColumnCount: getComputedStyle(baselineCard).gridTemplateColumns.split(' ').length,
                occasionGridAreas: occasionGridStyle.gridTemplateAreas,
                relativeInsideDetails: details.contains(relative),
                avatarCenteredWithDetails: Math.abs(
                  (personRect.top + personRect.bottom) / 2 - (detailsRect.top + detailsRect.bottom) / 2
                ) <= 1,
                dateCenteredWithDetails: Math.abs(
                  (dateRect.top + dateRect.bottom) / 2 - (detailsRect.top + detailsRect.bottom) / 2
                ) <= 1,
                cardHeightBeyondDetails: cardRect.height - detailsRect.height,
                titleHeight: title.getBoundingClientRect().height,
                titleLineHeight: Number.parseFloat(titleStyle.lineHeight),
                dateTreatmentUnchanged: baselineMonthStyle.backgroundColor === occasionMonthStyle.backgroundColor
                  && baselineMonthStyle.color === occasionMonthStyle.color
                  && baselineDateStyle.backgroundColor === occasionDateStyle.backgroundColor
                  && baselineDateStyle.borderColor === occasionDateStyle.borderColor
                  && baselineDateStyle.borderRadius === occasionDateStyle.borderRadius
                  && baselineDate.getBoundingClientRect().width === dateRect.width,
                addLeft: addRect.left,
                addRight: addRect.right,
                addScrollWidth: addCard.scrollWidth,
                addClientWidth: addCard.clientWidth,
                textScale: getComputedStyle(document.documentElement).getPropertyValue('--app-text-scale').trim()
              };
              list.remove();
              return metrics;
            });
            assert.equal(comingUpLayout.viewportWidth, viewportWidth);
            assert.equal(comingUpLayout.documentWidth, viewportWidth,
              `Coming Up must not introduce horizontal page overflow at ${viewportWidth}px / ${expected.size}.`);
            assert.ok(comingUpLayout.cardLeft >= 0 && comingUpLayout.cardRight <= viewportWidth);
            assert.ok(comingUpLayout.cardScrollWidth <= comingUpLayout.cardClientWidth + 1,
              `Occasion text must wrap inside its card at ${viewportWidth}px / ${expected.size}.`);
            assert.ok(comingUpLayout.dateRight <= comingUpLayout.detailsLeft);
            assert.ok(comingUpLayout.titleRight <= comingUpLayout.personLeft,
              `Occasion text must clear the avatar at ${viewportWidth}px / Large.`);
            assert.equal(comingUpLayout.ordinaryColumnCount, 2,
              'Ordinary calendar events should retain their two-column mobile layout.');
            assert.equal(comingUpLayout.occasionGridAreas, '"date details person"',
              `Occasion details and avatar should share one three-column row: ${JSON.stringify(comingUpLayout)}.`);
            assert.equal(comingUpLayout.relativeInsideDetails, true,
              'Relative timing should remain with the other occasion text.');
            assert.equal(comingUpLayout.avatarCenteredWithDetails, true,
              `Occasion avatar should be vertically centered beside all details at ${viewportWidth}px / Large.`);
            assert.equal(comingUpLayout.dateCenteredWithDetails, true,
              'The date tile should remain vertically centered beside all occasion details.');
            assert.ok(comingUpLayout.personWidth >= 52 && comingUpLayout.personWidth <= 64,
              `Occasion avatar should use its bounded large size: ${JSON.stringify(comingUpLayout)}.`);
            assert.ok(comingUpLayout.titleHeight > comingUpLayout.titleLineHeight + 1,
              `Long occasion names should wrap at ${viewportWidth}px / Large.`);
            assert.ok(comingUpLayout.cardHeightBeyondDetails <= 24,
              `Occasion card height should follow its text without an extra row: ${JSON.stringify(comingUpLayout)}.`);
            assert.equal(comingUpLayout.badgeOverlapsAvatarLowerRight, true,
              `Occasion badge should overlay the avatar's lower-right: ${JSON.stringify(comingUpLayout)}.`);
            assert.equal(comingUpLayout.personAndBadgeInsideCard, true,
              `Avatar and overlay badge must stay inside the card: ${JSON.stringify(comingUpLayout)}.`);
            assert.equal(comingUpLayout.badgeInsideCardPadding, true,
              `Occasion badge should remain within the card padding: ${JSON.stringify(comingUpLayout)}.`);
            assert.equal(comingUpLayout.dateTreatmentUnchanged, true,
              'Occasion styling must preserve the shared date-tile treatment.');
            assert.ok(comingUpLayout.relativeLeft >= comingUpLayout.detailsLeft
              && comingUpLayout.relativeRight <= comingUpLayout.detailsRight,
            `Relative timing should stay inside the middle column at ${viewportWidth}px / Large.`);
            assert.ok(comingUpLayout.addLeft >= 0 && comingUpLayout.addRight <= viewportWidth);
            assert.ok(comingUpLayout.addScrollWidth <= comingUpLayout.addClientWidth + 1,
              `Add calendars text must wrap at ${viewportWidth}px / ${expected.size}.`);
          }

        }

        await setPreviewTextSize(page, initialTextSize);
        await page.setViewportSize({ width: 375, height: 812 });
        const todayGreetingStyle = await page.locator('.home-dashboard .dashboard-greeting h2').evaluate(element => {
          const style = getComputedStyle(element);
          return {
            fontFamily: style.fontFamily,
            fontSize: style.fontSize,
            fontWeight: style.fontWeight,
            letterSpacing: style.letterSpacing
          };
        });
        await page.locator('.brand-home').focus();
        await page.keyboard.press('Tab');
        const mobileKeyboardFocus = await page.evaluate(() => {
          const active = document.activeElement;
          if (!(active instanceof HTMLButtonElement)) return null;
          const style = getComputedStyle(active);
          return {
            matchesSearchToggle: active.matches('.mobile-head-search'),
            visibleFocus: active.matches(':focus-visible'),
            outlineStyle: style.outlineStyle,
            outlineColor: style.outlineColor,
            outlineWidth: style.outlineWidth
          };
        });
        assert.deepEqual(mobileKeyboardFocus, {
          matchesSearchToggle: true,
          visibleFocus: true,
          outlineStyle: 'solid',
          outlineColor: 'rgb(36, 107, 82)',
          outlineWidth: '2px'
        });
        await page.keyboard.press('Enter');
        await page.locator('.mobile-head-button[aria-expanded="true"]').waitFor();
        await page.waitForTimeout(180);
        const expandedSearch = await page.evaluate(() => {
          const toggle = document.querySelector<HTMLElement>('.mobile-head-button[aria-expanded="true"]');
          const search = document.querySelector<HTMLElement>('.utility-search');
          if (!toggle || !search) throw new Error('Opened mobile search is missing its control or input.');
          return {
            color: getComputedStyle(toggle).color,
            display: getComputedStyle(search).display,
            position: getComputedStyle(search).position
          };
        });
        assert.equal(expandedSearch.color, 'rgb(36, 107, 82)');
        assert.equal(expandedSearch.display, 'flex');
        assert.equal(expandedSearch.position, 'fixed');
        await page.keyboard.press('Escape');
        await page.locator('.mobile-head-button[aria-expanded="false"]').waitFor();
        assert.equal(await page.locator('.utility-search').evaluate(element => getComputedStyle(element).display), 'none');

        await page.locator('.brand-home').focus();
        for (let attempt = 0; attempt < 4; attempt += 1) await page.keyboard.press('Tab');
        const mobileNavFocus = await page.evaluate(() => {
          const active = document.activeElement;
          if (!(active instanceof HTMLButtonElement)) return null;
          return {
            label: active.innerText.replace('✦', '').trim(),
            visibleFocus: active.matches(':focus-visible'),
            outlineColor: getComputedStyle(active).outlineColor,
            outlineWidth: getComputedStyle(active).outlineWidth
          };
        });
        assert.deepEqual(mobileNavFocus, {
          label: 'Focus',
          visibleFocus: true,
          outlineColor: 'rgb(36, 107, 82)',
          outlineWidth: '2px'
        });
        await page.keyboard.press('Enter');
        await page.waitForFunction(() => document.querySelector('.utility-primary-button[aria-current="page"]')?.textContent?.includes('Focus'));
        await page.waitForFunction(() => {
          const current = document.querySelector<HTMLElement>('.utility-primary-button[aria-current="page"]');
          return current
            && getComputedStyle(current).backgroundColor === 'rgb(229, 242, 235)'
            && getComputedStyle(current).color === 'rgb(36, 107, 82)';
        });
        await page.locator('.focus-page').waitFor();
        const focusMobileLayout = await page.locator('.focus-page').evaluate(focus => {
          const rect = focus.getBoundingClientRect();
          const heading = focus.querySelector<HTMLElement>('.dashboard-greeting h2');
          const headingStyle = heading ? getComputedStyle(heading) : null;
          const appHeader = document.querySelector<HTMLElement>('.apphead');
          const searchToggle = appHeader?.querySelector('.mobile-head-search');
          const textSizeToggle = appHeader?.querySelector('.app-head-settings-trigger');
          const nav = document.querySelector<HTMLElement>('.sticky-nav');
          return {
            left: rect.left,
            right: rect.right,
            position: getComputedStyle(focus).position,
            overflowY: getComputedStyle(focus).overflowY,
            headingStyle: headingStyle && {
              fontFamily: headingStyle.fontFamily,
              fontSize: headingStyle.fontSize,
              fontWeight: headingStyle.fontWeight,
              letterSpacing: headingStyle.letterSpacing
            },
            headingFollowsHeader: Boolean(heading && appHeader
              && heading.getBoundingClientRect().top >= appHeader.getBoundingClientRect().bottom),
            hasCloseButton: focus.querySelector('[aria-label="Close Focus"]') !== null,
            sharedHeader: {
              tagline: appHeader?.querySelector('.brand-tagline')?.textContent?.trim(),
              logoLabel: appHeader?.querySelector('.brand-home')?.getAttribute('aria-label'),
              searchLabel: searchToggle?.getAttribute('aria-label'),
              textSizeLabel: textSizeToggle?.getAttribute('aria-label'),
              textSize: document.querySelector<HTMLElement>('.tend-app-preview')?.dataset.textSize
            },
            navPosition: nav ? getComputedStyle(nav).position : null
          };
        });
        assert.ok(focusMobileLayout.left >= 0 && focusMobileLayout.right <= 375);
        assert.equal(focusMobileLayout.position, 'static');
        assert.equal(focusMobileLayout.overflowY, 'visible');
        assert.deepEqual(focusMobileLayout.headingStyle, todayGreetingStyle);
        assert.equal(focusMobileLayout.headingFollowsHeader, true);
        assert.equal(focusMobileLayout.hasCloseButton, false);
        assert.equal(focusMobileLayout.sharedHeader.tagline, 'Tend to what matters');
        assert.equal(focusMobileLayout.sharedHeader.logoLabel, 'Tend Today');
        assert.equal(focusMobileLayout.sharedHeader.searchLabel, 'Open search');
        assert.ok(['small', 'medium', 'large'].includes(focusMobileLayout.sharedHeader.textSize ?? ''));
        assert.equal(
          focusMobileLayout.sharedHeader.textSizeLabel,
          'Open settings menu'
        );
        assert.equal(focusMobileLayout.navPosition, 'fixed');
        const selectedMobileTool = await page.locator('.utility-primary-button[aria-current="page"]').evaluate(element => {
          const style = getComputedStyle(element);
          return {
            className: element.className,
            background: style.backgroundColor,
            color: style.color
          };
        });
        assert.deepEqual(selectedMobileTool, {
          className: 'utility-primary-button active',
          background: 'rgb(229, 242, 235)',
          color: 'rgb(36, 107, 82)'
        });
        await page.keyboard.press('Escape');
        assert.equal(await page.locator('.focus-page').count(), 1,
          'Escape must not dismiss the Focus page.');
        assert.match((await page.locator('.utility-primary-button[aria-current="page"]').textContent()) ?? '', /Focus/);
        await page.locator('.utility-primary-button').filter({ hasText: 'Today' }).focus();
        await page.keyboard.press('Enter');
        await page.waitForFunction(() => document.querySelector('.utility-primary-button[aria-current="page"]')?.textContent?.includes('Today'));

        await page.setViewportSize({ width: 1280, height: 900 });
        await page.locator('.brand-home').focus();
        let areaFocused = false;
        for (let attempt = 0; attempt < 20; attempt += 1) {
          await page.keyboard.press('Tab');
          areaFocused = await page.evaluate(() => document.activeElement?.matches('.areanav button') ?? false);
          if (areaFocused) break;
        }
        assert.equal(areaFocused, true, 'Keyboard tab order must reach the area shortcuts.');
        const areaFocusStyles = await page.evaluate(() => {
          const active = document.activeElement;
          if (!(active instanceof HTMLButtonElement)) throw new Error('No area shortcut has keyboard focus.');
          const style = getComputedStyle(active);
          return {
            label: active.innerText.trim(),
            visibleFocus: active.matches(':focus-visible'),
            outlineColor: style.outlineColor,
            outlineWidth: style.outlineWidth
          };
        });
        assert.equal(areaFocusStyles.label, 'Faith');
        assert.equal(areaFocusStyles.visibleFocus, true);
        assert.equal(areaFocusStyles.outlineColor, 'rgb(36, 107, 82)');
        assert.equal(areaFocusStyles.outlineWidth, '2px');
        await page.keyboard.press('Enter');
        await page.waitForFunction(() => document.querySelector('.areanav button[aria-current="page"]')?.textContent?.includes('Faith'));
        await page.waitForTimeout(180);
        const selectedAreaStyles = await page.locator('.areanav button[aria-current="page"]').evaluate(element => {
          const style = getComputedStyle(element);
          return {
            background: style.backgroundColor,
            borderColor: style.borderColor,
            color: style.color
          };
        });
        assert.equal(selectedAreaStyles.background, 'rgb(255, 255, 255)');
        assert.equal(selectedAreaStyles.borderColor, 'rgb(103, 197, 163)');
        assert.equal(selectedAreaStyles.color, 'rgb(36, 107, 82)');

        await page.locator('.brand-home').focus();
        await page.keyboard.press('Tab');
        const desktopKeyboardFocus = await page.evaluate(() => {
          const active = document.activeElement;
          if (!(active instanceof HTMLButtonElement)) return null;
          const style = getComputedStyle(active);
          return {
            label: active.getAttribute('aria-label') ?? active.innerText.trim(),
            visibleFocus: active.matches(':focus-visible'),
            outlineColor: style.outlineColor,
            outlineWidth: style.outlineWidth
          };
        });
        assert.deepEqual(desktopKeyboardFocus, {
          label: 'Open settings menu',
          visibleFocus: true,
          outlineColor: 'rgb(28, 88, 68)',
          outlineWidth: '2px'
        });
        await page.keyboard.press('Tab');
        await page.keyboard.press('Tab');
        await page.keyboard.press('Enter');
        await page.waitForFunction(() => document.querySelector('.utility-primary-button[aria-current="page"]')?.textContent?.includes('Focus'));
        await page.waitForTimeout(180);
        const selectedToolBackground = await page.locator('.utility-primary-button[aria-current="page"]').evaluate(
          element => getComputedStyle(element).backgroundColor
        );
        assert.equal(selectedToolBackground, 'rgb(229, 242, 235)');
        await page.locator('.focus-page').waitFor();
        const focusDesktopLayout = await page.locator('.focus-page').evaluate(focus => {
          const rect = focus.getBoundingClientRect();
          const heading = focus.querySelector<HTMLElement>('.dashboard-greeting h2');
          const headingStyle = heading ? getComputedStyle(heading) : null;
          return {
            width: rect.width,
            left: rect.left,
            right: rect.right,
            position: getComputedStyle(focus).position,
            overflowY: getComputedStyle(focus).overflowY,
            headingStyle: headingStyle && {
              fontFamily: headingStyle.fontFamily,
              fontSize: headingStyle.fontSize,
              fontWeight: headingStyle.fontWeight,
              letterSpacing: headingStyle.letterSpacing
            },
            navPosition: getComputedStyle(document.querySelector<HTMLElement>('.sticky-nav')!).position
          };
        });
        const desktopViewport = page.viewportSize();
        assert.ok(desktopViewport);
        assert.ok(focusDesktopLayout.width <= 920);
        assert.ok(focusDesktopLayout.left >= 0 && focusDesktopLayout.right <= desktopViewport.width);
        assert.equal(focusDesktopLayout.position, 'static');
        assert.equal(focusDesktopLayout.overflowY, 'visible');
        assert.deepEqual(focusDesktopLayout.headingStyle, todayGreetingStyle);
        assert.equal(focusDesktopLayout.navPosition, 'sticky');

        await page.keyboard.press('Escape');
        assert.equal(await page.locator('.focus-page').count(), 1,
          'Escape must not dismiss the desktop Focus page.');
        await page.locator('.utility-primary-button').filter({ hasText: 'Today' }).click();
        await page.locator('.home-dashboard .today-category-menu .menu-area')
          .filter({ hasText: 'Health & Fitness' })
          .click();
        await page.getByRole('tablist', { name: 'Health and Fitness' }).waitFor();
        await page.setViewportSize({ width: 390, height: 844 });
        const categoryTabs = page.getByRole('tablist', { name: 'Health and Fitness' });
        const categoryTabStyles = await categoryTabs.evaluate(element => {
          const selected = element.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]');
          const inactive = element.querySelector<HTMLElement>('[role="tab"][aria-selected="false"]');
          if (!selected || !inactive) throw new Error('Health category tabs are missing a selected or inactive tab.');
          const selectedStyle = getComputedStyle(selected);
          const inactiveStyle = getComputedStyle(inactive);
          return {
            display: getComputedStyle(element).display,
            width: element.getBoundingClientRect().width,
            borderRadius: getComputedStyle(element).borderRadius,
            background: getComputedStyle(element).backgroundColor,
            selectedLabel: selected.textContent?.trim(),
            selectedBackground: selectedStyle.backgroundColor,
            selectedBorderRadius: selectedStyle.borderRadius,
            selectedColor: selectedStyle.color,
            selectedHeight: selected.getBoundingClientRect().height,
            inactiveBackground: inactiveStyle.backgroundColor,
            inactiveColor: inactiveStyle.color
          };
        });
        assert.equal(categoryTabStyles.display, 'grid');
        assert.ok(categoryTabStyles.width > 0);
        assert.equal(categoryTabStyles.borderRadius, '14px');
        assert.equal(categoryTabStyles.background, 'rgb(247, 249, 247)');
        assert.equal(categoryTabStyles.selectedLabel, 'Foundations');
        assert.equal(categoryTabStyles.selectedBackground, 'rgb(255, 255, 255)');
        assert.equal(categoryTabStyles.selectedBorderRadius, '10px');
        assert.equal(categoryTabStyles.selectedColor, 'rgb(28, 88, 68)');
        assert.ok(categoryTabStyles.selectedHeight >= 42);
        assert.equal(categoryTabStyles.inactiveBackground, 'rgba(0, 0, 0, 0)');
        assert.equal(categoryTabStyles.inactiveColor, 'rgb(94, 107, 99)');
        await categoryTabs.getByRole('tab', { name: 'Foundations' }).focus();
        await page.keyboard.press('ArrowRight');
        await page.waitForFunction(() => {
          const tab = document.querySelector<HTMLElement>('.health-fitness-page [role="tablist"][aria-label="Health and Fitness"] [role="tab"][aria-selected="true"]');
          return tab?.textContent?.trim() === 'Today' && tab === document.activeElement;
        });
        await page.locator('.health-fitness-page [role="tablist"][aria-label="Health and Fitness"] [role="tab"][aria-selected="true"]')
          .evaluate(element => element.blur());

        await page.locator('.utility-primary-button').filter({ hasText: 'Today' }).click();
        await page.getByRole('tab', { name: 'Now', exact: true }).waitFor();
        const timeframeSizeToggle = page.locator('.app-head-settings-trigger');
        for (const textSize of ['small', 'medium', 'large'] as const) {
          for (let attempt = 0; attempt < 3; attempt += 1) {
            if (await timeframeSizeToggle.getAttribute('data-text-size') === textSize) break;
            await setPreviewTextSize(page, textSize);
          }
          assert.equal(await timeframeSizeToggle.getAttribute('data-text-size'), textSize);
          for (const viewportWidth of [375, 390, 430]) {
            await page.setViewportSize({ width: viewportWidth, height: 844 });
            await page.getByRole('button', { name: /^Pray for/ }).focus();
            await page.keyboard.press('Enter');
            const prayerDialog = page.locator('dialog.faith-prayer-session');
            await prayerDialog.waitFor();
            const activePrayerLayout = await prayerDialog.evaluate(dialog => {
              const surface = dialog.querySelector<HTMLElement>('.money-goal-dialog__surface');
              const title = dialog.querySelector<HTMLElement>('.faith-session-heading h1');
              const requestTitle = dialog.querySelector<HTMLElement>('.faith-session-card h2');
              const description = dialog.querySelector<HTMLElement>('.faith-session-card > p');
              const actions = [...dialog.querySelectorAll<HTMLButtonElement>('.faith-session-actions > button')];
              if (!surface || !title || !requestTitle || !description || actions.length !== 3) {
                throw new Error('Focused Prayer is missing the shared dialog surface, title, or actions.');
              }
              requestTitle.textContent = 'Synthetic request title for responsive text wrapping '.repeat(5);
              description.textContent = 'Synthetic prayer description for responsive text wrapping '.repeat(14);
              const badge = dialog.querySelector<HTMLElement>('.faith-session-person .person-badge-visual');
              const track = dialog.querySelector<HTMLElement>('.faith-session-track');
              const progressFill = track?.querySelector<HTMLElement>('span');
              const prayed = dialog.querySelector<HTMLButtonElement>('.faith-session-prayed');
              const secondary = actions[0];
              const dialogRect = dialog.getBoundingClientRect();
              const surfaceRect = surface.getBoundingClientRect();
              return {
                dialogWidth: dialogRect.width,
                dialogHeight: dialogRect.height,
                dialogBorder: getComputedStyle(dialog).borderTopWidth,
                dialogRadius: getComputedStyle(dialog).borderTopLeftRadius,
                dialogFont: getComputedStyle(dialog).fontSize,
                labelledBy: dialog.getAttribute('aria-labelledby'),
                titleId: title.id,
                surfacePadding: getComputedStyle(surface).padding,
                surfaceOverflow: getComputedStyle(surface).overflowY,
                surfaceScrollHeight: surface.scrollHeight,
                surfaceClientHeight: surface.clientHeight,
                titleFontSize: getComputedStyle(title).fontSize,
                requestTitleFontSize: getComputedStyle(requestTitle).fontSize,
                descriptionFontSize: getComputedStyle(description).fontSize,
                textScale: Number.parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--app-text-scale')),
                titleScrollWidth: title.scrollWidth,
                titleClientWidth: title.clientWidth,
                requestTitleScrollWidth: requestTitle.scrollWidth,
                requestTitleClientWidth: requestTitle.clientWidth,
                descriptionScrollWidth: description.scrollWidth,
                descriptionClientWidth: description.clientWidth,
                documentWidth: document.documentElement.scrollWidth,
                eyebrowColor: getComputedStyle(dialog.querySelector('.faith-eyebrow')!).color,
                badgeBorder: badge ? getComputedStyle(badge).borderTopColor : null,
                progressTrack: track ? getComputedStyle(track).backgroundColor : null,
                progressFill: progressFill ? getComputedStyle(progressFill).backgroundColor : null,
                prayedBackground: prayed ? getComputedStyle(prayed).backgroundColor : null,
                secondaryBorder: secondary ? getComputedStyle(secondary).borderTopColor : null,
                secondaryColor: secondary ? getComputedStyle(secondary).color : null,
                progressMax: dialog.querySelector('[role="progressbar"]')?.getAttribute('aria-valuemax'),
                actionHeights: actions.map(button => button.getBoundingClientRect().height),
                actionBounds: actions.map(button => {
                  const rect = button.getBoundingClientRect();
                  return { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom };
                }),
                surfaceBounds: {
                  left: surfaceRect.left,
                  right: surfaceRect.right,
                  top: surfaceRect.top,
                  bottom: surfaceRect.bottom
                },
                requestTitleText: requestTitle.textContent
              };
            });
            assert.equal(activePrayerLayout.dialogWidth, viewportWidth);
            assert.equal(activePrayerLayout.dialogHeight, 844);
            assert.equal(activePrayerLayout.dialogBorder, '0px');
            assert.equal(activePrayerLayout.dialogRadius, '0px');
            assert.equal(activePrayerLayout.labelledBy, 'today-prayer-session-title');
            assert.match(activePrayerLayout.surfacePadding, /18px/);
            assert.equal(activePrayerLayout.surfaceOverflow, 'auto');
            assert.ok(Math.abs(Number.parseFloat(activePrayerLayout.titleFontSize) - 19.2 * activePrayerLayout.textScale) < 0.1);
            assert.ok(Math.abs(Number.parseFloat(activePrayerLayout.requestTitleFontSize) - 19.2 * activePrayerLayout.textScale) < 0.1);
            assert.ok(Math.abs(Number.parseFloat(activePrayerLayout.descriptionFontSize) - 16.512 * activePrayerLayout.textScale) < 0.1);
            assert.ok(activePrayerLayout.titleScrollWidth <= activePrayerLayout.titleClientWidth);
            assert.ok(activePrayerLayout.requestTitleScrollWidth <= activePrayerLayout.requestTitleClientWidth);
            assert.ok(activePrayerLayout.descriptionScrollWidth <= activePrayerLayout.descriptionClientWidth);
            assert.ok(activePrayerLayout.documentWidth <= viewportWidth);
            assert.equal(activePrayerLayout.eyebrowColor, 'rgb(112, 90, 141)');
            assert.equal(activePrayerLayout.badgeBorder, 'rgb(210, 197, 223)');
            assert.equal(activePrayerLayout.progressTrack, 'rgb(240, 234, 245)');
            assert.equal(activePrayerLayout.progressFill, 'rgb(128, 98, 154)');
            assert.equal(activePrayerLayout.prayedBackground, 'rgb(128, 98, 154)');
            assert.equal(activePrayerLayout.secondaryBorder, 'rgb(222, 213, 231)');
            assert.equal(activePrayerLayout.secondaryColor, 'rgb(143, 125, 161)');
            assert.match(activePrayerLayout.progressMax ?? '', /^[1-9]\d*$/);
            assert.ok(activePrayerLayout.actionHeights.every(height => height >= 44));
            assert.ok(activePrayerLayout.actionBounds.every(bounds =>
              bounds.left >= activePrayerLayout.surfaceBounds.left
              && bounds.right <= activePrayerLayout.surfaceBounds.right
            ));
            assert.ok(activePrayerLayout.surfaceScrollHeight > activePrayerLayout.surfaceClientHeight);
            await prayerDialog.locator('.faith-session-prayed').scrollIntoViewIfNeeded();
            const reachableActionBounds = await prayerDialog.evaluate(dialog => {
              const surface = dialog.querySelector<HTMLElement>('.money-goal-dialog__surface');
              if (!surface) throw new Error('Focused Prayer dialog surface is missing.');
              const surfaceBounds = surface.getBoundingClientRect();
              return [...dialog.querySelectorAll<HTMLElement>('.faith-session-actions > button')].map(button => {
                const bounds = button.getBoundingClientRect();
                return bounds.top >= surfaceBounds.top && bounds.bottom <= surfaceBounds.bottom;
              });
            });
            assert.ok(reachableActionBounds.every(Boolean));
            assert.ok(activePrayerLayout.requestTitleText);
            const backButton = prayerDialog.getByRole('button', { name: 'Back' });
            const skipButton = prayerDialog.getByRole('button', { name: 'Skip' });
            const initialProgress = (await prayerDialog.locator('.faith-session-progress').textContent())?.trim();
            const singleRequest = initialProgress === 'Request 1 of 1';
            assert.equal(await backButton.isDisabled(), true);
            assert.equal(await skipButton.isDisabled(), singleRequest);
            const disabledBackPalette = await backButton.evaluate(button => {
              const style = getComputedStyle(button);
              return {
                background: style.backgroundColor,
                border: style.borderTopColor,
                color: style.color
              };
            });
            assert.deepEqual(disabledBackPalette, {
              background: 'rgb(250, 248, 252)',
              border: 'rgb(222, 213, 231)',
              color: 'rgb(143, 125, 161)'
            });
            await backButton.hover();
            assert.equal(await backButton.evaluate(button => getComputedStyle(button).backgroundColor), 'rgb(250, 248, 252)');
            await page.keyboard.press('ArrowLeft');
            assert.equal((await prayerDialog.locator('.faith-session-progress').textContent())?.trim(), initialProgress);

            if (singleRequest) {
              assert.equal(initialProgress, 'Request 1 of 1');
              assert.deepEqual(await skipButton.evaluate(button => {
                const style = getComputedStyle(button);
                return {
                  background: style.backgroundColor,
                  border: style.borderTopColor,
                  color: style.color
                };
              }), disabledBackPalette);
              await skipButton.hover();
              assert.equal(await skipButton.evaluate(button => getComputedStyle(button).backgroundColor), 'rgb(250, 248, 252)');
              const disabledSkipBounds = await skipButton.boundingBox();
              if (!disabledSkipBounds) throw new Error('Cannot measure the disabled Prayer Skip button.');
              await page.touchscreen.tap(
                disabledSkipBounds.x + disabledSkipBounds.width / 2,
                disabledSkipBounds.y + disabledSkipBounds.height / 2
              );
              await page.keyboard.press('ArrowRight');
              assert.equal((await prayerDialog.locator('.faith-session-progress').textContent())?.trim(), initialProgress);

              await prayerDialog.getByRole('button', { name: 'End session' }).focus();
              await page.keyboard.press('Tab');
              const prayedFocus = await prayerDialog.evaluate(() => ({
                name: document.activeElement?.textContent?.trim(),
                focusVisible: document.activeElement instanceof HTMLElement && document.activeElement.matches(':focus-visible'),
                outline: document.activeElement instanceof HTMLElement ? getComputedStyle(document.activeElement).outlineWidth : null
              }));
              assert.equal(prayedFocus.name, 'Prayed');
              assert.equal(prayedFocus.focusVisible, true);
              assert.equal(prayedFocus.outline, '3px');
              await page.keyboard.press('Shift+Tab');
              assert.equal((await prayerDialog.evaluate(() => document.activeElement?.textContent?.trim())), 'End session');
            } else {
              assert.equal(initialProgress, 'Request 1 of 2');
              assert.equal(await skipButton.isDisabled(), false);
              await skipButton.click();
              await prayerDialog.getByText('Request 2 of 2').waitFor();
              assert.equal(await backButton.isDisabled(), false);
              assert.equal(await skipButton.isDisabled(), true);
              assert.deepEqual(await skipButton.evaluate(button => {
                const style = getComputedStyle(button);
                return {
                  background: style.backgroundColor,
                  border: style.borderTopColor,
                  color: style.color
                };
              }), disabledBackPalette);
              await skipButton.hover();
              assert.equal(await skipButton.evaluate(button => getComputedStyle(button).backgroundColor), 'rgb(250, 248, 252)');
              await page.keyboard.press('ArrowRight');
              assert.ok(await prayerDialog.getByText('Request 2 of 2').isVisible());
              await backButton.hover();
              await page.waitForTimeout(180);
              assert.equal(await backButton.evaluate(button => getComputedStyle(button).backgroundColor), 'rgb(230, 220, 238)');
              const backBounds = await backButton.boundingBox();
              if (!backBounds) throw new Error('Cannot measure the active Prayer Back button.');
              await page.mouse.move(backBounds.x + backBounds.width / 2, backBounds.y + backBounds.height / 2);
              await page.mouse.down();
              await page.waitForTimeout(180);
              assert.equal(await backButton.evaluate(button => getComputedStyle(button).backgroundColor), 'rgb(220, 206, 232)');
              await page.mouse.up();

              await prayerDialog.getByText('Request 1 of 2').waitFor();
              assert.equal(await backButton.isDisabled(), true);
              await skipButton.tap();
              await prayerDialog.getByText('Request 2 of 2').waitFor();
              await backButton.tap();
              await prayerDialog.getByText('Request 1 of 2').waitFor();
              await page.keyboard.press('ArrowLeft');
              assert.ok(await prayerDialog.getByText('Request 1 of 2').isVisible());

              await prayerDialog.getByRole('button', { name: 'End session' }).focus();
              await page.keyboard.press('Tab');
              const skipFocus = await prayerDialog.evaluate(() => ({
                name: document.activeElement?.textContent?.trim(),
                focusVisible: document.activeElement instanceof HTMLElement && document.activeElement.matches(':focus-visible'),
                outline: document.activeElement instanceof HTMLElement ? getComputedStyle(document.activeElement).outlineWidth : null
              }));
              assert.equal(skipFocus.name, 'Skip');
              assert.equal(skipFocus.focusVisible, true);
              assert.equal(skipFocus.outline, '3px');
              await page.keyboard.press('Shift+Tab');
              const endFocus = await prayerDialog.evaluate(() => ({
                name: document.activeElement?.textContent?.trim(),
                focusVisible: document.activeElement instanceof HTMLElement && document.activeElement.matches(':focus-visible'),
                outline: document.activeElement instanceof HTMLElement ? getComputedStyle(document.activeElement).outlineWidth : null
              }));
              assert.equal(endFocus.name, 'End session');
              assert.equal(endFocus.focusVisible, true);
              assert.equal(endFocus.outline, '3px');
              await page.keyboard.press('ArrowRight');
              await prayerDialog.getByText('Request 2 of 2').waitFor();
              await prayerDialog.getByRole('button', { name: 'End session' }).focus();
              await page.keyboard.press('Tab');
              const backFocus = await prayerDialog.evaluate(() => ({
                name: document.activeElement?.textContent?.trim(),
                focusVisible: document.activeElement instanceof HTMLElement && document.activeElement.matches(':focus-visible'),
                outline: document.activeElement instanceof HTMLElement ? getComputedStyle(document.activeElement).outlineWidth : null,
                outlineColor: document.activeElement instanceof HTMLElement ? getComputedStyle(document.activeElement).outlineColor : null
              }));
              assert.equal(backFocus.name, 'Back');
              assert.equal(backFocus.focusVisible, true);
              assert.equal(backFocus.outline, '3px');
              assert.equal(backFocus.outlineColor, 'rgb(112, 90, 141)');
              await page.keyboard.press('Tab');
              const prayedFocus = await prayerDialog.evaluate(() => ({
                name: document.activeElement?.textContent?.trim(),
                focusVisible: document.activeElement instanceof HTMLElement && document.activeElement.matches(':focus-visible'),
                outline: document.activeElement instanceof HTMLElement ? getComputedStyle(document.activeElement).outlineWidth : null
              }));
              assert.equal(prayedFocus.name, 'Prayed');
              assert.equal(prayedFocus.focusVisible, true);
              assert.equal(prayedFocus.outline, '3px');
            }

            await prayerDialog.getByRole('button', { name: 'End session' }).click();
            await prayerDialog.getByRole('heading', { name: 'Prayer session ended' }).waitFor();
            const headingFocus = await prayerDialog.evaluate(dialog => {
              const title = dialog.querySelector<HTMLElement>('.faith-session-complete h1');
              if (!title) throw new Error('Prayer completion title is missing.');
              const style = getComputedStyle(title);
              return {
                focused: document.activeElement === title,
                outlineStyle: style.outlineStyle,
                boxShadow: style.boxShadow
              };
            });
            assert.equal(headingFocus.focused, true);
            assert.equal(headingFocus.outlineStyle, 'none');
            assert.equal(headingFocus.boxShadow, 'none');
            await page.keyboard.press('Tab');
            const endedLayout = await prayerDialog.evaluate(dialog => {
              const surface = dialog.querySelector<HTMLElement>('.money-goal-dialog__surface');
              const title = dialog.querySelector<HTMLElement>('.faith-session-complete h1');
              const finish = dialog.querySelector<HTMLButtonElement>('.faith-session-close');
              if (!surface || !title || !finish) throw new Error('Ended Prayer screen is missing its title or Finish action.');
              return {
                border: getComputedStyle(dialog).borderTopWidth,
                titleSize: getComputedStyle(title).fontSize,
                finishHeight: finish.getBoundingClientRect().height,
                finishBottom: finish.getBoundingClientRect().bottom,
                surfaceBottom: surface.getBoundingClientRect().bottom,
                cardBackground: getComputedStyle(dialog.querySelector('.faith-session-complete__card')!).backgroundColor,
                finishBorder: getComputedStyle(finish).borderTopColor,
                finishColor: getComputedStyle(finish).color,
                finishFocused: document.activeElement === finish,
                finishFocusVisible: finish.matches(':focus-visible'),
                finishFocusStyle: getComputedStyle(finish).outlineStyle,
                finishFocusWidth: getComputedStyle(finish).outlineWidth,
                summary: dialog.querySelector('.faith-session-complete p')?.textContent?.trim()
              };
            });
            assert.equal(endedLayout.border, '0px');
            assert.ok(Math.abs(Number.parseFloat(endedLayout.titleSize) - 19.2 * activePrayerLayout.textScale) < 0.1);
            assert.ok(endedLayout.finishHeight >= 44);
            assert.ok(endedLayout.finishBottom <= endedLayout.surfaceBottom);
            assert.equal(endedLayout.cardBackground, 'rgb(255, 255, 255)');
            assert.equal(endedLayout.finishBorder, 'rgb(210, 197, 223)');
            assert.equal(endedLayout.finishColor, 'rgb(112, 90, 141)');
            assert.equal(endedLayout.finishFocused, true);
            assert.equal(endedLayout.finishFocusVisible, true);
            assert.equal(endedLayout.finishFocusStyle, 'solid');
            assert.equal(endedLayout.finishFocusWidth, '3px');
            assert.equal(endedLayout.summary, 'You marked 0 requests prayed.');
            await prayerDialog.getByRole('button', { name: 'Finish' }).click();
            await prayerDialog.waitFor({ state: 'detached' });
            assert.equal(await page.evaluate(() => (
              document.activeElement instanceof HTMLElement
              &&               document.activeElement.matches('[data-prayer-session-start]')
            )), true);
            for (const viewName of ['Now', 'Flexible', 'All today'] as const) {
              const tab = page.getByRole('tab', { name: viewName, exact: true });
              await tab.click();
              if (viewName !== 'Now') {
                await page.evaluate(targetView => {
                  let surface = document.querySelector<HTMLElement>('#timeframe-browser-fixture');
                  if (!surface) {
                    surface = document.createElement('div');
                    surface.id = 'timeframe-browser-fixture';
                    surface.className = 'home-dashboard today-plan-section';
                    document.body.append(surface);
                  }
                  Object.assign(surface.style, {
                    position: 'fixed',
                    top: '0',
                    left: '0',
                    width: `${window.innerWidth}px`,
                    padding: '16px',
                    boxSizing: 'border-box',
                    opacity: '0',
                    pointerEvents: 'none',
                    zIndex: '-1'
                  });
                  surface.replaceChildren();
                  const controls = document.createElement('div');
                  controls.className = 'today-plan__controls';
                  const tabs = document.createElement('div');
                  tabs.className = 'faith-practice-tabs home-plan-type-tabs browser-test-timeframe-tabs';
                  tabs.setAttribute('role', 'tablist');
                  for (const label of ['Now', 'Flexible', 'All today']) {
                    const tab = document.createElement('button');
                    tab.type = 'button';
                    tab.textContent = label;
                    tabs.append(tab);
                  }
                  controls.append(tabs);
                  const groupsContainer = document.createElement('div');
                  const isAllToday = targetView === 'All today';
                  groupsContainer.className = isAllToday
                    ? 'today-plan__accordion-groups today-plan__agenda-rail today-plan__agenda-rail--all-today'
                    : 'today-plan__agenda-rail today-plan__agenda-rail--flexible';
                  surface.append(controls, groupsContainer);
                  const groupFixtures = [
                    ['Anytime', 'On your schedule'],
                    ['All-day', 'Throughout the day']
                  ] as const;
                  const makeRhythmCard = () => {
                    const card = document.createElement('article');
                    card.className = 'today-rhythm-details-dialog today-rhythm-details-dialog--inline browser-test-rhythm-card';
                    card.style.height = '80px';
                    const cardSurface = document.createElement('div');
                    cardSurface.className = 'today-rhythm-details__surface';
                    const cardHeader = document.createElement('header');
                    cardHeader.className = 'today-rhythm-details__header';
                    const titleGroup = document.createElement('div');
                    titleGroup.className = 'today-rhythm-details__title-group';
                    const titleCopy = document.createElement('div');
                    titleCopy.className = 'today-rhythm-details__title-copy';
                    const titleScoreRow = document.createElement('div');
                    titleScoreRow.className = 'today-rhythm-details__title-score-row';
                    const rhythmTitle = document.createElement('h3');
                    rhythmTitle.textContent = 'Take a walk';
                    titleScoreRow.append(rhythmTitle);
                    titleCopy.append(titleScoreRow);
                    titleGroup.append(titleCopy);
                    cardHeader.append(titleGroup);
                    cardSurface.append(cardHeader);
                    card.append(cardSurface);
                    return card;
                  };
                  for (const [index, [titleText, rangeText]] of groupFixtures.entries()) {
                    const group = document.createElement('section');
                    const expanded = !isAllToday || index === 0;
                    group.className = `today-plan__agenda-group${isAllToday ? ' today-plan__accordion-group' : ' today-plan__flexible-group'} today-plan__agenda-group--${expanded ? 'expanded' : 'collapsed'}`;
                    const header = document.createElement('h4');
                    header.className = `today-timeframe-header today-timeframe-header--${expanded ? 'expanded' : 'collapsed'}`;
                    const content = document.createElement('span');
                    content.className = 'today-timeframe-header__content';
                    const titleRow = document.createElement('span');
                    titleRow.className = 'today-timeframe-header__title-row';
                    const title = document.createElement('span');
                    title.className = 'today-plan__view-heading';
                    title.textContent = titleText;
                    const meta = document.createElement('span');
                    meta.className = 'today-timeframe-header__meta';
                    const progress = document.createElement('span');
                    progress.className = 'today-timeframe-header__progress';
                    progress.textContent = '0 of 1';
                    if (isAllToday) progress.setAttribute('aria-hidden', 'true');
                    meta.append(progress);
                    titleRow.append(title, meta);
                    const range = document.createElement('span');
                    range.className = 'today-timeframe-header__range';
                    range.textContent = rangeText;
                    content.append(titleRow, range);
                    let accordionPanel: HTMLElement | null = null;
                    if (isAllToday) {
                      const disclosure = document.createElement('button');
                      const disclosureId = `synthetic-timeframe-${index}-disclosure`;
                      const panelId = `synthetic-timeframe-${index}-panel`;
                      disclosure.type = 'button';
                      disclosure.id = disclosureId;
                      disclosure.className = 'today-timeframe-header__disclosure';
                      disclosure.setAttribute('aria-label', `${titleText}, ${rangeText}, 0 of 1 tended`);
                      disclosure.setAttribute('aria-expanded', index === 0 ? 'true' : 'false');
                      disclosure.setAttribute('aria-controls', panelId);
                      const marker = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
                      marker.classList.add('today-plan__agenda-marker', `today-plan__agenda-marker--${expanded ? 'expanded' : 'collapsed'}`);
                      marker.setAttribute('viewBox', '0 0 20 20');
                      marker.setAttribute('aria-hidden', 'true');
                      const circle = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
                      circle.setAttribute('cx', '10');
                      circle.setAttribute('cy', '10');
                      circle.setAttribute('r', '9');
                      const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
                      path.setAttribute('d', expanded ? 'M6 10h8' : 'M6 10h8M10 6v8');
                      marker.append(circle, path);
                      disclosure.append(marker, content);
                      header.append(disclosure);
                      accordionPanel = document.createElement('div');
                      accordionPanel.id = panelId;
                      accordionPanel.className = 'today-plan__accordion-panel';
                      accordionPanel.setAttribute('role', 'region');
                      accordionPanel.setAttribute('aria-labelledby', disclosureId);
                      if (index !== 0) accordionPanel.hidden = true;
                      const panelContent = document.createElement('div');
                      panelContent.className = 'today-plan__accordion-panel-content current-plan-item-group';
                      panelContent.append(makeRhythmCard());
                      accordionPanel.append(panelContent);
                    } else {
                      header.append(content);
                    }
                    const rhythmGroup = accordionPanel ?? document.createElement('div');
                    rhythmGroup.classList.add('current-plan-item-group');
                    if (!isAllToday) rhythmGroup.append(makeRhythmCard());
                    group.append(header, rhythmGroup);
                    groupsContainer.append(group);
                  }
                }, viewName);
              }
              const snapshot = await page.evaluate(targetView => {
                const liveSurface = document.querySelector<HTMLElement>('.today-plan-section');
                const liveRail = liveSurface?.querySelector<HTMLElement>('.today-plan__agenda-rail');
                const liveRailRect = liveRail?.getBoundingClientRect();
                const liveRailStyle = liveRail ? getComputedStyle(liveRail, '::before') : null;
                const liveGroups = liveRail
                  ? [...liveRail.children].filter((child): child is HTMLElement =>
                    child instanceof HTMLElement && child.classList.contains('today-plan__agenda-group')
                  )
                  : [];
                const liveHeaders = liveGroups.map(group =>
                  group.querySelector<HTMLElement>('.today-timeframe-header')
                ).filter((item): item is HTMLElement => Boolean(item));
                const liveRailTop = liveRailRect && liveRailStyle
                  ? liveRailRect.top + Number.parseFloat(liveRailStyle.top)
                  : null;
                const liveFirstDotCenter = liveHeaders[0]
                  ? liveHeaders[0].getBoundingClientRect().top + liveHeaders[0].getBoundingClientRect().height / 2
                  : null;
                const liveLastDotCenter = liveHeaders.at(-1)
                  ? liveHeaders.at(-1)!.getBoundingClientRect().top + liveHeaders.at(-1)!.getBoundingClientRect().height / 2
                  : null;
                const surface = targetView === 'Now'
                  ? document.querySelector<HTMLElement>('.today-plan-section')
                  : document.querySelector<HTMLElement>('#timeframe-browser-fixture');
                const nowGroup = targetView === 'Now'
                  ? surface?.querySelector<HTMLElement>('.today-plan__agenda-group')
                  : null;
                if (
                  targetView === 'Now'
                  && nowGroup
                  && !nowGroup.querySelector('.today-rhythm-details-dialog--inline .today-rhythm-details__header h3')
                ) {
                  nowGroup.querySelector('.today-plan__empty-rhythms')?.remove();
                  const card = document.createElement('article');
                  card.className = 'today-rhythm-details-dialog today-rhythm-details-dialog--inline browser-test-rhythm-card';
                  const cardHeader = document.createElement('header');
                  cardHeader.className = 'today-rhythm-details__header';
                  const titleGroup = document.createElement('div');
                  titleGroup.className = 'today-rhythm-details__title-group';
                  const rhythmTitle = document.createElement('h3');
                  rhythmTitle.textContent = 'Take a walk';
                  titleGroup.append(rhythmTitle);
                  cardHeader.append(titleGroup);
                  card.append(cardHeader);
                  let itemGroup = nowGroup.querySelector<HTMLElement>('.current-plan-item-group');
                  if (!itemGroup) {
                    itemGroup = document.createElement('div');
                    itemGroup.className = 'current-plan-item-group';
                    nowGroup.append(itemGroup);
                  }
                  itemGroup.append(card);
                }
                const header = surface?.querySelector<HTMLElement>('.today-plan__agenda-group .today-timeframe-header')
                ?? surface?.querySelector<HTMLElement>('.today-timeframe-header');
                const title = header?.querySelector<HTMLElement>('.today-plan__view-heading');
                const range = header?.querySelector<HTMLElement>('.today-timeframe-header__range');
                const meta = header?.querySelector<HTMLElement>('.today-timeframe-header__meta');
                const progress = header?.querySelector<HTMLElement>('.today-timeframe-header__progress');
                const disclosure = header?.querySelector<HTMLButtonElement>('.today-timeframe-header__disclosure');
                const agendaRail = surface?.querySelector<HTMLElement>('.today-plan__agenda-rail');
                const railLineStyle = agendaRail ? getComputedStyle(agendaRail, '::before') : null;
                const tabs = surface?.querySelector<HTMLElement>('.home-plan-type-tabs');
                const headerRect = header?.getBoundingClientRect();
                const tabsRect = tabs?.getBoundingClientRect();
                const agendaRailRect = agendaRail?.getBoundingClientRect();
                const headerDotStyle = header ? getComputedStyle(header, '::before') : null;
                const marker = header?.querySelector<SVGSVGElement>('.today-plan__agenda-marker');
                const markerCircle = marker?.querySelector('circle');
                const markerPath = marker?.querySelector('path');
                const markerCircleStyle = markerCircle ? getComputedStyle(markerCircle) : null;
                const markerPathStyle = markerPath ? getComputedStyle(markerPath) : null;
                const markerRect = marker?.getBoundingClientRect();
                const disclosureRect = disclosure?.getBoundingClientRect();
                if (!header || !title || !range || !meta || !progress) {
                  throw new Error(`Today ${targetView} timeframe header is incomplete: ${JSON.stringify({
                    header: Boolean(header),
                    title: Boolean(title),
                    range: Boolean(range),
                    meta: Boolean(meta),
                    progress: Boolean(progress)
                  })}`);
                }
                const titleStyle = getComputedStyle(title);
                const rangeStyle = getComputedStyle(range);
                const progressStyle = getComputedStyle(progress);
                const content = header.querySelector<HTMLElement>('.today-timeframe-header__content');
                const contentStyle = content ? getComputedStyle(content) : null;
                const titleRect = title.getBoundingClientRect();
                const rangeRect = range.getBoundingClientRect();
                const progressRect = progress.getBoundingClientRect();
                const metaRect = meta.getBoundingClientRect();
                const groupSelector = targetView === 'Flexible'
                  ? '.today-plan__flexible-group'
                  : '.today-plan__accordion-group';
                const groups = [...(surface?.querySelectorAll<HTMLElement>(groupSelector) ?? [])];
                const results = document.querySelector<HTMLElement>('.today-plan__results');
                const nextHeader = groups[1]?.querySelector<HTMLElement>('.today-timeframe-header');
                const nextTitle = nextHeader?.querySelector<HTMLElement>('.today-plan__view-heading');
                const nextRange = nextHeader?.querySelector<HTMLElement>('.today-timeframe-header__range');
                const nextPanel = groups[0]?.querySelector<HTMLElement>('.today-plan__accordion-panel-content');
                const rhythmCard = nextPanel?.querySelector<HTMLElement>('.browser-test-rhythm-card');
                const firstGroupHeader = groups[0]?.querySelector<HTMLElement>('.today-timeframe-header');
                const collapsedGroup = groups[1];
                const collapsedHeader = collapsedGroup?.querySelector<HTMLElement>('.today-timeframe-header');
                const collapsedTitle = collapsedHeader?.querySelector<HTMLElement>('.today-plan__view-heading');
                const collapsedRange = collapsedHeader?.querySelector<HTMLElement>('.today-timeframe-header__range');
                const collapsedPanel = collapsedGroup?.querySelector<HTMLElement>('.today-plan__accordion-panel');
                const collapsedPanelWasHidden = collapsedPanel?.hidden ?? false;
                if (collapsedPanel) collapsedPanel.hidden = false;
                const collapsedCardTitle = collapsedGroup?.querySelector<HTMLElement>('.today-rhythm-details-dialog--inline .today-rhythm-details__header h3');
                const collapsedCard = collapsedCardTitle?.closest<HTMLElement>('.today-rhythm-details-dialog--inline');
                const collapsedTitleRect = collapsedTitle?.getBoundingClientRect();
                const collapsedRangeRect = collapsedRange?.getBoundingClientRect();
                const collapsedTitleStyle = collapsedTitle ? getComputedStyle(collapsedTitle) : null;
                const collapsedRangeStyle = collapsedRange ? getComputedStyle(collapsedRange) : null;
                const collapsedCardTitleRect = collapsedCardTitle?.getBoundingClientRect();
                const collapsedCardRect = collapsedCard?.getBoundingClientRect();
                if (collapsedPanel) collapsedPanel.hidden = collapsedPanelWasHidden;
                const cardTitle = targetView === 'Now'
                  ? surface?.querySelector<HTMLElement>('.today-plan__agenda-group .today-rhythm-details-dialog--inline .today-rhythm-details__header h3')
                  : groups[0]?.querySelector<HTMLElement>('.today-rhythm-details-dialog--inline .today-rhythm-details__header h3');
                const nextTitleRect = nextTitle?.getBoundingClientRect();
                const nextRangeRect = nextRange?.getBoundingClientRect();
                const cardTitleRect = cardTitle?.getBoundingClientRect();
                const card = cardTitle?.closest<HTMLElement>('.today-rhythm-details-dialog--inline');
                const cardRect = card?.getBoundingClientRect();
                const actualControls = document.querySelector<HTMLElement>('.today-plan__controls');
                const actualFirstHeader = results?.querySelector<HTMLElement>('.today-timeframe-header');
                return {
                  headerBackground: getComputedStyle(header).backgroundColor,
                  headerRadius: getComputedStyle(header).borderRadius,
                  headerDotColor: markerCircleStyle?.fill ?? getComputedStyle(header, '::before').backgroundColor,
                  railLineWidth: agendaRail ? getComputedStyle(agendaRail, '::before').width : null,
                  railLineCenter: agendaRailRect && agendaRail
                    ? agendaRailRect.left + Number.parseFloat(getComputedStyle(agendaRail, '::before').left)
                    : null,
                  tabBarLeft: tabsRect?.left ?? null,
                  agendaContentInset: agendaRail ? Number.parseFloat(getComputedStyle(agendaRail).paddingInlineStart) : null,
                  headerLeft: headerRect?.left ?? null,
                  headerDotCenter: markerRect
                    ? markerRect.left + markerRect.width / 2
                    : headerRect && agendaRail && headerDotStyle
                      ? headerRect.left
                        + Number.parseFloat(headerDotStyle.left)
                        + Number.parseFloat(headerDotStyle.width) / 2
                      : null,
                  titleSize: Number.parseFloat(titleStyle.fontSize),
                  titleWeight: titleStyle.fontWeight,
                  rangeSize: Number.parseFloat(rangeStyle.fontSize),
                  progressSize: Number.parseFloat(progressStyle.fontSize),
                  progressBackground: progressStyle.backgroundColor,
                  progressRadius: progressStyle.borderRadius,
                  progressText: progress.textContent?.trim(),
                  progressRightGap: metaRect.right - progressRect.right,
                  titleRight: titleRect.right,
                  progressLeft: progressRect.left,
                  disclosure: Boolean(disclosure),
                  marker: Boolean(marker),
                  togglePath: markerPath?.getAttribute('d') ?? null,
                  toggleWidth: markerRect?.width ?? null,
                  toggleHeight: markerRect?.height ?? null,
                  toggleFill: markerCircleStyle?.fill ?? null,
                  toggleStroke: markerPathStyle?.stroke ?? null,
                  railLineColor: railLineStyle?.backgroundColor ?? null,
                  toggleStrokeWidth: markerPathStyle?.strokeWidth ?? null,
                  titleColor: titleStyle.color,
                  disclosureHeight: disclosure?.getBoundingClientRect().height ?? null,
                  disclosureLeft: disclosureRect?.left ?? null,
                  disclosureRight: disclosureRect?.right ?? null,
                  markerLeft: markerRect?.left ?? null,
                  markerRight: markerRect?.right ?? null,
                  expanded: disclosure?.getAttribute('aria-expanded') ?? null,
                  panelId: disclosure?.getAttribute('aria-controls') ?? null,
                  groupDivider: groups[1] ? getComputedStyle(groups[1]).borderTopWidth : null,
                  groupPaddingTop: groups[1] ? getComputedStyle(groups[1]).paddingTop : null,
                  expandedCardGap: nextHeader && rhythmCard
                    ? nextHeader.getBoundingClientRect().top - rhythmCard.getBoundingClientRect().bottom
                    : null,
                  expandedHeaderCardGap: firstGroupHeader && rhythmCard
                    ? rhythmCard.getBoundingClientRect().top - firstGroupHeader.getBoundingClientRect().bottom
                    : null,
                  expandedRangeBelowTitle: rangeRect && titleRect
                    ? rangeRect.top >= titleRect.bottom - 1
                    : null,
                  titleTextInset: contentStyle ? Number.parseFloat(contentStyle.paddingInlineStart) + Number.parseFloat(titleStyle.paddingInlineStart) : null,
                  rangeTextInset: contentStyle ? Number.parseFloat(contentStyle.paddingInlineStart) + Number.parseFloat(rangeStyle.paddingInlineStart) : null,
                  cardTitleLeft: cardTitleRect?.left ?? null,
                  cardLeft: cardRect?.left ?? null,
                  headerToCardGap: headerRect && cardRect
                    ? cardRect.top - headerRect.bottom
                    : null,
                  headerTitleTextLeft: titleRect.left + Number.parseFloat(titleStyle.paddingInlineStart),
                  headerRangeTextLeft: rangeRect.left + Number.parseFloat(rangeStyle.paddingInlineStart),
                  cardContentPadding: card
                    ? Number.parseFloat(getComputedStyle(card).getPropertyValue('--rhythm-details-horizontal-padding'))
                    : null,
                  cardTextInset: cardRect && cardTitleRect ? cardTitleRect.left - cardRect.left : null,
                  collapsedTitleTextLeft: collapsedTitleRect && collapsedTitleStyle
                    ? collapsedTitleRect.left + Number.parseFloat(collapsedTitleStyle.paddingInlineStart)
                    : null,
                  collapsedCardTitleLeft: collapsedCardTitleRect?.left ?? null,
                  collapsedRangeTextLeft: collapsedRangeRect && collapsedRangeStyle
                    ? collapsedRangeRect.left + Number.parseFloat(collapsedRangeStyle.paddingInlineStart)
                    : null,
                  collapsedCardTextInset: collapsedCardRect && collapsedCardTitleRect
                    ? collapsedCardTitleRect.left - collapsedCardRect.left
                    : null,
                  collapsedRangeBelowTitle: collapsedRangeRect && collapsedTitleRect
                    ? collapsedRangeRect.top >= collapsedTitleRect.bottom - 1
                    : null,
                  collapsedTitleRangeSameLine: nextTitleRect && nextRangeRect
                    ? Math.abs((nextTitleRect.top + nextTitleRect.bottom) / 2 - (nextRangeRect.top + nextRangeRect.bottom) / 2) < 2
                    : null,
                  resultsPaddingTop: results ? getComputedStyle(results).paddingTop : null,
                  actualControlToHeader: actualControls && actualFirstHeader
                    ? actualFirstHeader.getBoundingClientRect().top - actualControls.getBoundingClientRect().bottom
                    : null,
                  documentWidth: document.documentElement.scrollWidth,
                  viewportWidth: window.innerWidth,
                  scale: Number.parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--app-text-scale')),
                  liveGroupCount: liveGroups.length,
                  liveRailDisplay: liveRailStyle?.display ?? null,
                  liveRailVisible: Boolean(liveRail && liveRailStyle
                    && liveRailStyle.display !== 'none'
                    && Number.parseFloat(liveRailStyle.height) > 0),
                  liveRailLeft: liveRailRect && liveRail ? liveRailRect.left + Number.parseFloat(getComputedStyle(liveRail, '::before').left) : null,
                  liveRailTop,
                  liveRailHeight: liveRailStyle ? Number.parseFloat(liveRailStyle.height) : null,
                  liveFirstDotCenter,
                  liveLastDotCenter
                };
              }, viewName);
              const expectedTitleSize = 20 * snapshot.scale * 0.65;
              const expectedRangeSize = 20 * snapshot.scale * 0.6;
              const expectedProgressSize = 20 * snapshot.scale * 0.6;
              assert.equal(snapshot.headerBackground, 'rgb(242, 243, 242)', `${viewName} ${viewportWidth}px ${textSize}`);
              assert.equal(snapshot.headerRadius, '10px', `${viewName} ${viewportWidth}px ${textSize}`);
              assert.notEqual(snapshot.tabBarLeft, null);
              if (viewName === 'Now') {
                assert.equal(snapshot.railLineWidth, null);
                assert.equal(snapshot.agendaContentInset, null);
                assert.equal(snapshot.headerDotCenter, null);
                assert.equal(snapshot.marker, false);
                assert.equal(snapshot.liveRailVisible, false);
                assert.ok(Math.abs((snapshot.headerLeft ?? 0) - (snapshot.cardLeft ?? 0)) < 1,
                  `Now must not retain an agenda rail gutter at ${viewportWidth}px / ${textSize}.`);
              } else {
                assert.equal(snapshot.railLineWidth, '1px');
                assert.ok(
                  Math.abs((snapshot.railLineCenter ?? 0) - (snapshot.tabBarLeft ?? 0) - (viewName === 'All today' ? 4 : 0)) < 0.5
                );
                assert.equal(snapshot.agendaContentInset, 20);
                assert.equal(snapshot.headerLeft, (snapshot.tabBarLeft ?? 0) + 20);
                assert.ok(Math.abs((snapshot.headerDotCenter ?? 0) - (snapshot.railLineCenter ?? 0)) < 0.5);
              }
              if (viewName === 'Flexible') {
                assert.equal(snapshot.marker, false);
                assert.equal(snapshot.headerDotColor, 'rgb(36, 107, 82)');
              }
              assert.ok(Math.abs(snapshot.titleSize - expectedTitleSize) < 0.1);
              assert.equal(snapshot.titleWeight, '600');
              assert.ok(Math.abs(snapshot.rangeSize - expectedRangeSize) < 0.1);
              assert.ok(Math.abs(snapshot.progressSize - expectedProgressSize) < 0.1);
              assert.equal(snapshot.progressBackground, 'rgb(241, 242, 242)');
              assert.equal(snapshot.progressRadius, '999px');
              assert.match(snapshot.progressText ?? '', /^\d+ of \d+$/);
              assert.ok(snapshot.progressRightGap >= 0 && snapshot.progressRightGap < 40);
              assert.ok(snapshot.titleRight <= snapshot.progressLeft);
              assert.equal(snapshot.titleTextInset, snapshot.cardTextInset);
              assert.equal(snapshot.rangeTextInset, snapshot.cardTextInset);
              assert.ok(
                Math.abs((snapshot.headerTitleTextLeft ?? 0) - (snapshot.cardTitleLeft ?? 0)) < 0.5,
                `${viewName} ${viewportWidth}px ${textSize}: header title at ${snapshot.headerTitleTextLeft}px, Rhythm title at ${snapshot.cardTitleLeft}px`
              );
              if (snapshot.expandedRangeBelowTitle === true) {
                assert.ok(
                  Math.abs((snapshot.headerRangeTextLeft ?? 0) - (snapshot.cardTitleLeft ?? 0)) < 0.5,
                  `${viewName} ${viewportWidth}px ${textSize}: header range at ${snapshot.headerRangeTextLeft}px, Rhythm title at ${snapshot.cardTitleLeft}px`
                );
              }
              assert.equal(snapshot.resultsPaddingTop, '28px');
              assert.equal(snapshot.documentWidth, snapshot.viewportWidth, `${viewName} ${viewportWidth}px ${textSize}`);
              if (viewName !== 'All today') {
                assert.equal(
                  snapshot.headerToCardGap,
                  12,
                  `${viewName} ${viewportWidth}px ${textSize}: timeframe header to first Rhythm card gap`
                );
              }
              assert.equal(snapshot.liveRailVisible, snapshot.liveGroupCount > 1);
              if (snapshot.liveGroupCount > 1) {
                assert.ok(Math.abs((snapshot.liveRailTop ?? 0) - (snapshot.liveFirstDotCenter ?? 0)) < 0.5);
                assert.ok(Math.abs(
                  (snapshot.liveRailTop ?? 0) + (snapshot.liveRailHeight ?? 0) - (snapshot.liveLastDotCenter ?? 0)
                ) < 0.5);
              }
              assert.equal(snapshot.disclosure, viewName === 'All today');
              assert.equal(snapshot.marker, viewName === 'All today');
              if (viewName === 'All today') {
                assert.equal(snapshot.togglePath, 'M6 10h8');
                assert.ok((snapshot.disclosureHeight ?? 0) >= 44);
                assert.equal(snapshot.toggleWidth, 20);
                assert.equal(snapshot.toggleHeight, 20);
                assert.equal(snapshot.toggleFill, 'rgb(36, 107, 82)');
                assert.equal(snapshot.toggleStroke, 'rgb(255, 255, 255)');
                assert.equal(snapshot.toggleStrokeWidth, '1.6px');
                assert.equal(snapshot.railLineColor, 'rgb(220, 228, 222)');
                assert.ok((snapshot.disclosureLeft ?? Infinity) <= (snapshot.markerLeft ?? -Infinity));
                assert.ok((snapshot.disclosureRight ?? -Infinity) >= (snapshot.markerRight ?? Infinity));
                assert.ok(Math.abs((snapshot.progressRightGap ?? 0)) < 0.5);
              }
              if (viewName === 'Now') assert.equal(snapshot.actualControlToHeader, 28);
              if (viewName === 'Flexible') assert.equal(snapshot.groupDivider, '0px');
              if (viewName !== 'Now') assert.equal(snapshot.groupPaddingTop, '24px');
              if (viewName === 'All today') {
                assert.ok(snapshot.panelId);
                assert.ok(snapshot.expanded === 'true' || snapshot.expanded === 'false');
                assert.equal(snapshot.groupDivider, '0px');
                assert.equal(snapshot.expandedCardGap, 24);
                assert.equal(snapshot.expandedHeaderCardGap, 12);
                assert.equal(snapshot.expandedRangeBelowTitle, true);
                assert.equal(snapshot.collapsedTitleRangeSameLine, true);
                assert.equal(snapshot.collapsedTitleTextLeft, snapshot.collapsedCardTitleLeft);
                if (snapshot.collapsedRangeBelowTitle === true) {
                  assert.equal(snapshot.collapsedRangeTextLeft, snapshot.collapsedCardTitleLeft);
                }
              }

              if (viewName === 'All today') {
                const actualGroups = page.locator(
                  '.today-plan-section .today-plan__results .today-plan__agenda-rail--all-today > .today-plan__agenda-group'
                );
                const actualGroupCount = await actualGroups.count();
                if (actualGroupCount > 1) {
                const finalDisclosureSelector =
                  '.today-plan-section .today-plan__results .today-plan__agenda-rail--all-today > .today-plan__agenda-group:last-child .today-timeframe-header__disclosure'
                const finalDisclosure = page.locator(finalDisclosureSelector);
                const finalMarker = finalDisclosure.locator('.today-plan__agenda-marker');
                const originalExpanded = await finalDisclosure.getAttribute('aria-expanded');
                if (originalExpanded !== 'true' && originalExpanded !== 'false') {
                  throw new Error('Cannot read the live All today group state.');
                }
                  const assertExpandedAfterKeyboard = async (expected: string) => {
                    await page.waitForFunction(
                      ({ selector, value }) =>
                        document.querySelector<HTMLElement>(selector)?.getAttribute('aria-expanded') === value,
                      { selector: finalDisclosureSelector, value: expected },
                      { timeout: 5000 }
                    );
                    await page.evaluate(() => new Promise<void>(resolve => {
                      requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
                    }));
                    assert.equal(await finalDisclosure.getAttribute('aria-expanded'), expected);
                  };
                  const assertActualRailEndpoints = async () => {
                    const endpoints = await page.evaluate(() => {
                      const rail = document.querySelector<HTMLElement>(
                        '.today-plan-section .today-plan__agenda-rail--all-today'
                      );
                      if (!rail) throw new Error('Cannot find live All today agenda rail.');
                      const groups = [...rail.children].filter((child): child is HTMLElement =>
                        child instanceof HTMLElement && child.classList.contains('today-plan__agenda-group')
                      );
                      const headers = groups.map(group => group.querySelector<HTMLElement>('.today-timeframe-header'))
                        .filter((header): header is HTMLElement => Boolean(header));
                      const railStyle = getComputedStyle(rail, '::before');
                      const railRect = rail.getBoundingClientRect();
                      const first = headers[0]!.getBoundingClientRect();
                      const last = headers.at(-1)!.getBoundingClientRect();
                      return {
                        lineVisible: railStyle.display !== 'none',
                        lineTop: railRect.top + Number.parseFloat(railStyle.top),
                        lineBottom: railRect.top + Number.parseFloat(railStyle.top) + Number.parseFloat(railStyle.height),
                        firstDot: first.top + first.height / 2,
                        lastDot: last.top + last.height / 2
                      };
                    });
                    assert.equal(endpoints.lineVisible, true);
                    assert.ok(Math.abs(endpoints.lineTop - endpoints.firstDot) < 0.5);
                    assert.ok(Math.abs(endpoints.lineBottom - endpoints.lastDot) < 0.5);
                  };

                  await finalDisclosure.focus();
                  assert.equal(
                    await finalDisclosure.evaluate(element => document.activeElement === element),
                    true,
                    'The disclosure must receive focus before keyboard activation.'
                  );
                  await finalDisclosure.press('Space');
                  const toggledExpanded = originalExpanded === 'true' ? 'false' : 'true';
                  await assertExpandedAfterKeyboard(toggledExpanded);
                  assert.equal(
                    await finalDisclosure.getAttribute('aria-expanded'),
                    toggledExpanded,
                    'Keyboard activation should toggle exactly once.'
                  );
                  await finalDisclosure.press('Enter');
                  await assertExpandedAfterKeyboard(originalExpanded);
                  assert.equal(await finalDisclosure.getAttribute('aria-expanded'), originalExpanded);
                  await assertActualRailEndpoints();
                  await finalMarker.click();
                  assert.equal(
                    await finalDisclosure.getAttribute('aria-expanded'),
                    toggledExpanded,
                    'A mouse click on the visible circle should toggle exactly once.'
                  );
                  await assertActualRailEndpoints();
                  const markerBounds = await finalMarker.boundingBox();
                  if (!markerBounds) throw new Error('Cannot measure the live All today circle touch target.');
                  await page.touchscreen.tap(
                    markerBounds.x + markerBounds.width / 2,
                    markerBounds.y + markerBounds.height / 2
                  );
                  assert.equal(
                    await finalDisclosure.getAttribute('aria-expanded'),
                    originalExpanded,
                    'A touch on the visible circle should toggle exactly once.'
                  );
                  await assertActualRailEndpoints();
                }

                await page.keyboard.press('Tab');
                const focusResult = await page.evaluate(() => {
                  const disclosure = document.querySelector<HTMLElement>(
                    '#timeframe-browser-fixture .today-timeframe-header__disclosure'
                  );
                  if (!disclosure) throw new Error('Cannot focus the timeframe disclosure.');
                  disclosure.focus();
                  const style = getComputedStyle(disclosure);
                  return {
                    focusedVisible: disclosure.matches(':focus-visible'),
                    outlineStyle: style.outlineStyle,
                    outlineWidth: style.outlineWidth
                  };
                });
                assert.equal(focusResult.focusedVisible, true);
                assert.equal(focusResult.outlineStyle, 'solid');
                assert.equal(focusResult.outlineWidth, '3px');

                const collapsedResult = await page.evaluate(() => {
                  const groups = [...document.querySelectorAll<HTMLElement>('#timeframe-browser-fixture .today-plan__accordion-group')];
                  const groupsContainer = document.querySelector<HTMLElement>(
                    '#timeframe-browser-fixture .today-plan__agenda-rail'
                  );
                  const firstGroup = groups[0];
                  const firstHeader = firstGroup?.querySelector<HTMLElement>('.today-timeframe-header');
                  const firstDisclosure = firstGroup?.querySelector<HTMLButtonElement>('.today-timeframe-header__disclosure');
                  const firstPanel = firstGroup?.querySelector<HTMLElement>('.today-plan__accordion-panel');
                  if (!groupsContainer || !firstGroup || !firstHeader || !firstDisclosure || !firstPanel) {
                    throw new Error('Cannot check collapsed timeframe group spacing.');
                  }
                  firstGroup.classList.add('today-plan__accordion-group--collapsed');
                  firstGroup.classList.remove('today-plan__agenda-group--expanded');
                  firstGroup.classList.add('today-plan__agenda-group--collapsed');
                  firstHeader.classList.add('today-timeframe-header--collapsed');
                  firstHeader.classList.remove('today-timeframe-header--expanded');
                  const marker = firstHeader.querySelector<SVGSVGElement>('.today-plan__agenda-marker');
                  const markerPath = marker?.querySelector('path');
                  marker?.classList.remove('today-plan__agenda-marker--expanded');
                  marker?.classList.add('today-plan__agenda-marker--collapsed');
                  markerPath?.setAttribute('d', 'M6 10h8M10 6v8');
                  firstDisclosure.setAttribute('aria-expanded', 'false');
                  firstPanel.hidden = true;
                  const markerRect = marker?.getBoundingClientRect();
                  return {
                    divider: getComputedStyle(groups[1]!).borderTopWidth,
                    paddingTop: getComputedStyle(groups[1]!).paddingTop,
                    dotColor: marker?.querySelector('circle') ? getComputedStyle(marker.querySelector('circle')!).fill : null,
                    symbolColor: marker?.querySelector('path') ? getComputedStyle(marker.querySelector('path')!).stroke : null,
                    railColor: getComputedStyle(groupsContainer, '::before').backgroundColor,
                    iconPath: markerPath?.getAttribute('d'),
                    dotCenter: markerRect ? markerRect.left + markerRect.width / 2 : null,
                    lineCenter: groupsContainer.getBoundingClientRect().left
                      + Number.parseFloat(getComputedStyle(groupsContainer, '::before').left),
                    headerContentInset: getComputedStyle(groupsContainer).paddingInlineStart,
                    toggleRect: markerRect?.toJSON()
                  };
                });
                assert.equal(collapsedResult.divider, '0px');
                assert.equal(collapsedResult.paddingTop, '12px');
                assert.equal(collapsedResult.dotColor, 'rgb(36, 107, 82)');
                assert.equal(collapsedResult.symbolColor, 'rgb(255, 255, 255)');
                assert.equal(collapsedResult.railColor, 'rgb(220, 228, 222)');
                assert.equal(collapsedResult.iconPath, 'M6 10h8M10 6v8');
                assert.ok(collapsedResult.dotCenter !== null
                  && Math.abs(collapsedResult.dotCenter - collapsedResult.lineCenter) < 0.5);
                assert.ok(Math.abs(collapsedResult.lineCenter - ((snapshot.tabBarLeft ?? 0) + 4)) < 0.5);
                assert.equal(collapsedResult.headerContentInset, '20px');
                assert.equal(collapsedResult.toggleRect.width, 20);
                assert.equal(collapsedResult.toggleRect.height, 20);

                const stressResult = await page.evaluate(() => {
                  const header = document.querySelector<HTMLElement>('#timeframe-browser-fixture .today-timeframe-header--collapsed');
                  const title = header?.querySelector<HTMLElement>('.today-plan__view-heading');
                  const progress = header?.querySelector<HTMLElement>('.today-timeframe-header__progress');
                  if (!header || !title || !progress) throw new Error('Cannot stress-test a missing timeframe title or progress pill.');
                  const originalTitle = title.textContent;
                  const originalProgress = progress.textContent;
                  const range = header.querySelector<HTMLElement>('.today-timeframe-header__range');
                  const originalRange = range?.textContent;
                  title.textContent = 'A deliberately long custom timeframe name for responsive layout verification';
                  progress.textContent = '123 of 123';
                  if (range) range.textContent = 'A deliberately long schedule subtitle with extended hours for responsive layout verification';
                  const titleRect = title.getBoundingClientRect();
                  const rangeRect = range?.getBoundingClientRect();
                  const headerRect = header.getBoundingClientRect();
                  const result = {
                    documentWidth: document.documentElement.scrollWidth,
                    viewportWidth: window.innerWidth,
                    titleWidth: titleRect.width,
                    rangeBelowTitle: rangeRect ? rangeRect.top >= titleRect.bottom - 1 : false,
                    rangeWithinHeader: rangeRect ? rangeRect.right <= headerRect.right - 10 : false
                  };
                  title.textContent = originalTitle;
                  progress.textContent = originalProgress;
                  if (range && originalRange) range.textContent = originalRange;
                  return result;
                });
                assert.equal(stressResult.documentWidth, stressResult.viewportWidth);
                assert.ok(stressResult.titleWidth > 0);
                assert.equal(stressResult.rangeBelowTitle, true);
                assert.equal(stressResult.rangeWithinHeader, true);
              }
            }
          }
        }

        await page.setViewportSize({ width: 1280, height: 900 });
        await page.getByRole('tab', { name: 'Now', exact: true }).click();
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 1280);

        await page.setViewportSize({ width: 375, height: 844 });
        await page.getByRole('button', { name: 'Open settings menu' }).click();
        await page.getByRole('button', { name: 'App settings' }).click();
        await page.getByRole('button', { name: 'Categories', exact: true }).click();
        await page.getByRole('heading', { name: 'Categories' }).waitFor();
        await page.getByRole('button', { name: /Health & Fitness.*Show Foundations/ }).click();
        const categorySizeToggle = page.locator('.app-head-settings-trigger');
        for (const textSize of ['small', 'medium', 'large'] as const) {
          for (let attempt = 0; attempt < 3; attempt += 1) {
            if (await categorySizeToggle.getAttribute('data-text-size') === textSize) break;
            await setPreviewTextSize(page, textSize);
          }
          assert.equal(await categorySizeToggle.getAttribute('data-text-size'), textSize);
          for (const viewportWidth of [375, 390, 430]) {
            await page.setViewportSize({ width: viewportWidth, height: 844 });
            const categorySettingsLayout = await page.evaluate(() => {
              const settings = document.querySelector<HTMLElement>('.category-settings');
              const settingsSection = settings?.closest<HTMLElement>('.settings-section');
              const list = settings?.querySelector<HTMLElement>('.category-settings__list');
              const rows = [...(settings?.querySelectorAll<HTMLElement>('.category-settings__item') ?? [])];
              const childRows = [...(settings?.querySelectorAll<HTMLElement>(
                '.category-settings__children:not([hidden]) .category-settings__child'
              ) ?? [])];
              if (!settings || !list || rows.length !== 7) {
                throw new Error('Category Settings must show all seven availability switches.');
              }
              if (childRows.length !== 4) {
                throw new Error('Expanding Health & Fitness must reveal all four child-area switches.');
              }
              const rowBounds = rows.map(row => {
                const identity = row.querySelector<HTMLElement>('.category-settings__identity');
                const toggle = row.querySelector<HTMLInputElement>('input[role="switch"]');
                if (!identity || !toggle) throw new Error('A category row is missing its label or switch.');
                const identityBounds = identity.getBoundingClientRect();
                const toggleBounds = toggle.getBoundingClientRect();
                const rowRect = row.getBoundingClientRect();
                return {
                  right: rowRect.right,
                  identityRight: identityBounds.right,
                  toggleLeft: toggleBounds.left,
                  toggleWidth: toggleBounds.width,
                  toggleHeight: toggleBounds.height
                };
              });
              const description = settings.querySelector<HTMLElement>(':scope > p');
              const childBounds = childRows.map(row => {
                const identity = row.querySelector<HTMLElement>('.category-settings__child-identity');
                const toggle = row.querySelector<HTMLInputElement>('input[role="switch"]');
                const rowRect = row.getBoundingClientRect();
                const identityRect = identity?.getBoundingClientRect();
                const toggleRect = toggle?.getBoundingClientRect();
                if (!identityRect || !toggleRect) throw new Error('A child-area row is missing its label or switch.');
                return {
                  right: rowRect.right,
                  identityRight: identityRect.right,
                  toggleLeft: toggleRect.left,
                  toggleWidth: toggleRect.width,
                  toggleHeight: toggleRect.height
                };
              });
              return {
                documentWidth: document.documentElement.scrollWidth,
                viewportWidth: document.documentElement.clientWidth,
                headingVisible: settingsSection?.querySelector('h3')?.textContent?.trim() === 'Categories',
                descriptionFits: Boolean(description && description.scrollWidth <= description.clientWidth),
                rowBounds,
                childBounds
              };
            });
            assert.equal(categorySettingsLayout.documentWidth, viewportWidth,
              `Category Settings must not overflow at ${viewportWidth}px / ${textSize}.`);
            assert.equal(categorySettingsLayout.viewportWidth, viewportWidth);
            assert.equal(categorySettingsLayout.headingVisible, true);
            assert.equal(categorySettingsLayout.descriptionFits, true);
            assert.ok(categorySettingsLayout.rowBounds.every(row =>
              row.right <= viewportWidth
              && row.identityRight < row.toggleLeft
              && row.toggleWidth === 44
              && row.toggleHeight === 26
            ), `Category labels and switches must remain separated at ${viewportWidth}px / ${textSize}.`);
            assert.ok(categorySettingsLayout.childBounds.every(row =>
              row.right <= viewportWidth
              && row.identityRight < row.toggleLeft
              && row.toggleWidth === 44
              && row.toggleHeight === 26
            ), `Child-area labels and switches must remain separated at ${viewportWidth}px / ${textSize}.`);
          }
        }

        await page.getByRole('button', { name: '‹ Settings' }).click();
        await page.getByRole('button', { name: 'Prayer', exact: true }).click();
        await page.getByRole('heading', { name: 'Prayer', exact: true }).waitFor();
        const prayerSwitch = page.getByRole('switch', { name: 'Prayer' });
        assert.equal(await prayerSwitch.isChecked(), true, 'Prayer must be enabled by default for an existing account.');
        assert.equal(
          await page.locator('.prayer-settings__description').textContent(),
          'Show prayer features and include Prayer in Person Health.'
        );
        for (const textSize of ['small', 'medium', 'large'] as const) {
          for (let attempt = 0; attempt < 3; attempt += 1) {
            if (await categorySizeToggle.getAttribute('data-text-size') === textSize) break;
            await setPreviewTextSize(page, textSize);
          }
          assert.equal(await categorySizeToggle.getAttribute('data-text-size'), textSize);
          for (const viewportWidth of [375, 390, 430]) {
            await page.setViewportSize({ width: viewportWidth, height: 844 });
            const prayerSettingsLayout = await page.evaluate(() => {
              const settings = document.querySelector<HTMLElement>('.prayer-settings');
              const row = settings?.querySelector<HTMLElement>('.prayer-settings__row');
              const copy = settings?.querySelector<HTMLElement>('.prayer-settings__copy');
              const description = settings?.querySelector<HTMLElement>('.prayer-settings__description');
              const toggle = settings?.querySelector<HTMLInputElement>('input[role="switch"]');
              if (!settings || !row || !copy || !description || !toggle) {
                throw new Error('Prayer Settings must render its description and accessible switch.');
              }
              const rowBounds = row.getBoundingClientRect();
              const copyBounds = copy.getBoundingClientRect();
              const descriptionBounds = description.getBoundingClientRect();
              const toggleBounds = toggle.getBoundingClientRect();
              return {
                documentWidth: document.documentElement.scrollWidth,
                viewportWidth: document.documentElement.clientWidth,
                rowRight: rowBounds.right,
                copyRight: copyBounds.right,
                toggleLeft: toggleBounds.left,
                toggleWidth: toggleBounds.width,
                toggleHeight: toggleBounds.height,
                descriptionFits: description.scrollWidth <= description.clientWidth,
                descriptionVisible: descriptionBounds.width > 0 && descriptionBounds.height > 0
              };
            });
            const personHealthLayouts = await page.evaluate(() => {
              const settings = document.querySelector<HTMLElement>('.prayer-settings');
              if (!settings) throw new Error('Prayer Settings is missing its responsive layout host.');
              return [2, 3].map(count => {
                const fixture = document.createElement('div');
                fixture.className = 'person-health-component-scores-container';
                fixture.dataset.count = String(count);
                fixture.setAttribute('aria-hidden', 'true');
                fixture.style.width = '100%';
                const group = document.createElement('div');
                group.className = 'person-health-component-scores';
                group.dataset.count = String(count);
                const areas = count === 2
                  ? [{ label: 'Rhythms', score: '72' }, { label: 'Connections', score: '—' }]
                  : [
                      { label: 'Rhythms', score: '72' },
                      { label: 'Connections', score: '—' },
                      { label: 'Prayer', score: '0' }
                    ];
                for (const { label, score } of areas) {
                  const item = document.createElement('div');
                  item.className = 'person-health-component-score';
                  const badge = document.createElement('span');
                  badge.className = 'category-health-badge person-health-component-score__badge';
                  badge.textContent = score;
                  const labelElement = document.createElement('span');
                  labelElement.className = 'person-health-component-score__label';
                  labelElement.textContent = label;
                  item.append(badge, labelElement);
                  group.append(item);
                }
                fixture.append(group);
                settings.append(fixture);
                const tracks = getComputedStyle(group).gridTemplateColumns.match(/[\d.]+px/g) ?? [];
                const items = [...group.querySelectorAll<HTMLElement>('.person-health-component-score')]
                  .map(item => {
                    const badge = item.querySelector<HTMLElement>('.person-health-component-score__badge');
                    const label = item.querySelector<HTMLElement>('.person-health-component-score__label');
                    if (!badge || !label) throw new Error('A Person Health item is missing its badge or label.');
                    const itemRect = item.getBoundingClientRect();
                    const badgeRect = badge.getBoundingClientRect();
                    const labelRect = label.getBoundingClientRect();
                    const textRange = document.createRange();
                    textRange.selectNodeContents(label);
                    const textLineTops = new Set(
                      [...textRange.getClientRects()].map(rect => Math.round(rect.top))
                    );
                    const stackStyle = getComputedStyle(group).gridTemplateColumns.split(' ').length === 1;
                    return {
                      gap: Number.parseFloat(getComputedStyle(item).rowGap),
                      verticalSeparation: labelRect.top - badgeRect.bottom,
                      badgeCenterOffset: Math.abs(
                        badgeRect.left + badgeRect.width / 2 - (itemRect.left + itemRect.width / 2)
                      ),
                      labelCenterOffset: Math.abs(
                        labelRect.left + labelRect.width / 2 - (itemRect.left + itemRect.width / 2)
                      ),
                      labelHeight: labelRect.height,
                      labelClientWidth: label.clientWidth,
                      labelScrollWidth: label.scrollWidth,
                      labelText: label.textContent?.trim(),
                      labelWhiteSpace: getComputedStyle(label).whiteSpace,
                      labelWordBreak: getComputedStyle(label).wordBreak,
                      labelOverflowWrap: getComputedStyle(label).overflowWrap,
                      textLineCount: textLineTops.size,
                      stacked: stackStyle,
                      labelLeft: labelRect.left <= itemRect.left + 3,
                      badgeRight: badgeRect.right >= itemRect.right - 3,
                      rowAligned: Math.abs(labelRect.top - badgeRect.top) <= 6
                    };
                  });
                const result = {
                  count,
                  tracks: tracks.map(Number.parseFloat),
                  dividers: [...group.children].map(element => getComputedStyle(element).borderLeftWidth),
                  separators: [...group.children].map(element => getComputedStyle(element).borderTopWidth),
                  items,
                  width: fixture.getBoundingClientRect().width
                };
                fixture.remove();
                return result;
              });
            });
            assert.equal(prayerSettingsLayout.documentWidth, viewportWidth,
              `Prayer Settings must not overflow at ${viewportWidth}px / ${textSize}.`);
            assert.equal(prayerSettingsLayout.viewportWidth, viewportWidth);
            assert.ok(prayerSettingsLayout.rowRight <= viewportWidth);
            assert.ok(prayerSettingsLayout.copyRight < prayerSettingsLayout.toggleLeft);
            assert.equal(prayerSettingsLayout.toggleWidth, 44);
            assert.equal(prayerSettingsLayout.toggleHeight, 26);
            assert.equal(prayerSettingsLayout.descriptionFits, true);
            assert.equal(prayerSettingsLayout.descriptionVisible, true);
            for (const layout of personHealthLayouts) {
              assert.ok(layout.width <= viewportWidth);
              const stacked = layout.items.every(item => item.stacked);
              if (stacked) {
                assert.equal(layout.tracks.length, 1);
                assert.deepEqual(layout.dividers, Array.from({ length: layout.count }, () => '0px'),
                  `Stacked divider layout at ${viewportWidth}px / ${textSize}: ${JSON.stringify(layout)}`);
                assert.deepEqual(layout.separators, Array.from({ length: layout.count }, () => '1px'),
                  `Stacked separator layout at ${viewportWidth}px / ${textSize}: ${JSON.stringify(layout)}`);
                assert.ok(layout.items.every(item =>
                  item.labelLeft
                  && item.badgeRight
                  && item.rowAligned
                  && item.labelHeight > 0
                  && item.labelScrollWidth <= item.labelClientWidth + 1
                  && item.labelWhiteSpace === 'nowrap'
                  && item.labelWordBreak === 'normal'
                  && item.labelOverflowWrap === 'normal'
                  && item.textLineCount === 1
                  && item.labelText !== 'Connections\n'
                ), `Person Health labels and badges must remain in stacked rows at ${viewportWidth}px / ${textSize}: ${JSON.stringify(layout.items)}`);
              } else {
                assert.equal(layout.tracks.length, layout.count);
                assert.ok(layout.tracks.every(track => Math.abs(track - layout.tracks[0]!) < 1),
                  `Person Health must retain equal ${layout.count}-column tracks at ${viewportWidth}px / ${textSize}.`);
                assert.deepEqual(layout.dividers, ['0px', ...Array.from({ length: layout.count - 1 }, () => '1px')],
                  `Column divider layout at ${viewportWidth}px / ${textSize}: ${JSON.stringify(layout)}`);
                assert.ok(layout.items.every(item =>
                  Math.abs(item.gap - 6) < 0.5
                  && item.verticalSeparation >= 5.5
                  && item.badgeCenterOffset < 1
                  && item.labelCenterOffset < 1
                  && item.labelHeight > 0
                  && item.labelScrollWidth <= item.labelClientWidth + 1
                  && item.labelWhiteSpace === 'nowrap'
                  && item.labelWordBreak === 'normal'
                  && item.labelOverflowWrap === 'normal'
                  && item.textLineCount === 1
                  && item.labelText !== 'Connections\n'
                ), `Person Health badges and labels must stack and stay centered at ${viewportWidth}px / ${textSize}.`);
              }
            }
          }
        }
        await page.getByRole('button', { name: '‹ Settings' }).click();
        await page.getByRole('button', { name: 'Categories', exact: true }).click();
        await page.getByRole('heading', { name: 'Categories', exact: true }).waitFor();

        await page.setViewportSize({ width: 375, height: 844 });
        const areaNavigation = page.getByRole('navigation', { name: 'Areas' });
        const measureCategorySpacing = async (categoryName: 'Parenting' | 'Health & Fitness') => {
          await page.setViewportSize({ width: 1280, height: 900 });
          await areaNavigation.getByRole('button', { name: categoryName, exact: true }).click();
          await page.setViewportSize({ width: 375, height: 844 });
          const measurements = [];
          for (const textSize of ['small', 'medium', 'large'] as const) {
            for (let attempt = 0; attempt < 3; attempt += 1) {
              if (await categorySizeToggle.getAttribute('data-text-size') === textSize) break;
              await setPreviewTextSize(page, textSize);
            }
            assert.equal(await categorySizeToggle.getAttribute('data-text-size'), textSize);
            const root = page.locator('main.category-page--segmented:not([hidden])');
            await root.waitFor();
            if (categoryName === 'Parenting' && textSize === 'medium') {
              await page.setViewportSize({ width: 320, height: 844 });
              const tagline = page.locator(
                '.category-header--hero:visible .category-header__copy p'
              );
              assert.equal(await tagline.textContent(), 'Structure beats good intentions.');
              const taglineHeight = await tagline.evaluate(element => ({
                height: element.getBoundingClientRect().height,
                lineHeight: Number.parseFloat(getComputedStyle(element).lineHeight)
              }));
              assert.ok(taglineHeight.height > taglineHeight.lineHeight,
                'Parenting tagline should wrap at 320px.');
              assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 320);
              await page.setViewportSize({ width: 375, height: 844 });
            }
            if (categoryName === 'Health & Fitness') {
              const measureToggle = root.locator(
                '.category-health-summary .health-score-breakdown__measure-toggle'
              );
              assert.equal(await measureToggle.count(), 1);
              for (const viewportWidth of [375, 390, 430]) {
                await page.setViewportSize({ width: viewportWidth, height: 844 });
                const collapsedLayout = await root.evaluate(element => {
                  const card = element.querySelector<HTMLElement>('.category-health-summary');
                  const button = card?.querySelector<HTMLButtonElement>('.health-score-breakdown__measure-toggle');
                  const panel = button ? document.getElementById(button.getAttribute('aria-controls') ?? '') : null;
                  const heading = button?.closest('.health-score-breakdown__title')?.querySelector('h3');
                  const titleGroup = heading?.querySelector('.health-score-breakdown__title-end');
                  const titleText = titleGroup && [...titleGroup.childNodes].find(node => node.nodeType === Node.TEXT_NODE);
                  if (!button || !panel || !card || !heading || !titleText) {
                    throw new Error('Category Health summary is missing its measure disclosure.');
                  }
                  const titleRange = document.createRange();
                  titleRange.selectNodeContents(titleText);
                  const titleRects = [...titleRange.getClientRects()];
                  const titleEnd = titleRects.at(-1);
                  if (!titleEnd) throw new Error('Category Health heading has no rendered text.');
                  const buttonRect = button.getBoundingClientRect();
                  const cardRect = card.getBoundingClientRect();
                  const buttonStyle = getComputedStyle(button);
                  const icon = button.querySelector('svg');
                  if (!icon) throw new Error('Category Health disclosure is missing its chevron.');
                  const iconStyle = getComputedStyle(icon);
                  const toggleRule = [...document.styleSheets]
                    .filter(sheet => !sheet.href || new URL(sheet.href).origin === location.origin)
                    .flatMap(sheet => [...sheet.cssRules])
                    .find(rule => rule instanceof CSSStyleRule
                      && rule.selectorText === '.health-score-breakdown__measure-toggle');
                  if (!(toggleRule instanceof CSSStyleRule)) {
                    throw new Error('Category Health disclosure styling rule is missing.');
                  }
                  return {
                    expanded: button.getAttribute('aria-expanded'),
                    hidden: panel.hidden,
                    panelDisplay: getComputedStyle(panel).display,
                    panelHeight: panel.getBoundingClientRect().height,
                    buttonWidth: buttonRect.width,
                    buttonHeight: buttonRect.height,
                    titleButtonGap: buttonRect.left - titleEnd.right,
                    buttonCenterOffset: Math.abs(
                      buttonRect.top + buttonRect.height / 2 - (titleEnd.top + titleEnd.height / 2)
                    ),
                    border: toggleRule.style.border,
                    borderRadius: buttonStyle.borderTopLeftRadius,
                    backgroundColor: buttonStyle.backgroundColor,
                    borderColor: buttonStyle.borderTopColor,
                    cursor: buttonStyle.cursor,
                    flexGrow: buttonStyle.flexGrow,
                    flexShrink: buttonStyle.flexShrink,
                    iconWidth: iconStyle.width,
                    iconHeight: iconStyle.height,
                    iconFill: iconStyle.fill,
                    iconStroke: iconStyle.stroke,
                    iconStrokeWidth: iconStyle.strokeWidth,
                    iconStrokeLinecap: iconStyle.strokeLinecap,
                    iconTransform: iconStyle.transform,
                    buttonTransitionDuration: buttonStyle.transitionDuration,
                    buttonTransitionTimingFunction: buttonStyle.transitionTimingFunction,
                    iconTransitionDuration: iconStyle.transitionDuration,
                    iconTransitionTimingFunction: iconStyle.transitionTimingFunction,
                    buttonInsideCard: buttonRect.right <= cardRect.right + 1,
                    viewportWidth: document.documentElement.clientWidth,
                    documentWidth: document.documentElement.scrollWidth
                  };
                });
                assert.equal(collapsedLayout.expanded, 'false');
                assert.equal(collapsedLayout.hidden, true);
                assert.equal(collapsedLayout.panelDisplay, 'none');
                assert.equal(collapsedLayout.panelHeight, 0);
                assert.deepEqual([collapsedLayout.buttonWidth, collapsedLayout.buttonHeight], [26, 26]);
                assert.equal(collapsedLayout.titleButtonGap, 10);
                assert.ok(collapsedLayout.buttonCenterOffset <= 1,
                  `Category Health disclosure should align with the title line at ${viewportWidth}px / ${textSize}: ${JSON.stringify(collapsedLayout)}.`);
                assert.equal(collapsedLayout.border, '1.5px solid var(--tend-line)');
                assert.equal(collapsedLayout.borderRadius, '50%');
                assert.equal(collapsedLayout.backgroundColor, 'rgb(255, 255, 255)');
                assert.equal(collapsedLayout.borderColor, 'rgb(220, 228, 222)');
                assert.equal(collapsedLayout.cursor, 'pointer');
                assert.equal(collapsedLayout.flexGrow, '0');
                assert.equal(collapsedLayout.flexShrink, '0');
                assert.deepEqual([collapsedLayout.iconWidth, collapsedLayout.iconHeight], ['12px', '12px']);
                assert.equal(collapsedLayout.iconFill, 'none');
                assert.equal(collapsedLayout.iconStroke, 'rgb(94, 107, 99)');
                assert.equal(collapsedLayout.iconStrokeWidth, '2px');
                assert.equal(collapsedLayout.iconStrokeLinecap, 'round');
                assert.equal(collapsedLayout.iconTransform, 'none');
                assert.equal(collapsedLayout.buttonTransitionDuration, '0.2s, 0.2s');
                assert.equal(collapsedLayout.buttonTransitionTimingFunction, 'ease, ease');
                assert.equal(collapsedLayout.iconTransitionDuration, '0.2s');
                assert.equal(collapsedLayout.iconTransitionTimingFunction, 'ease');
                assert.equal(collapsedLayout.buttonInsideCard, true);
                assert.equal(collapsedLayout.viewportWidth, viewportWidth);
                assert.equal(collapsedLayout.documentWidth, viewportWidth);

                await measureToggle.focus();
                await page.keyboard.press('Enter');
                await page.waitForTimeout(300);
                const expandedLayout = await root.evaluate(element => {
                  const button = element.querySelector<HTMLElement>('.category-health-summary')
                    ?.querySelector<HTMLButtonElement>('.health-score-breakdown__measure-toggle');
                  const panel = button ? document.getElementById(button.getAttribute('aria-controls') ?? '') : null;
                  const icon = button?.querySelector('svg');
                  if (!button || !panel || !icon) throw new Error('Category Health disclosure target disappeared.');
                  const buttonStyle = getComputedStyle(button);
                  const iconStyle = getComputedStyle(icon);
                  const captions = [...panel.querySelectorAll<HTMLElement>('.health-score-measures__caption')]
                    .map(caption => {
                      const range = document.createRange();
                      range.selectNodeContents(caption);
                      const textRects = [...range.getClientRects()];
                      const rect = caption.getBoundingClientRect();
                      return {
                        text: caption.textContent?.trim(),
                        left: rect.left,
                        right: rect.right,
                        width: caption.clientWidth,
                        scrollWidth: caption.scrollWidth,
                        textRects: textRects.map(textRect => ({
                          left: textRect.left,
                          right: textRect.right
                        }))
                      };
                    });
                  return {
                    expanded: button.getAttribute('aria-expanded'),
                    hidden: panel.hidden,
                    captions: panel.querySelectorAll('.health-score-measures__caption').length,
                    captionLayout: captions,
                    backgroundColor: buttonStyle.backgroundColor,
                    borderColor: buttonStyle.borderTopColor,
                    iconStroke: iconStyle.stroke,
                    iconTransform: iconStyle.transform,
                    viewportWidth: document.documentElement.clientWidth,
                    documentWidth: document.documentElement.scrollWidth
                  };
                });
                assert.equal(expandedLayout.expanded, 'true');
                assert.equal(expandedLayout.hidden, false);
                assert.equal(expandedLayout.captions, 2);
                assert.deepEqual(expandedLayout.captionLayout.map(caption => caption.text), [
                  'Follow-through over time',
                  'How up to date you are'
                ]);
                assert.ok(expandedLayout.captionLayout.every(caption =>
                  caption.left >= 0
                  && caption.right <= viewportWidth
                  && caption.scrollWidth <= caption.width
                  && caption.textRects.length >= 1
                  && caption.textRects.every(rect => rect.left >= 0 && rect.right <= viewportWidth)
                ), `Health measure captions should wrap naturally without clipping at ${viewportWidth}px / ${textSize}: ${JSON.stringify(expandedLayout.captionLayout)}.`);
                assert.equal(expandedLayout.backgroundColor, 'rgb(255, 255, 255)');
                assert.equal(expandedLayout.borderColor, 'rgb(220, 228, 222)');
                assert.equal(expandedLayout.iconStroke, 'rgb(94, 107, 99)');
                assert.match(expandedLayout.iconTransform, /matrix\(-1, 0, 0, -1/);
                assert.equal(expandedLayout.viewportWidth, viewportWidth);
                assert.equal(expandedLayout.documentWidth, viewportWidth);
                assert.equal(await measureToggle.evaluate(button => getComputedStyle(button).outlineStyle), 'solid');
                await page.keyboard.press('Enter');
                await page.waitForTimeout(220);
                assert.equal(await measureToggle.getAttribute('aria-expanded'), 'false');
                await page.setViewportSize({ width: 375, height: 844 });
              }
            }
            const tabs = root.locator(':scope > [role="tablist"]');
            const tabMeasurements = [];
            for (const tabName of ['Foundations', 'Today', 'Rhythms'] as const) {
              await tabs.getByRole('tab', { name: tabName, exact: true }).click();
              const measurement = await root.evaluate(element => {
                const summary = element.querySelector<HTMLElement>('.category-health-summary');
                const tablist = element.querySelector<HTMLElement>('[role="tablist"]');
                const panel = element.querySelector<HTMLElement>('[role="tabpanel"]:not([hidden])');
                const firstContent = panel?.firstElementChild as HTMLElement | null;
                if (!summary || !tablist || !panel || !firstContent) {
                  throw new Error('Segmented category page is missing its summary, tabs, or active panel content.');
                }
                const summaryRect = summary.getBoundingClientRect();
                const tabsRect = tablist.getBoundingClientRect();
                const panelRect = panel.getBoundingClientRect();
                const firstRect = firstContent.getBoundingClientRect();
                return {
                  summaryToTabs: tabsRect.top - summaryRect.bottom,
                  tabsToPanel: panelRect.top - tabsRect.bottom,
                  tabsToFirstContent: firstRect.top - tabsRect.bottom,
                  firstContentClass: firstContent.className,
                  viewportWidth: document.documentElement.clientWidth
                };
              });
              assert.equal(measurement.viewportWidth, 375);
              assert.ok(Math.abs(measurement.summaryToTabs - 16) < 0.5,
                `${categoryName} summary-to-tabs gap should be 16px at ${textSize}: ${JSON.stringify(measurement)}`);
              assert.ok(Math.abs(measurement.tabsToFirstContent - 12) < 0.5,
                `${categoryName} tabs-to-content gap should be 12px for ${tabName} at ${textSize}: ${JSON.stringify(measurement)}`);
              tabMeasurements.push({ tabName, ...measurement });
            }
            measurements.push({ textSize, tabMeasurements });
          }
          return measurements;
        };

        const parentingSpacing = await measureCategorySpacing('Parenting');
        const healthFitnessSpacing = await measureCategorySpacing('Health & Fitness');
        for (let sizeIndex = 0; sizeIndex < parentingSpacing.length; sizeIndex += 1) {
          const parentingSize = parentingSpacing[sizeIndex]!;
          const healthSize = healthFitnessSpacing[sizeIndex]!;
          assert.equal(healthSize.textSize, parentingSize.textSize);
          for (let tabIndex = 0; tabIndex < parentingSize.tabMeasurements.length; tabIndex += 1) {
            const parentingTab = parentingSize.tabMeasurements[tabIndex]!;
            const healthTab = healthSize.tabMeasurements[tabIndex]!;
            assert.equal(healthTab.tabName, parentingTab.tabName);
            assert.ok(Math.abs(healthTab.summaryToTabs - parentingTab.summaryToTabs) < 0.5,
              `Health & Fitness and Parenting summary gaps should match at ${parentingSize.textSize}.`);
            assert.ok(Math.abs(healthTab.tabsToFirstContent - parentingTab.tabsToFirstContent) < 0.5,
              `Health & Fitness and Parenting ${parentingTab.tabName} content gaps should match at ${parentingSize.textSize}.`);
          }
        }

        await page.setViewportSize({ width: 1280, height: 900 });
        const healthTabs = page.locator('.health-fitness-page [role="tablist"][aria-label="Health and Fitness"]');
        await healthTabs.getByRole('tab', { name: 'Foundations', exact: true }).click();
        await page.getByRole('button', { name: /Open Strength foundation details/ }).click();
        const strengthTabs = page.getByRole('tablist', { name: 'Strength sections' });
        const strengthSizeToggle = page.locator('.app-head-settings-trigger');
        const workoutsTab = strengthTabs.getByRole('tab', { name: 'Workouts' });
        const insightsTab = strengthTabs.getByRole('tab', { name: 'Insights' });
        const rhythmsTab = strengthTabs.getByRole('tab', { name: 'Rhythms' });
        const sectionTabOrder = await strengthTabs.getByRole('tab').allTextContents();
        assert.deepEqual(sectionTabOrder.map(label => label.trim()), ['Insights', 'Workouts', 'Rhythms']);
        await insightsTab.click();
        assert.equal(await insightsTab.getAttribute('aria-selected'), 'true',
          'Strength Insights must select its existing Body panel.');
        assert.equal(await page.getByRole('tabpanel', { name: 'Insights' }).isVisible(), true);
        assert.equal(await page.getByRole('heading', { name: 'Body overview' }).count(), 0);
        await page.evaluate(() => {
          const section = document.querySelector<HTMLElement>(
            '#strength-panel-workouts [aria-labelledby="saved-workouts-heading"]'
          );
          if (!section) throw new Error('Saved workout section is missing.');
          let list = section.querySelector<HTMLElement>('.strength-template-list');
          if (!list) {
            list = document.createElement('div');
            list.className = 'strength-template-list';
            const history = section.parentElement?.querySelector('.strength-history-page');
            section.parentElement?.insertBefore(list, history ?? null);
          }
          const card = document.createElement('article');
          card.className = 'strength-template';
          card.dataset.layoutTest = 'true';
          const content = document.createElement('div');
          content.className = 'strength-template__content';
          const title = document.createElement('h3');
          title.textContent = 'A saved workout title that wraps naturally on narrow phones';
          const groups = document.createElement('p');
          groups.textContent = 'Chest · Back · Biceps · Triceps · Shoulders · Abs · Quads · Hamstrings · Calves';
          const summary = document.createElement('p');
          summary.className = 'strength-template__exercise-summary';
          summary.append(document.createTextNode('5 exercises · 18 sets'));
          const duration = document.createElement('span');
          duration.className = 'rhythm-card__details-summary-badge strength-workout-duration-badge';
          duration.setAttribute('aria-label', 'Estimated duration: 30 minutes');
          duration.textContent = '30 min';
          summary.append(duration);
          const recommendationBadge = document.createElement('span');
          recommendationBadge.className = 'strength-template__recommendation-badge';
          recommendationBadge.textContent = 'Recommended today';
          content.append(title, groups, summary, recommendationBadge);

          const menu = document.createElement('details');
          menu.className = 'strength-template__menu';
          const menuButton = document.createElement('summary');
          menuButton.setAttribute('aria-label', 'Actions for responsive workout sample');
          menuButton.textContent = '⋯';
          menu.append(menuButton);

          const actions = document.createElement('div');
          actions.className = 'strength-template__actions';
          const workout = document.createElement('button');
          workout.type = 'button';
          workout.className = 'btn mini';
          workout.textContent = 'Workout';
          actions.append(workout);
          card.append(content, menu, actions);
          list.append(card);
        });
        for (const textSize of ['small', 'medium', 'large'] as const) {
          await page.setViewportSize({ width: 375, height: 844 });
          for (let attempt = 0; attempt < 3; attempt += 1) {
            if (await strengthSizeToggle.getAttribute('data-text-size') === textSize) break;
            await setPreviewTextSize(page, textSize);
          }
          assert.equal(await strengthSizeToggle.getAttribute('data-text-size'), textSize);
          await insightsTab.click();
          const strengthMeasureToggle = page.getByRole('button', {
            name: /^(?:Show|Hide) Strength Health Consistency and On Track breakdown$/
          });
          for (const viewportWidth of [375, 390, 430]) {
            await page.setViewportSize({ width: viewportWidth, height: 844 });
            const collapsedLayout = await strengthMeasureToggle.evaluate(button => {
              const panel = document.getElementById(button.getAttribute('aria-controls') ?? '');
              const card = button.closest<HTMLElement>('.fitness-score-summary');
              const title = button.closest('.health-score-breakdown__title')?.querySelector('h3');
              const titleGroup = title?.querySelector('.health-score-breakdown__title-end');
              const titleText = titleGroup && [...titleGroup.childNodes].find(node => node.nodeType === Node.TEXT_NODE);
              if (!panel || !card || !title || !titleText) {
                throw new Error('Strength Health summary is missing its disclosure target.');
              }
              const titleRange = document.createRange();
              titleRange.selectNodeContents(titleText);
              const titleRects = [...titleRange.getClientRects()];
              const titleEnd = titleRects.at(-1);
              if (!titleEnd) throw new Error('Strength Health heading has no rendered text.');
              const buttonRect = button.getBoundingClientRect();
              const cardRect = card.getBoundingClientRect();
              return {
                expanded: button.getAttribute('aria-expanded'),
                hidden: panel.hidden,
                panelHeight: panel.getBoundingClientRect().height,
                buttonWidth: buttonRect.width,
                buttonHeight: buttonRect.height,
                titleButtonGap: buttonRect.left - titleEnd.right,
                buttonInsideCard: buttonRect.right <= cardRect.right + 1,
                viewportWidth: document.documentElement.clientWidth,
                documentWidth: document.documentElement.scrollWidth
              };
            });
            assert.equal(collapsedLayout.expanded, 'false');
            assert.equal(collapsedLayout.hidden, true);
            assert.equal(collapsedLayout.panelHeight, 0);
            assert.deepEqual([collapsedLayout.buttonWidth, collapsedLayout.buttonHeight], [26, 26]);
            assert.equal(collapsedLayout.titleButtonGap, 10,
              `Strength disclosure must keep a 10px title gap at ${viewportWidth}px / ${textSize}.`);
            assert.equal(collapsedLayout.buttonInsideCard, true);
            assert.equal(collapsedLayout.viewportWidth, viewportWidth);
            assert.equal(collapsedLayout.documentWidth, viewportWidth);
            await strengthMeasureToggle.focus();
            await page.keyboard.press('Enter');
            assert.equal(await strengthMeasureToggle.getAttribute('aria-expanded'), 'true');
            assert.equal(await strengthMeasureToggle.evaluate(button =>
              getComputedStyle(button).outlineStyle), 'solid');
            assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), viewportWidth);
            await page.keyboard.press('Enter');
            assert.equal(await strengthMeasureToggle.getAttribute('aria-expanded'), 'false');
          }
          await page.setViewportSize({ width: 390, height: 390 });
          await insightsTab.click();
          await page.getByRole('button', { name: 'Show Strength Health scoring details' }).click();
          const strengthHealthDialog = page.getByRole('dialog', { name: 'Strength Health details' });
          assert.equal((await strengthHealthDialog.getAttribute('class'))?.includes('dialog--phone-fullscreen'), true);
          await strengthHealthDialog.getByRole('button', { name: 'How this Strength Foundation was scored' }).click();
          const strengthHealthLayout = await strengthHealthDialog.evaluate(dialog => {
            const scrollBody = dialog.querySelector<HTMLElement>('.health-score-details-dialog__body');
            const close = dialog.querySelector<HTMLElement>('.money-goal-dialog__close');
            if (!scrollBody || !close) throw new Error('Strength Health details are missing their scroll body or Close control.');
            return {
              overflowY: getComputedStyle(scrollBody).overflowY,
              scrollHeight: scrollBody.scrollHeight,
              clientHeight: scrollBody.clientHeight,
              closeVisible: close.getBoundingClientRect().height > 0
                && close.getBoundingClientRect().top >= dialog.getBoundingClientRect().top
            };
          });
          assert.equal(strengthHealthLayout.overflowY, 'auto');
          assert.ok(strengthHealthLayout.scrollHeight > strengthHealthLayout.clientHeight,
            `Strength Health details must scroll at Large/Small/Medium text with a short viewport.`);
          assert.equal(strengthHealthLayout.closeVisible, true);
          await strengthHealthDialog.locator('.health-score-details-dialog__body').evaluate(element => {
            element.scrollTop = element.scrollHeight;
          });
          await strengthHealthDialog.getByRole('button', { name: 'Close Health details' }).click();
          await page.waitForFunction(() =>
            document.activeElement?.getAttribute('aria-label') === 'Show Strength Health scoring details'
          );
          if (textSize === 'small') {
            await page.setViewportSize({ width: 812, height: 375 });
            await insightsTab.click();
            await page.getByRole('button', { name: 'Show Strength Health scoring details' }).click();
            const landscapeHealth = page.getByRole('dialog', { name: 'Strength Health details' });
            const landscapeHealthBounds = await landscapeHealth.evaluate(dialog => {
              const rect = dialog.getBoundingClientRect();
              return {
                left: rect.left,
                top: rect.top,
                width: rect.width,
                height: rect.height,
                viewportWidth: document.documentElement.clientWidth,
                viewportHeight: document.documentElement.clientHeight
              };
            });
            assert.equal(landscapeHealthBounds.left, 0);
            assert.equal(landscapeHealthBounds.top, 0);
            assert.equal(landscapeHealthBounds.width, landscapeHealthBounds.viewportWidth);
            assert.equal(landscapeHealthBounds.height, landscapeHealthBounds.viewportHeight);
            await landscapeHealth.getByRole('button', { name: 'Close Health details' }).click();
          }
          await page.setViewportSize({ width: 375, height: 844 });
          await workoutsTab.click();
          assert.equal(await page.getByRole('tablist', { name: 'Strength workouts' }).count(), 0);
          assert.equal(await page.getByRole('heading', { name: 'For you' }).count(), 0);
          assert.equal(await page.getByRole('heading', { name: 'My workouts' }).isVisible(), true);
          assert.equal(await page.getByText('Your routines, ready when you are.', { exact: true }).isVisible(), true);
          assert.equal(await page.getByRole('button', { name: 'Log workout' }).isVisible(), true);
          assert.equal(await page.getByRole('heading', { name: 'History' }).isVisible(), true);
          assert.equal(await page.getByText('Your completed workouts.', { exact: true }).isVisible(), true);
          assert.equal(await page.getByText('No workouts recorded yet.', { exact: true }).isVisible(), true);
          assert.equal(await page.getByRole('button', { name: 'View all' }).count(), 0);
          assert.equal(await page.getByRole('heading', { name: 'Quick log' }).count(), 0);
          for (const viewportWidth of [375, 390, 430]) {
            await page.setViewportSize({ width: viewportWidth, height: 844 });
            await insightsTab.click();
            const insightsLayout = await strengthTabs.evaluate(element => {
              const panel = document.querySelector<HTMLElement>('#strength-panel-body');
              const tabsRect = element.getBoundingClientRect();
              const toolZone = panel?.querySelector<HTMLElement>('.strength-map-card');
              const toolRect = toolZone?.getBoundingClientRect();
              if (!panel || !toolZone || !toolRect) throw new Error('Strength Insights is missing its body-insights ToolZone.');
              return {
                hasBodyOverview: [...panel.querySelectorAll('h1,h2,h3,h4')]
                  .some(heading => heading.textContent?.trim() === 'Body overview'),
                hasStandaloneRecommendation: Boolean(panel.querySelector('.strength-recommended-workout')),
                contentOffset: toolRect.top - tabsRect.bottom,
                toolZoneFits: toolRect.left >= panel.getBoundingClientRect().left
                  && toolRect.right <= panel.getBoundingClientRect().right
              };
            });
            assert.equal(insightsLayout.hasBodyOverview, false);
            assert.equal(insightsLayout.hasStandaloneRecommendation, false,
              'Recommended saved workouts now appear in My workouts, not as a separate Insights card.');
            assert.ok(insightsLayout.contentOffset >= 16,
              `Strength Insights needs breathing room below the tabs at ${viewportWidth}px / ${textSize} text.`);
            assert.equal(insightsLayout.toolZoneFits, true);

            const firstHeadingPositions = [];
            for (const [tab, selector, headingName] of [
              [workoutsTab, '#strength-panel-workouts .strength-section-heading', 'My workouts'],
              [rhythmsTab, '#strength-panel-rhythms > .strength-rhythms-panel > .strength-section-heading', 'Linked Rhythms']
            ] as const) {
              await tab.click();
              await page.getByRole('heading', { name: headingName }).waitFor();
              const heading = page.locator(selector).first();
              const position = await heading.evaluate(element => {
                const rect = element.getBoundingClientRect();
                const tabs = element.closest('.strength-page')?.querySelector<HTMLElement>(
                  ':scope > [role="tablist"][aria-label="Strength sections"]'
                );
                if (!tabs) throw new Error('Strength section tabs are missing.');
                const tabsRect = tabs.getBoundingClientRect();
                const title = element.querySelector<HTMLElement>('.strength-section-heading__title-row');
                const actions = element.querySelector<HTMLElement>('.strength-section-heading__actions');
                const titleRect = title?.getBoundingClientRect();
                const action = actions?.querySelector<HTMLElement>('.btn');
                const actionRect = action?.getBoundingClientRect();
                const actionSharesTitleRow = Boolean(titleRect && actionRect
                  && actionRect.top < titleRect.bottom
                  && actionRect.bottom > titleRect.top);
                return {
                  left: rect.left,
                  offset: rect.top - tabsRect.bottom,
                  height: rect.height,
                  titleTop: titleRect ? titleRect.top - rect.top : null,
                  actionTop: titleRect && actionRect ? actionRect.top - titleRect.top : null,
                  actionSharesTitleRow,
                  overlap: Boolean(titleRect && actionRect
                    && titleRect.bottom > actionRect.top
                    && actionRect.bottom > titleRect.top
                    && titleRect.right > actionRect.left
                    && actionRect.right > titleRect.left)
                };
              });
              assert.ok(position.height >= 44,
                `${headingName} heading row must retain a 44px minimum at ${viewportWidth}px / ${textSize} text.`);
              assert.equal(position.overlap, false,
                `${headingName} heading and action must not overlap at ${viewportWidth}px / ${textSize} text.`);
              assert.equal(position.titleTop, 0,
                `${headingName} title should begin at the top of its shared heading row.`);
              if (position.actionSharesTitleRow) {
                assert.equal(position.actionTop, 0,
                  `${headingName} action should align with its title when sharing the row.`);
              }
              firstHeadingPositions.push(position);
            }
            assert.ok(firstHeadingPositions[0]!.offset >= 16,
              `Strength panels need breathing room below the tabs at ${viewportWidth}px / ${textSize} text.`);
            const firstSectionHeadingPosition = firstHeadingPositions[0]!;
            for (const position of firstHeadingPositions.slice(1)) {
              assert.ok(Math.abs(position.left - firstSectionHeadingPosition.left) < 0.5,
                `Strength section headings should align left at ${viewportWidth}px / ${textSize} text.`);
              assert.ok(Math.abs(position.offset - firstSectionHeadingPosition.offset) < 0.5,
                `Strength section headings should share a tab-panel offset at ${viewportWidth}px / ${textSize} text.`);
            }
            const rhythmHeaderLayout = await rhythmsTab.evaluate(tab => {
              const panel = document.querySelector<HTMLElement>('#strength-panel-rhythms');
              const header = panel?.querySelector<HTMLElement>('.strength-section-heading');
              const actions = header?.querySelector<HTMLElement>('.strength-section-heading__actions');
              const manage = actions?.querySelector<HTMLElement>('button[aria-haspopup="dialog"]');
              const add = actions?.querySelector<HTMLElement>('.btn:not(.ghost)');
              const badge = header?.querySelector<HTMLElement>('.strength-linked-rhythms-count');
              const subtitle = header?.querySelector<HTMLElement>('.strength-section-heading__subtitle');
              const panelRect = panel?.getBoundingClientRect();
              const manageRect = manage?.getBoundingClientRect();
              const addRect = add?.getBoundingClientRect();
              const badgeRect = badge?.getBoundingClientRect();
              return {
                selected: tab.getAttribute('aria-selected'),
                subtitle: subtitle?.textContent?.trim(),
                manageLeft: manageRect?.left ?? null,
                addRight: addRect?.right ?? null,
                panelLeft: panelRect?.left ?? null,
                panelRight: panelRect?.right ?? null,
                badgeWidth: badgeRect?.width ?? 0,
                badgeHeight: badgeRect?.height ?? 0
              };
            });
            assert.equal(rhythmHeaderLayout.selected, 'true');
            assert.equal(rhythmHeaderLayout.subtitle, 'Your routines for building strength.');
            assert.ok(rhythmHeaderLayout.manageLeft !== null && rhythmHeaderLayout.manageLeft <= rhythmHeaderLayout.panelLeft! + 1);
            assert.ok(rhythmHeaderLayout.addRight !== null && rhythmHeaderLayout.addRight <= rhythmHeaderLayout.panelRight! + 1);
            assert.ok(rhythmHeaderLayout.badgeWidth > 0 && rhythmHeaderLayout.badgeHeight > 0);
            await workoutsTab.click();
            const savedWorkoutLayout = await page.locator(
              '#strength-panel-workouts .strength-template[data-layout-test="true"]'
            ).evaluate(card => {
              const content = card.querySelector<HTMLElement>('.strength-template__content');
              const title = content?.querySelector<HTMLElement>('h3');
              const description = content?.querySelector<HTMLElement>('p');
              const badge = content?.querySelector<HTMLElement>('.strength-template__recommendation-badge');
              const menu = card.querySelector<HTMLElement>('.strength-template__menu > summary');
              const action = card.querySelector<HTMLButtonElement>('.strength-template__actions .btn');
              if (!content || !title || !description || !badge || !menu || !action) {
                throw new Error('Saved workout layout fixture is missing its title, summary, badge, menu, or action.');
              }
              const cardRect = card.getBoundingClientRect();
              const contentRect = content.getBoundingClientRect();
              const titleRect = title.getBoundingClientRect();
              const descriptionRect = description.getBoundingClientRect();
              const badgeRect = badge.getBoundingClientRect();
              const menuRect = menu.getBoundingClientRect();
              const actionRect = action.getBoundingClientRect();
              const overlaps = (a: DOMRect, b: DOMRect) =>
                a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
              return {
                cardRight: cardRect.right,
                cardLeft: cardRect.left,
                contentRight: contentRect.right,
                contentLeft: contentRect.left,
                titleLeft: titleRect.left,
                titleWidth: title.clientWidth,
                titleScrollWidth: title.scrollWidth,
                descriptionLeft: descriptionRect.left,
                badgeText: badge.textContent?.trim(),
                badgeTag: badge.tagName,
                badgeWidth: badgeRect.width,
                badgeHeight: badgeRect.height,
                badgeFontSize: Number.parseFloat(getComputedStyle(badge).fontSize),
                summaryFontSize: Number.parseFloat(getComputedStyle(description).fontSize),
                badgeFitsContent: badgeRect.left >= contentRect.left
                  && badgeRect.right <= contentRect.right,
                badgeInteractiveAncestor: Boolean(badge.closest('button, a')),
                menuRight: menuRect.right,
                menuBottom: menuRect.bottom,
                actionRight: actionRect.right,
                actionTop: actionRect.top,
                actionHeight: actionRect.height,
                contentOverlapsAction: overlaps(contentRect, actionRect),
                viewportWidth: document.documentElement.clientWidth,
                documentWidth: document.documentElement.scrollWidth
              };
            });
            assert.equal(savedWorkoutLayout.viewportWidth, viewportWidth);
            assert.equal(savedWorkoutLayout.documentWidth, viewportWidth,
              `Saved workout card must not overflow at ${viewportWidth}px / ${textSize} text.`);
            assert.ok(savedWorkoutLayout.cardLeft >= 0 && savedWorkoutLayout.cardRight <= viewportWidth);
            assert.ok(savedWorkoutLayout.titleWidth > 0
              && savedWorkoutLayout.titleScrollWidth <= savedWorkoutLayout.titleWidth,
            `Saved workout title must wrap inside its column at ${viewportWidth}px / ${textSize} text.`);
            assert.equal(savedWorkoutLayout.descriptionLeft, savedWorkoutLayout.titleLeft,
              `Saved workout title and muscle groups must remain left-aligned at ${viewportWidth}px / ${textSize} text.`);
            assert.equal(savedWorkoutLayout.badgeText, 'Recommended today');
            assert.equal(savedWorkoutLayout.badgeTag, 'SPAN');
            assert.ok(savedWorkoutLayout.badgeWidth > 0 && savedWorkoutLayout.badgeHeight > 0);
            assert.ok(savedWorkoutLayout.badgeFontSize < savedWorkoutLayout.summaryFontSize,
              `Recommendation badge should stay visually secondary at ${viewportWidth}px / ${textSize} text.`);
            assert.equal(savedWorkoutLayout.badgeFitsContent, true,
              `Recommendation badge must fit the workout content column at ${viewportWidth}px / ${textSize} text.`);
            assert.equal(savedWorkoutLayout.badgeInteractiveAncestor, false);
            assert.ok(Math.abs(savedWorkoutLayout.menuRight - savedWorkoutLayout.actionRight) <= 1,
              `Workout must align beneath the menu at ${viewportWidth}px / ${textSize} text.`);
            assert.ok(savedWorkoutLayout.actionTop >= savedWorkoutLayout.menuBottom,
              `Workout must stay below the menu at ${viewportWidth}px / ${textSize} text.`);
            assert.ok(savedWorkoutLayout.actionHeight >= 40);
            assert.equal(savedWorkoutLayout.contentOverlapsAction, false,
              `Workout action must not overlap long card content at ${viewportWidth}px / ${textSize} text.`);
            const historyHeading = page.locator('#strength-panel-workouts .strength-history-page > .strength-section-heading');
            const historyAction = await historyHeading.evaluate(element => {
              const title = element.querySelector<HTMLElement>('.strength-section-heading__title-row');
              const button = element.querySelector<HTMLElement>('.strength-section-heading__actions .btn');
              if (!title || !button) throw new Error('History heading is missing its title or Log workout action.');
              const titleRect = title.getBoundingClientRect();
              const buttonRect = button.getBoundingClientRect();
              return {
                sharesRow: buttonRect.top < titleRect.bottom && buttonRect.bottom > titleRect.top,
                topOffset: buttonRect.top - titleRect.top,
                overlap: buttonRect.top < titleRect.bottom
                  && buttonRect.bottom > titleRect.top
                  && buttonRect.left < titleRect.right
                  && buttonRect.right > titleRect.left
              };
            });
            assert.equal(historyAction.overlap, false,
              `History Log workout action must not overlap its heading at ${viewportWidth}px / ${textSize} text.`);
            if (historyAction.sharesRow) {
              assert.equal(historyAction.topOffset, 0,
                `History Log workout should top-align with its heading at ${viewportWidth}px / ${textSize} text.`);
            }
          }
          await page.setViewportSize({ width: 375, height: 844 });
          await workoutsTab.click();
          const originalBodyStyles = await page.evaluate(() => ({
            position: document.body.style.position,
            top: document.body.style.top,
            width: document.body.style.width,
            overflow: document.body.style.overflow,
            paddingRight: document.body.style.paddingRight
          }));
          await page.getByRole('button', { name: 'Add workout' }).click();
          const routines = page.getByRole('dialog', { name: 'Add workout' });
          assert.equal((await routines.getAttribute('class'))?.includes('dialog--phone-fullscreen'), true);
          assert.equal(await routines.getByRole('heading', { name: 'Create workout' }).isVisible(), true);
          assert.equal(await routines.getByRole('heading', { name: 'Browse suggested workouts' }).isVisible(), true);
          assert.equal(await routines.getByText('Choose exercises, sets, and reps.').isVisible(), true);
          await page.mouse.move(0, 0);
          const createHoverState = await routines.evaluate(async dialog => {
            const buttons = [
              dialog.querySelector<HTMLElement>('.strength-workout-suggestions__create > .btn'),
              dialog.querySelector<HTMLElement>('.strength-workout-suggestion > .btn')
            ].filter((button): button is HTMLElement => button !== null);
            const createCard = dialog.querySelector<HTMLElement>('.strength-workout-suggestions__create');
            const createButton = createCard?.querySelector<HTMLElement>(':scope > .btn');
            if (!createCard || !createButton) {
              throw new Error('Add workout browser is missing the Create action.');
            }
            await Promise.all(buttons.flatMap(button =>
              button.getAnimations().map(animation => animation.finished.catch(() => undefined))
            ));
            return {
              cardHovered: createCard.matches(':hover'),
              buttonHovered: createButton.matches(':hover')
            };
          });
          assert.equal(createHoverState.cardHovered, false,
            'Create action colors should be measured without the create card hovered.');
          assert.equal(createHoverState.buttonHovered, false,
            'Create action colors should be measured without the button hovered.');
          const createCardLayout = await routines.evaluate(dialog => {
            const createCard = dialog.querySelector<HTMLElement>('.strength-workout-suggestions__create');
            const copy = createCard?.querySelector<HTMLElement>(':scope > div');
            const createButton = createCard?.querySelector<HTMLButtonElement>(':scope > .btn');
            const starterButton = dialog.querySelector<HTMLButtonElement>('.strength-workout-suggestion > .btn');
            if (!createCard || !copy || !createButton || !starterButton) {
              throw new Error('Add workout browser is missing the Create action or starter customization action.');
            }
            const createStyle = getComputedStyle(createButton);
            const starterStyle = getComputedStyle(starterButton);
            const cardRect = createCard.getBoundingClientRect();
            const copyRect = copy.getBoundingClientRect();
            const buttonRect = createButton.getBoundingClientRect();
            return {
              columnCount: getComputedStyle(createCard).gridTemplateColumns.split(' ').length,
              copyRight: copyRect.right,
              buttonLeft: buttonRect.left,
              buttonRight: buttonRect.right,
              cardRight: cardRect.right,
              cardPaddingRight: Number.parseFloat(getComputedStyle(createCard).paddingRight),
              cardBackground: getComputedStyle(createCard).backgroundColor,
              createBackground: createStyle.backgroundColor,
              createBorder: createStyle.borderColor,
              createColor: createStyle.color,
              starterBorder: starterStyle.borderColor,
              createMetrics: {
                height: buttonRect.height,
                fontFamily: createStyle.fontFamily,
                fontSize: createStyle.fontSize,
                fontWeight: createStyle.fontWeight,
                lineHeight: createStyle.lineHeight,
                padding: createStyle.padding,
                borderRadius: createStyle.borderRadius
              },
              starterMetrics: {
                height: starterButton.getBoundingClientRect().height,
                fontFamily: starterStyle.fontFamily,
                fontSize: starterStyle.fontSize,
                fontWeight: starterStyle.fontWeight,
                lineHeight: starterStyle.lineHeight,
                padding: starterStyle.padding,
                borderRadius: starterStyle.borderRadius
              }
            };
          });
          assert.deepEqual(createCardLayout.createMetrics, createCardLayout.starterMetrics,
            `Create action should match starter Customize sizing and typography at ${textSize} text.`);
          assert.equal(createCardLayout.columnCount, 2);
          assert.ok(createCardLayout.buttonLeft > createCardLayout.copyRight,
            `Create action should sit beside its copy at ${textSize} text.`);
          assert.ok(createCardLayout.buttonRight <= createCardLayout.cardRight - createCardLayout.cardPaddingRight + 0.5,
            `Create action should stay inside its card at ${textSize} text.`);
          assert.equal(createCardLayout.createBackground, createCardLayout.cardBackground);
          assert.equal(
            await colorsRenderIdentically(page, createCardLayout.createBorder, createCardLayout.starterBorder),
            true,
            'Create border and starter border should render the same color.'
          );
          assert.equal(
            await colorsRenderIdentically(page, createCardLayout.createColor, createCardLayout.starterBorder),
            true,
            'Create text and starter border should render the same color.'
          );
          const p90xCard = routines.locator('.strength-workout-suggestion').filter({ hasText: 'P90X Ab Ripper' });
          await p90xCard.locator('.strength-workout-suggestion__preview summary').click();
          const routineLayout = await routines.evaluate(dialog => {
          const surface = dialog.querySelector<HTMLElement>('.money-goal-dialog__surface');
            const rect = dialog.getBoundingClientRect();
            if (!surface) throw new Error('Routine browser is missing its shared dialog surface.');
            return {
              viewportWidth: document.documentElement.clientWidth,
              documentWidth: document.documentElement.scrollWidth,
              dialogLeft: rect.left,
              dialogRight: rect.right,
              surfaceWidth: surface.clientWidth,
              surfaceScrollWidth: surface.scrollWidth,
              previewVisible: Boolean(dialog.querySelector('.strength-workout-suggestion__preview[open]'))
            };
          });
          assert.equal(routineLayout.documentWidth, routineLayout.viewportWidth,
            `Strength routine browser must not overflow at ${textSize} text.`);
          assert.ok(routineLayout.dialogLeft >= 0 && routineLayout.dialogRight <= routineLayout.viewportWidth);
          assert.equal(routineLayout.surfaceScrollWidth, routineLayout.surfaceWidth,
            `Strength routine content must fit at ${textSize} text.`);
          assert.equal(routineLayout.previewVisible, true);
          const customization = p90xCard.getByRole('button', { name: 'Customize' });
          await customization.click();
          const editor = page.getByRole('dialog', { name: 'Create workout' });
          assert.equal(await page.getByRole('dialog').count(), 1);
          assert.equal((await editor.getAttribute('class'))?.includes('dialog--phone-fullscreen'), true);
          const workoutEditorForm = editor.locator('form.strength-workout-editor');
          const exerciseStructure = await editor.evaluate(dialog => {
            const form = dialog.querySelector<HTMLFormElement>('form.strength-workout-editor');
            const items = [...(form?.querySelectorAll<HTMLElement>('.strength-exercises__item') ?? [])];
            const twoSetItems = items.filter(item =>
              item.querySelector('.strength-exercises__meta')?.textContent?.includes('2 ×')
            );
            if (!form) throw new Error('P90X customization is missing its shared workout editor form.');
            return {
              exerciseCount: items.length,
              twoSetExerciseCount: twoSetItems.length,
              scrollHeight: form.scrollHeight,
              clientHeight: form.clientHeight,
              overflowY: getComputedStyle(form).overflowY,
              overscrollBehavior: getComputedStyle(form).overscrollBehaviorY,
              bodyPosition: document.body.style.position,
              bodyOverflow: document.body.style.overflow
            };
          });
          assert.equal(exerciseStructure.exerciseCount, 11);
          assert.equal(exerciseStructure.twoSetExerciseCount, 2);
          assert.ok(exerciseStructure.scrollHeight > exerciseStructure.clientHeight,
            `P90X editor must have a bounded scroll area at ${textSize} text.`);
          assert.equal(exerciseStructure.overflowY, 'auto');
          assert.equal(exerciseStructure.overscrollBehavior, 'contain');
          assert.equal(exerciseStructure.bodyPosition, 'fixed');
          assert.equal(exerciseStructure.bodyOverflow, 'hidden');

          const touchSession = await context.newCDPSession(page);
          for (const viewportWidth of [375, 390, 430]) {
            await page.setViewportSize({ width: viewportWidth, height: 844 });
            await workoutEditorForm.evaluate(form => { form.scrollTop = 0; });
            const bounds = await workoutEditorForm.boundingBox();
            if (!bounds) throw new Error('P90X workout editor scroll region is not visible.');
            await page.mouse.move(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
            await page.mouse.wheel(0, 700);
            await page.waitForFunction(() =>
              (document.querySelector<HTMLFormElement>('.money-goal-dialog--strength-workout-editor form.strength-workout-editor')
                ?.scrollTop ?? 0) > 0
            );
            const wheelScrollTop = await workoutEditorForm.evaluate(form => form.scrollTop);
            assert.ok(wheelScrollTop > 0,
              `P90X editor should respond to mouse-wheel scrolling at ${viewportWidth}px / ${textSize} text.`);

            await workoutEditorForm.evaluate(form => { form.scrollTop = 0; });
            const touchTarget = await editor.locator('.strength-exercises__heading h3').boundingBox();
            if (!touchTarget) throw new Error('P90X exercise heading is not visible for touch-scroll testing.');
            const touchX = Math.round(touchTarget.x + Math.min(touchTarget.width / 2, 80));
            const touchY = Math.round(touchTarget.y + touchTarget.height / 2);
            await touchSession.send('Input.dispatchTouchEvent', {
              type: 'touchStart',
              touchPoints: [{ x: touchX, y: touchY, id: 1 }]
            });
            await touchSession.send('Input.dispatchTouchEvent', {
              type: 'touchMove',
              touchPoints: [{ x: touchX, y: touchY - 240, id: 1 }]
            });
            await touchSession.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
            await page.waitForFunction(() =>
              (document.querySelector<HTMLFormElement>('.money-goal-dialog--strength-workout-editor form.strength-workout-editor')
                ?.scrollTop ?? 0) > 0
            );
            const touchScrollTop = await workoutEditorForm.evaluate(form => form.scrollTop);
            assert.ok(touchScrollTop > 0,
              `P90X editor should respond to touch scrolling at ${viewportWidth}px / ${textSize} text.`);
          }

          await page.setViewportSize({ width: 375, height: 844 });
          await workoutEditorForm.evaluate(form => { form.scrollTop = 0; });
          await editor.getByRole('textbox', { name: 'Workout name' }).focus();
          const saveButton = editor.getByRole('button', { name: 'Save workout' });
          let saveReachedByKeyboard = false;
          for (let tab = 0; tab < 100; tab += 1) {
            await page.keyboard.press('Tab');
            if (await saveButton.evaluate(button => document.activeElement === button)) {
              saveReachedByKeyboard = true;
              break;
            }
          }
          assert.equal(saveReachedByKeyboard, true, 'Keyboard tab navigation should reach Save workout.');
          assert.ok(await workoutEditorForm.evaluate(form => form.scrollTop > 0),
            `Keyboard navigation should scroll the P90X editor at ${textSize} text.`);
          await page.keyboard.press('Tab');
          assert.equal(
            await editor.getByRole('button', { name: 'Cancel' }).evaluate(button => document.activeElement === button),
            true,
            'Keyboard tab navigation should reach Cancel.'
          );
          await page.setViewportSize({ width: 844, height: 390 });
          const landscapeScroll = await editor.evaluate(dialog => ({
            scrollHeight: dialog.scrollHeight,
            clientHeight: dialog.clientHeight,
            overflowY: getComputedStyle(dialog).overflowY
          }));
          assert.ok(landscapeScroll.scrollHeight > landscapeScroll.clientHeight,
            `P90X editor should fit a scrollable landscape viewport at ${textSize} text.`);
          assert.equal(landscapeScroll.overflowY, 'auto');
          await page.setViewportSize({ width: 375, height: 390 });
          const shortViewport = await workoutEditorForm.evaluate(form => ({
            scrollHeight: form.scrollHeight,
            clientHeight: form.clientHeight,
            overflowY: getComputedStyle(form).overflowY
          }));
          assert.ok(shortViewport.clientHeight > 0 && shortViewport.scrollHeight > shortViewport.clientHeight,
            `P90X editor should retain a scroll region in a short keyboard-like viewport at ${textSize} text.`);
          assert.equal(shortViewport.overflowY, 'auto');
          await touchSession.detach();
          await editor.getByRole('button', { name: 'Back to Add workout' }).click();
          assert.equal(await page.getByRole('dialog').count(), 1);
          await page.getByRole('dialog', { name: 'Add workout' }).getByRole('button', { name: 'Close Add workout' }).click();
          const restoredBodyStyles = await page.evaluate(() => ({
            position: document.body.style.position,
            top: document.body.style.top,
            width: document.body.style.width,
            overflow: document.body.style.overflow,
            paddingRight: document.body.style.paddingRight
          }));
          assert.deepEqual(restoredBodyStyles, originalBodyStyles,
            'Closing the workout editor should restore background scroll styles.');
          await verifyGuidedSetActionSpacing(page, textSize);
          await verifyGuidedRhythmChoiceLayout(page, textSize);
          await workoutsTab.focus();
          await page.keyboard.press('Home');
          await page.waitForFunction(() => {
            const tab = document.querySelector<HTMLElement>('.strength-page [role="tablist"][aria-label="Strength sections"] [role="tab"][aria-selected="true"]');
            return tab?.textContent?.trim() === 'Insights' && tab === document.activeElement;
          });
          await page.keyboard.press('End');
          await page.waitForFunction(() => {
            const tab = document.querySelector<HTMLElement>('.strength-page [role="tablist"][aria-label="Strength sections"] [role="tab"][aria-selected="true"]');
            return tab?.textContent?.trim() === 'Rhythms' && tab === document.activeElement;
          });
          const rhythmPanel = page.getByRole('tabpanel', { name: 'Rhythms' });
          await rhythmPanel.getByRole('heading', { name: /^Linked Rhythms/ }).waitFor();
          await rhythmPanel.getByRole('button', { name: 'Add Rhythm' }).waitFor();
          await rhythmPanel.getByRole('button', { name: 'Manage links' }).waitFor();
          await page.keyboard.press('Home');
          await page.waitForFunction(() => {
            const tab = document.querySelector<HTMLElement>('.strength-page [role="tablist"][aria-label="Strength sections"] [role="tab"][aria-selected="true"]');
            return tab?.textContent?.trim() === 'Insights' && tab === document.activeElement;
          });
          await insightsTab.click();
          await page.getByRole('region', { name: 'Body insights' }).waitFor();
          for (const viewportWidth of [375, 390, 430]) {
            await page.setViewportSize({ width: viewportWidth, height: 844 });
            const layout = await strengthTabs.evaluate(element => {
              const strength = element.closest<HTMLElement>('.strength-page');
              const score = strength?.querySelector<HTMLElement>(':scope > .fitness-score-summary');
              const panel = strength?.querySelector<HTMLElement>('#strength-panel-body');
              const map = panel?.querySelector<HTMLElement>('.strength-map-card');
              const heading = map?.querySelector<HTMLElement>('.tool-zone__purpose');
              const mapLayout = map?.querySelector<HTMLElement>('.strength-map-layout');
              if (!strength || !score || !panel || !map || !heading || !mapLayout) {
                throw new Error('Strength Insights panel is missing its shared score, insights zone, or map.');
              }
              const pageRect = strength.getBoundingClientRect();
              const scoreRect = score.getBoundingClientRect();
              const tabsRect = element.getBoundingClientRect();
              const mapRect = map.getBoundingClientRect();
              const mapLayoutRect = mapLayout.getBoundingClientRect();
              return {
                documentWidth: document.documentElement.scrollWidth,
                viewportWidth: document.documentElement.clientWidth,
                panelVisible: !panel.hidden,
                scoreWidth: scoreRect.width,
                tabsWidth: tabsRect.width,
                mapLeft: mapRect.left,
                mapRight: mapRect.right,
                pageLeft: pageRect.left,
                pageRight: pageRect.right,
                headingFits: heading.scrollWidth <= heading.clientWidth,
                mapFits: mapLayoutRect.left >= mapRect.left && mapLayoutRect.right <= mapRect.right
              };
            });
            assert.equal(layout.viewportWidth, viewportWidth);
            assert.equal(layout.documentWidth, viewportWidth,
              `Strength must not overflow at ${viewportWidth}px / ${textSize} text.`);
            assert.equal(layout.panelVisible, true);
            assert.ok(layout.scoreWidth > 0 && layout.tabsWidth > 0);
            assert.ok(layout.mapLeft >= layout.pageLeft && layout.mapRight <= layout.pageRight);
            assert.equal(layout.headingFits, true,
              `Strength Insights title must fit at ${viewportWidth}px / ${textSize} text.`);
            assert.equal(layout.mapFits, true,
              `Strength body map must fit at ${viewportWidth}px / ${textSize} text.`);
          }
        }

        await page.setViewportSize({ width: 1280, height: 900 });
        await page.getByRole('button', { name: /All Foundations/ }).click();
        await page.getByRole('button', { name: /Open Flexibility foundation details/ }).click();
        const flexibilityTabs = page.getByRole('tablist', { name: 'Flexibility sections' });
        const flexibilityInsightsTab = flexibilityTabs.getByRole('tab', { name: 'Insights' });
        const flexibilityRoutinesTab = flexibilityTabs.getByRole('tab', { name: 'Routines' });
        const flexibilityRhythmsTab = flexibilityTabs.getByRole('tab', { name: 'Rhythms' });
        await flexibilityInsightsTab.click();
        assert.equal(await flexibilityInsightsTab.getAttribute('aria-selected'), 'true',
          'Flexibility Insights must select its existing Body panel.');
        for (const textSize of ['small', 'medium', 'large'] as const) {
          await page.setViewportSize({ width: 375, height: 844 });
          for (let attempt = 0; attempt < 3; attempt += 1) {
            if (await categorySizeToggle.getAttribute('data-text-size') === textSize) break;
            await setPreviewTextSize(page, textSize);
          }
          assert.equal(await categorySizeToggle.getAttribute('data-text-size'), textSize);
          for (const viewportWidth of [375, 390, 430]) {
            await page.setViewportSize({ width: viewportWidth, height: 844 });
            await flexibilityInsightsTab.click();
            await page.getByRole('region', { name: 'Body insights' }).waitFor();
            assert.equal(
              await page.locator('#flexibility-panel-body').getByRole('button', { name: 'Log Shoulders' }).count(),
              0,
              'The selected-region log action must stay out of Flexibility Body.'
            );
            const bodyLayout = await page.locator('#flexibility-panel-body').evaluate(panel => {
              const map = panel.querySelector<HTMLElement>('.flexibility-map-card');
              const heading = map?.querySelector<HTMLElement>('.tool-zone__purpose');
              const mapLayout = map?.querySelector<HTMLElement>('.strength-map-layout');
              const tabs = document.querySelector<HTMLElement>('.flexibility-view > [role="tablist"]');
              if (!heading || !map || !mapLayout || !tabs) {
                throw new Error('Flexibility Body is missing its insights zone, shared map layout, or section tabs.');
              }
              const mapRect = map.getBoundingClientRect();
              const tabsRect = tabs.getBoundingClientRect();
              const mapLayoutRect = mapLayout.getBoundingClientRect();
              return {
                documentWidth: document.documentElement.scrollWidth,
                viewportWidth: document.documentElement.clientWidth,
                headingFits: heading.scrollWidth <= heading.clientWidth,
                headingOffset: mapRect.top - tabsRect.bottom,
                mapFits: mapLayoutRect.left >= mapRect.left && mapLayoutRect.right <= mapRect.right
              };
            });
            assert.equal(bodyLayout.documentWidth, viewportWidth,
              `Flexibility Body must not overflow at ${viewportWidth}px / ${textSize} text.`);
            assert.equal(bodyLayout.viewportWidth, viewportWidth);
            assert.equal(bodyLayout.headingFits, true);
            assert.ok(bodyLayout.headingOffset >= 16,
              `Flexibility Body insights need breathing room below the tabs at ${viewportWidth}px / ${textSize} text.`);
            assert.equal(bodyLayout.mapFits, true);

            await flexibilityRoutinesTab.click();
            const routinesPanel = page.locator('#flexibility-panel-routines');
            await routinesPanel.getByRole('heading', { name: 'My routines' }).waitFor();
            assert.equal(await routinesPanel.getByText('Your stretches, ready when you are.', { exact: true }).isVisible(), true);
            assert.equal(await routinesPanel.getByRole('button', { name: 'Add routine' }).isVisible(), true);
            assert.equal(await routinesPanel.getByRole('heading', { name: 'History' }).isVisible(), true);
            assert.equal(await routinesPanel.getByText('Your completed stretches.', { exact: true }).isVisible(), true);
            assert.equal(await routinesPanel.getByRole('button', { name: 'Log stretch' }).isVisible(), true);
            assert.equal(await routinesPanel.getByText('No stretches logged yet.', { exact: true }).isVisible(), true);
            assert.equal(await routinesPanel.getByText('No routines saved yet. Add a suggested routine or create your own.', { exact: true }).isVisible(), true);
            const routineHeadings = await routinesPanel.locator('.strength-section-heading').evaluateAll(headings => {
              const tabsRect = document.querySelector<HTMLElement>(
                '.flexibility-view > [role="tablist"]'
              )!.getBoundingClientRect();
              return headings.map(element => {
                const heading = element as HTMLElement;
                const title = heading.querySelector<HTMLElement>('.strength-section-heading__title-row');
                const action = heading.querySelector<HTMLElement>('.strength-section-heading__actions .btn');
                const titleRect = title?.getBoundingClientRect();
                const actionRect = action?.getBoundingClientRect();
                return {
                  offset: heading.getBoundingClientRect().top - tabsRect.bottom,
                  overlap: Boolean(titleRect && actionRect
                    && titleRect.top < actionRect.bottom
                    && actionRect.top < titleRect.bottom
                    && titleRect.left < actionRect.right
                    && actionRect.left < titleRect.right)
                };
              });
            });
            assert.equal(routineHeadings.length, 2);
            assert.equal(routineHeadings[0]!.overlap, false,
              `Flexibility routine actions must not overlap headings at ${viewportWidth}px / ${textSize} text.`);
            assert.equal(routineHeadings[1]!.overlap, false,
              `Flexibility history actions must not overlap headings at ${viewportWidth}px / ${textSize} text.`);
            assert.ok(routineHeadings[0]!.offset >= 16,
              `Flexibility Routines needs breathing room below the tabs at ${viewportWidth}px / ${textSize} text.`);
            assert.ok(Math.abs(routineHeadings[0]!.offset - bodyLayout.headingOffset) < 0.5,
              `Flexibility Body and Routines should share a tab-panel offset at ${viewportWidth}px / ${textSize} text.`);
            const routineSpacing = await routinesPanel.locator('.flexibility-routine-collection').evaluate(collection => {
              const sections = collection.querySelectorAll<HTMLElement>(':scope > .strength-workout-section');
              if (sections.length !== 2) throw new Error('Flexibility Routines and History must remain separate sections.');
              return {
                rowGap: getComputedStyle(collection).rowGap,
                sectionGap: sections[1]!.getBoundingClientRect().top - sections[0]!.getBoundingClientRect().bottom
              };
            });
            assert.equal(routineSpacing.rowGap, '18px',
              'Flexibility must reuse Strength’s section gap for both empty and populated routine content.');
            assert.ok(routineSpacing.sectionGap >= 17,
              `Flexibility History must be separated from My routines at ${viewportWidth}px / ${textSize} text.`);
            assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), viewportWidth,
              `Flexibility Routines must not overflow at ${viewportWidth}px / ${textSize} text.`);

            const logButton = routinesPanel.getByRole('button', { name: 'Log stretch' });
            await logButton.click();
            const stretchLogDialog = page.getByRole('dialog', { name: 'Log a stretch' });
            const shouldersCheckbox = stretchLogDialog.getByRole('checkbox', { name: 'Shoulders' });
            if (!await shouldersCheckbox.isChecked()) await shouldersCheckbox.check();
            const modalLayout = await stretchLogDialog.evaluate(dialog => {
              const scrollRegion = dialog.querySelector<HTMLElement>('.money-goal-dialog__scroll-region');
              const close = dialog.querySelector<HTMLElement>('.money-goal-dialog__close');
              const date = dialog.querySelector<HTMLInputElement>('#flexibility-log-date');
              const minutes = dialog.querySelector<HTMLInputElement>('#flexibility-log-minutes');
              const notes = dialog.querySelector<HTMLTextAreaElement>('#flexibility-log-notes');
              const actions = dialog.querySelector<HTMLElement>('.money-goal-dialog__actions');
              const save = dialog.querySelector<HTMLButtonElement>('button[type="submit"]');
              const tiles = [...dialog.querySelectorAll<HTMLElement>('.checkbox-tile-options__tile')];
              const checkbox = dialog.querySelector<HTMLInputElement>('.checkbox-tile-options__tile input');
              if (!scrollRegion || !close || !date || !minutes || !notes || !actions || !save || !checkbox
                || tiles.length === 0) {
                throw new Error('Stretch logging is missing its shared dialog, fields, or selection tiles.');
              }
              const dialogRect = dialog.getBoundingClientRect();
              const closeRect = close.getBoundingClientRect();
              const scrollRect = scrollRegion.getBoundingClientRect();
              return {
                dialogBounds: {
                  left: dialogRect.left,
                  top: dialogRect.top,
                  width: dialogRect.width,
                  height: dialogRect.height
                },
                viewportWidth: document.documentElement.clientWidth,
                viewportHeight: document.documentElement.clientHeight,
                documentWidth: document.documentElement.scrollWidth,
                scrollOverflowY: getComputedStyle(scrollRegion).overflowY,
                scrollHeight: scrollRegion.scrollHeight,
                scrollClientHeight: scrollRegion.clientHeight,
                closeHeight: closeRect.height,
                closeInsideViewport: closeRect.top >= 0 && closeRect.bottom <= document.documentElement.clientHeight,
                dateHeight: date.getBoundingClientRect().height,
                minutesHeight: minutes.getBoundingClientRect().height,
                notesHeight: notes.getBoundingClientRect().height,
                actionBounds: (() => {
                  const rect = actions.getBoundingClientRect();
                  return { top: rect.top, bottom: rect.bottom };
                })(),
                scrollBounds: { top: scrollRect.top, bottom: scrollRect.bottom },
                saveEnabled: !save.disabled,
                tileHeights: tiles.map(tile => tile.getBoundingClientRect().height),
                checkboxSize: (() => {
                  const rect = checkbox.getBoundingClientRect();
                  return { width: rect.width, height: rect.height };
                })()
              };
            });
            assert.equal((await stretchLogDialog.getAttribute('class'))?.includes('dialog--phone-fullscreen'), true);
            assert.equal((await stretchLogDialog.getAttribute('class'))?.includes('money-goal-dialog--scrollable-body'), true);
            assert.deepEqual(modalLayout.dialogBounds, {
              left: 0,
              top: 0,
              width: viewportWidth,
              height: 844
            });
            assert.equal(modalLayout.viewportWidth, viewportWidth);
            assert.equal(modalLayout.viewportHeight, 844);
            assert.equal(modalLayout.documentWidth, viewportWidth,
              `Stretch logging must not overflow at ${viewportWidth}px / ${textSize} text.`);
            assert.equal(modalLayout.scrollOverflowY, 'auto');
            assert.ok(modalLayout.closeHeight >= 44 && modalLayout.closeInsideViewport);
            assert.ok(modalLayout.dateHeight >= 44 && modalLayout.minutesHeight >= 44);
            assert.ok(modalLayout.notesHeight >= 72);
            assert.ok(modalLayout.saveEnabled);
            assert.ok(modalLayout.tileHeights.every(height => height >= 44));
            assert.deepEqual(modalLayout.checkboxSize, { width: 18, height: 18 });

            const scrollRegion = stretchLogDialog.getByRole('region', { name: 'Log a stretch content' });
            if (modalLayout.scrollHeight > modalLayout.scrollClientHeight) {
              await scrollRegion.focus();
              await page.keyboard.press('End');
              await page.waitForFunction(() =>
                (document.querySelector<HTMLElement>('.money-goal-dialog__scroll-region')?.scrollTop ?? 0) > 0
              );
              const endScroll = await stretchLogDialog.evaluate(dialog => {
                const region = dialog.querySelector<HTMLElement>('.money-goal-dialog__scroll-region');
                const actions = dialog.querySelector<HTMLElement>('.money-goal-dialog__actions');
                if (!region || !actions) throw new Error('Stretch logging lost its independent scroll region or actions.');
                const regionRect = region.getBoundingClientRect();
                const actionsRect = actions.getBoundingClientRect();
                return {
                  scrollTop: region.scrollTop,
                  regionBounds: { top: regionRect.top, bottom: regionRect.bottom },
                  actionBounds: { top: actionsRect.top, bottom: actionsRect.bottom },
                  actionsVisible: actionsRect.top >= regionRect.top - 1 && actionsRect.bottom <= regionRect.bottom + 1
                };
              });
              assert.ok(endScroll.scrollTop > 0);
              assert.equal(endScroll.actionsVisible, true,
                `Keyboard End should reveal Save and Cancel inside the independently scrolling content: ${JSON.stringify(endScroll)}.`);
              await page.keyboard.press('Home');
              await page.waitForFunction(() =>
                (document.querySelector<HTMLElement>('.money-goal-dialog__scroll-region')?.scrollTop ?? -1) === 0
              );
            } else {
              assert.ok(
                modalLayout.actionBounds.top >= modalLayout.scrollBounds.top - 1
                  && modalLayout.actionBounds.bottom <= modalLayout.scrollBounds.bottom + 1,
                `Stretch dialog actions should remain visible when the content fits without scrolling: ${JSON.stringify(modalLayout)}.`
              );
            }
            await stretchLogDialog.getByRole('button', { name: 'Close stretch session' }).click();
            assert.equal(await logButton.evaluate(button => document.activeElement === button), true,
              'Closing stretch logging should return focus to the Routines Log stretch action.');

            await flexibilityRhythmsTab.click();
            const rhythmPanel = page.locator('#flexibility-panel-rhythms');
            await rhythmPanel.getByRole('heading', { name: /^Linked Rhythms/ }).waitFor();
            assert.equal(await rhythmPanel.getByText('Your routines for building flexibility.', { exact: true }).isVisible(), true);
            assert.equal(await rhythmPanel.getByRole('button', { name: 'Manage links' }).isVisible(), true);
            assert.equal(await rhythmPanel.getByRole('button', { name: 'Add Rhythm' }).isVisible(), true);
            assert.equal(await rhythmPanel.getByText('No Rhythms are linked to Flexibility yet.', { exact: true }).isVisible(), true);
            const rhythmHeading = await rhythmPanel.locator('.strength-section-heading').evaluate(element => {
              const heading = element as HTMLElement;
              const tabsRect = document.querySelector<HTMLElement>(
                '.flexibility-view > [role="tablist"]'
              )!.getBoundingClientRect();
              const title = heading.querySelector<HTMLElement>('.strength-section-heading__title-row');
              const actions = heading.querySelector<HTMLElement>('.strength-section-heading__actions');
              const titleRect = title?.getBoundingClientRect();
              const actionsRect = actions?.getBoundingClientRect();
              return {
                overlap: Boolean(titleRect && actionsRect
                  && titleRect.top < actionsRect.bottom
                  && actionsRect.top < titleRect.bottom
                  && titleRect.left < actionsRect.right
                  && actionsRect.left < titleRect.right),
                offset: heading.getBoundingClientRect().top - tabsRect.bottom,
                badgeSize: heading.querySelector<HTMLElement>('.strength-linked-rhythms-count')?.getBoundingClientRect().width ?? 0
              };
            });
            assert.equal(rhythmHeading.overlap, false,
              `Flexibility Rhythm actions must not overlap headings at ${viewportWidth}px / ${textSize} text.`);
            assert.ok(rhythmHeading.badgeSize > 0);
            assert.ok(Math.abs(rhythmHeading.offset - bodyLayout.headingOffset) < 0.5,
              `Flexibility Body and Rhythms should share a tab-panel offset at ${viewportWidth}px / ${textSize} text.`);
            assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), viewportWidth,
              `Flexibility Rhythms must not overflow at ${viewportWidth}px / ${textSize} text.`);

            await flexibilityInsightsTab.click();
            await page.getByRole('button', { name: 'Stretch interval settings' }).click();
            const intervalDialog = page.getByRole('dialog', { name: 'Stretch intervals' });
            assert.equal((await intervalDialog.getAttribute('class'))?.includes('dialog--phone-fullscreen'), true);
            const intervalLayout = await intervalDialog.evaluate(dialog => {
              const body = dialog.querySelector<HTMLElement>('.flexibility-settings-dialog__body');
              const surface = dialog.querySelector<HTMLElement>('.money-goal-dialog__surface');
              const row = dialog.querySelector<HTMLElement>('.flexibility-settings__row');
              const region = row?.querySelector<HTMLElement>(':scope > span');
              const field = row?.querySelector<HTMLElement>('.flexibility-settings__field');
              const trigger = dialog.querySelector<HTMLElement>('.flexibility-settings__select-trigger');
              if (!body || !surface || !region || !field || !trigger) {
                throw new Error('Stretch intervals are missing their scroll body or standard field layout.');
              }
              const regionRect = region.getBoundingClientRect();
              const fieldRect = field.getBoundingClientRect();
              const triggerRect = trigger.getBoundingClientRect();
              return {
                overflowY: getComputedStyle(body).overflowY,
                bodyHeight: body.clientHeight,
                dialogWidth: dialog.getBoundingClientRect().width,
                surfaceWidth: surface.getBoundingClientRect().width,
                documentWidth: document.documentElement.scrollWidth,
                regionRight: regionRect.right,
                fieldLeft: fieldRect.left,
                triggerHeight: triggerRect.height
              };
            });
            assert.equal(intervalLayout.overflowY, 'auto');
            assert.ok(intervalLayout.bodyHeight > 0);
            assert.ok(intervalLayout.dialogWidth <= viewportWidth);
            assert.ok(intervalLayout.surfaceWidth <= viewportWidth);
            assert.equal(intervalLayout.documentWidth, viewportWidth,
              `Stretch intervals must not overflow at ${viewportWidth}px / ${textSize} text.`);
            assert.ok(intervalLayout.fieldLeft >= intervalLayout.regionRight - 1);
            assert.ok(intervalLayout.triggerHeight >= 44);
            if (textSize === 'small' && viewportWidth === 375) {
              const shoulders = intervalDialog.getByRole('combobox', { name: 'Shoulders stretch interval' });
              const savedShoulderInterval = (await shoulders.textContent())?.trim();
              await shoulders.click();
              await intervalDialog.getByRole('listbox', { name: 'Shoulders stretch interval' }).waitFor();
              const anchored = await intervalDialog.evaluate(dialog => {
                const menuElement = dialog.querySelector<HTMLElement>('[role="listbox"]');
                const trigger = dialog.querySelector<HTMLElement>(
                  '.flexibility-settings__select-trigger[aria-label="Shoulders stretch interval"]'
                );
                if (!menuElement || !trigger) throw new Error('Interval choices are missing their anchored trigger or menu.');
                const menu = menuElement.getBoundingClientRect();
                const field = trigger.getBoundingClientRect();
                return {
                  left: menu.left,
                  right: menu.right,
                  top: menu.top,
                  bottom: menu.bottom,
                  fieldLeft: field.left,
                  fieldRight: field.right,
                  viewportWidth: document.documentElement.clientWidth,
                  viewportHeight: document.documentElement.clientHeight
                };
              });
              assert.equal(anchored.left, anchored.fieldLeft);
              assert.equal(anchored.right, anchored.fieldRight);
              assert.ok(anchored.top >= 0 && anchored.bottom <= anchored.viewportHeight);
              await page.keyboard.press('Home');
              await page.keyboard.press('Enter');
              assert.equal((await shoulders.textContent())?.trim(), 'Every 1 day');
              await intervalDialog.getByRole('button', { name: 'Cancel' }).click();
              await page.getByRole('button', { name: 'Stretch interval settings' }).click();
              const reopenedShoulders = page.getByRole('dialog', { name: 'Stretch intervals' })
                .getByRole('combobox', { name: 'Shoulders stretch interval' });
              assert.equal((await reopenedShoulders.textContent())?.trim(), savedShoulderInterval);
              await page.getByRole('dialog', { name: 'Stretch intervals' })
                .getByRole('button', { name: 'Cancel' }).click();
            } else {
              await intervalDialog.getByRole('button', { name: 'Cancel' }).click();
            }
          }
        }

        await page.setViewportSize({ width: 375, height: 844 });
        await flexibilityRoutinesTab.click();
        await page.getByRole('button', { name: 'Add routine' }).click();
        const flexibilityLibrary = page.getByRole('dialog', { name: 'Add routine' });
        await flexibilityLibrary.getByRole('button', { name: 'Customize' }).first().click();
        const flexibilityRoutineEditor = page.getByRole('dialog', { name: 'Preview routine' });
        await flexibilityRoutineEditor.getByRole('button', { name: 'Add to Saved' }).click();
        await page.getByRole('heading', { name: 'Daily Stretch' }).waitFor();
        const populatedRoutineSpacing = await page.locator('#flexibility-panel-routines .flexibility-routine-collection')
          .evaluate(collection => {
            const sections = collection.querySelectorAll<HTMLElement>(':scope > .strength-workout-section');
            if (collection.querySelector('.strength-template-list')?.children.length === 0 || sections.length !== 2) {
              throw new Error('A saved Flexibility routine and its History section must render together.');
            }
            return {
              rowGap: getComputedStyle(collection).rowGap,
              sectionGap: sections[1]!.getBoundingClientRect().top - sections[0]!.getBoundingClientRect().bottom
            };
          });
        assert.equal(populatedRoutineSpacing.rowGap, '18px');
        assert.ok(populatedRoutineSpacing.sectionGap >= 17);

        await page.locator('#flexibility-panel-routines')
          .getByRole('button', { name: 'Log stretch' }).click();
        const historyLog = page.getByRole('dialog', { name: 'Log a stretch' });
        const neckCheckbox = historyLog.getByRole('checkbox', { name: 'Neck' });
        if (!await neckCheckbox.isChecked()) await neckCheckbox.check();
        await historyLog.locator('#flexibility-log-minutes').fill('5');
        await historyLog.getByRole('textbox', { name: 'Notes (optional)' }).fill('Synthetic history note');
        await historyLog.getByRole('button', { name: 'Save stretch' }).click();
        const unlinkedSaveDialog = page.getByRole('dialog', { name: 'Save without a Rhythm?' });
        if (await unlinkedSaveDialog.count()) {
          await unlinkedSaveDialog.getByRole('button', { name: 'Save stretch only' }).click();
        }
        const manualHistoryCard = page.locator('.flexibility-history__item').first();
        await manualHistoryCard.waitFor();
        assert.equal(await manualHistoryCard.getByRole('heading', { name: 'Manual Stretch', level: 3 }).isVisible(), true);
        assert.equal(await manualHistoryCard.getByText('Synthetic history note', { exact: true }).isVisible(), true);
        for (const textSize of ['small', 'medium', 'large'] as const) {
          await setPreviewTextSize(page, textSize);
          for (const viewportWidth of [375, 390, 430] as const) {
            await page.setViewportSize({ width: viewportWidth, height: 844 });
            const layout = await manualHistoryCard.evaluate(card => {
              const title = card.querySelector<HTMLElement>('.flexibility-history__title');
              const details = card.querySelector<HTMLElement>('.flexibility-history__details');
              const note = card.querySelector<HTMLElement>('.flexibility-history__note');
              const actions = card.querySelector<HTMLElement>('.flexibility-history__actions');
              const buttons = [...(actions?.querySelectorAll<HTMLButtonElement>('button') ?? [])];
              if (!title || !details || !note || !actions || buttons.length !== 2) {
                throw new Error('Manual Stretch history is missing its title, details, note, or paired actions.');
              }
              const rect = (element: HTMLElement) => {
                const bounds = element.getBoundingClientRect();
                return { top: bounds.top, bottom: bounds.bottom, left: bounds.left, right: bounds.right };
              };
              return {
                titleText: title.textContent?.trim(),
                details: details.textContent?.trim(),
                documentWidth: document.documentElement.scrollWidth,
                viewportWidth: document.documentElement.clientWidth,
                cardRight: card.getBoundingClientRect().right,
                titleBounds: rect(title),
                detailsBounds: rect(details),
                note: rect(note),
                actions: rect(actions),
                actionDirection: getComputedStyle(actions).flexDirection,
                actionGap: getComputedStyle(actions).columnGap,
                buttonBounds: buttons.map(rect),
                detailsFits: details.scrollWidth <= details.clientWidth,
                noteFits: note.scrollWidth <= note.clientWidth
              };
            });
            assert.equal(layout.viewportWidth, viewportWidth);
            assert.equal(layout.documentWidth, viewportWidth,
              `Manual Stretch history must not overflow at ${viewportWidth}px / ${textSize} text.`);
            assert.ok(layout.cardRight <= viewportWidth + 1);
            assert.equal(layout.titleText, 'Manual Stretch');
            assert.match(layout.details ?? '', /5 min/);
            assert.doesNotMatch(layout.details ?? '', /T\d{2}:\d{2}/,
              'Manual Stretch history must not invent a time.');
            assert.equal(layout.actionDirection, 'row');
            assert.equal(layout.actionGap, '8px');
            assert.equal(Math.abs(layout.buttonBounds[0]!.top - layout.buttonBounds[1]!.top) < 1, true,
              `Edit and Delete should remain side by side at ${viewportWidth}px / ${textSize} text.`);
            assert.ok(layout.detailsBounds.top >= layout.titleBounds.bottom);
            assert.ok(layout.note.top >= layout.detailsBounds.bottom);
            assert.ok(layout.actions.top >= layout.note.bottom);
            assert.equal(layout.detailsFits, true);
            assert.equal(layout.noteFits, true);
          }
        }

        await page.setViewportSize({ width: 812, height: 375 });
        await flexibilityInsightsTab.click();
        await page.getByRole('button', { name: 'Stretch interval settings' }).click();
        const landscapeIntervals = page.getByRole('dialog', { name: 'Stretch intervals' });
        const landscapeBounds = await landscapeIntervals.evaluate(dialog => {
          const rect = dialog.getBoundingClientRect();
          const body = dialog.querySelector<HTMLElement>('.flexibility-settings-dialog__body');
          const close = dialog.querySelector<HTMLElement>('.money-goal-dialog__close');
          if (!body || !close) throw new Error('Landscape interval editor is missing its scroll body or Close control.');
          return {
            left: rect.left,
            top: rect.top,
            width: rect.width,
            height: rect.height,
            viewportWidth: document.documentElement.clientWidth,
            viewportHeight: document.documentElement.clientHeight,
            bodyOverflowY: getComputedStyle(body).overflowY,
            closeHeight: close.getBoundingClientRect().height
          };
        });
        assert.equal(landscapeBounds.left, 0);
        assert.equal(landscapeBounds.top, 0);
        assert.equal(landscapeBounds.width, landscapeBounds.viewportWidth);
        assert.equal(landscapeBounds.height, landscapeBounds.viewportHeight);
        assert.equal(landscapeBounds.bodyOverflowY, 'auto');
        assert.ok(landscapeBounds.closeHeight > 0);
        await landscapeIntervals.getByRole('button', { name: 'Cancel' }).click();

        await page.setViewportSize({ width: 1280, height: 900 });
        await areaNavigation.getByRole('button', { name: 'Faith' }).click();
        const faithTabs = page.getByRole('tablist', { name: 'Faith content' });
        await faithTabs.getByRole('tab', { name: 'Rhythms' }).click();

        for (const textSize of ['small', 'medium', 'large'] as const) {
          await page.setViewportSize({ width: 375, height: 844 });
          for (let attempt = 0; attempt < 3; attempt += 1) {
            if (await categorySizeToggle.getAttribute('data-text-size') === textSize) break;
            await setPreviewTextSize(page, textSize);
          }
          assert.equal(await categorySizeToggle.getAttribute('data-text-size'), textSize);
          await page.getByRole('button', { name: 'Add Rhythm' }).click();
          const rhythmEditor = page.getByRole('dialog', { name: 'Add Rhythm' });
          await rhythmEditor.getByRole('button', { name: /Choose categories/ }).click();
          const categoryPicker = page.locator('.money-goal-dialog--category-picker');
          await categoryPicker.waitFor();
          const categoryRow = categoryPicker.locator('[data-picker-category-id]').first();

          await categoryRow.focus();
          await page.keyboard.press('Enter');
          await categoryPicker.getByRole('heading', { name: 'Faith' }).waitFor();
          assert.equal(await categoryPicker.locator('.rhythm-association-picker__category-detail').count(), 1);
          const detailLayout = await categoryPicker.evaluate(dialog => {
            const surface = dialog.querySelector<HTMLElement>('.money-goal-dialog__surface');
            const options = [...dialog.querySelectorAll<HTMLElement>('.rhythm-association-picker__detail-option')];
            if (!surface || options.length === 0) throw new Error('Category detail is missing its sheet or Foundation options.');
            return {
              dialogBounds: (() => {
                const rect = dialog.getBoundingClientRect();
                return { left: rect.left, top: rect.top, width: rect.width, height: rect.height };
              })(),
              surfaceBounds: (() => {
                const rect = surface.getBoundingClientRect();
                return { left: rect.left, top: rect.top, width: rect.width, height: rect.height };
              })(),
              optionHeights: options.map(option => option.getBoundingClientRect().height),
              optionGroupLabel: dialog.querySelector('[role="group"]')?.getAttribute('aria-label'),
              documentWidth: document.documentElement.scrollWidth,
              viewportWidth: document.documentElement.clientWidth,
              headingFocused: document.activeElement?.textContent?.trim() === 'Faith'
            };
          });
          assert.deepEqual(detailLayout.dialogBounds, { left: 0, top: 0, width: 375, height: 844 });
          assert.equal(detailLayout.surfaceBounds.width, 375);
          assert.ok(detailLayout.surfaceBounds.height > 0);
          assert.equal(detailLayout.documentWidth, detailLayout.viewportWidth);
          assert.ok(detailLayout.optionHeights.every(height => height >= 44));
          assert.equal(detailLayout.headingFocused, true);

          const backButton = categoryPicker.locator('.rhythm-association-picker__back');
          await backButton.focus();
          await page.keyboard.press('Enter');
          await categoryRow.waitFor();
          assert.equal(await page.evaluate(() => (document.activeElement as HTMLElement | null)?.dataset.pickerCategoryId),
            await categoryRow.getAttribute('data-picker-category-id'));

          await page.keyboard.press('Enter');
          await categoryPicker.getByRole('heading', { name: 'Faith' }).waitFor();
          const initialSheetBounds = await categoryPicker.locator('.money-goal-dialog__surface').evaluate(surface => {
            const rect = surface.getBoundingClientRect();
            return { left: rect.left, top: rect.top, width: rect.width, height: rect.height };
          });
          const categoryToggle = categoryPicker.getByRole('button', { name: /^(Add|Remove) Faith category$/ });
          if (await categoryToggle.getAttribute('aria-pressed') !== 'true') await categoryToggle.click();
          const firstPractice = categoryPicker.locator('.rhythm-association-picker__detail-option').first();
          const practiceLabel = await firstPractice.getAttribute('aria-label');
          await firstPractice.click();
          assert.equal(await firstPractice.getAttribute('aria-pressed'), 'true');
          await categoryPicker.getByRole('button', { name: 'Done', exact: true }).click();
          await categoryPicker.getByRole('heading', { name: 'Choose categories' }).waitFor();
          const listState = await categoryPicker.evaluate(dialog => {
            const surface = dialog.querySelector<HTMLElement>('.money-goal-dialog__surface');
            const categoryList = dialog.querySelector<HTMLElement>('.rhythm-association-picker__category-list');
            const rows = [...dialog.querySelectorAll<HTMLElement>('.rhythm-association-picker__category-row')];
            const row = rows[0];
            const summary = row?.querySelector<HTMLElement>('.rhythm-association-picker__category-summary');
            const indicator = row?.querySelector<HTMLElement>('.rhythm-association-picker__selection-indicator');
            if (!surface || !categoryList || !row || !summary || !indicator) {
              throw new Error('Category list is missing its selected summary or validity indicator.');
            }
            const surfaceRect = surface.getBoundingClientRect();
            return {
              surfaceBounds: {
                left: surfaceRect.left,
                top: surfaceRect.top,
                width: surfaceRect.width,
                height: surfaceRect.height
              },
              categoryCount: rows.length,
              rowHeight: row.getBoundingClientRect().height,
              summaryText: summary.textContent?.trim(),
              summaryTitle: summary.title,
              indicatorText: indicator.textContent?.trim(),
              oneCategoryPicker: document.querySelectorAll('.money-goal-dialog--category-picker').length,
              oneCategoryList: document.querySelectorAll('.rhythm-association-picker__category-list').length,
              documentWidth: document.documentElement.scrollWidth,
              viewportWidth: document.documentElement.clientWidth
            };
          });
          assert.deepEqual(listState.surfaceBounds, initialSheetBounds,
            `Category list and detail must use the same sheet dimensions at ${textSize}.`);
          assert.ok(listState.categoryCount > 0);
          assert.ok(listState.rowHeight >= 44);
          assert.ok(listState.summaryText?.length);
          assert.equal(listState.summaryTitle, practiceLabel);
          assert.equal(listState.indicatorText, '✓');
          assert.equal(listState.oneCategoryPicker, 1);
          assert.equal(listState.oneCategoryList, 1);

          for (const viewportWidth of [375, 390, 430]) {
            await page.setViewportSize({ width: viewportWidth, height: 844 });
            const phoneLayout = await categoryPicker.evaluate(dialog => {
              const rows = [...dialog.querySelectorAll<HTMLElement>('.rhythm-association-picker__category-row')];
              const summary = dialog.querySelector<HTMLElement>('.rhythm-association-picker__category-summary');
              const surface = dialog.querySelector<HTMLElement>('.money-goal-dialog__surface');
              if (!surface || rows.length === 0 || !summary) {
                throw new Error('Category picker is missing its list rows or selected summary.');
              }
              const surfaceRect = surface.getBoundingClientRect();
              return {
                viewportWidth: document.documentElement.clientWidth,
                documentWidth: document.documentElement.scrollWidth,
                surfaceLeft: surfaceRect.left,
                surfaceRight: surfaceRect.right,
                summaryWidth: summary.getBoundingClientRect().width,
                summaryScrollWidth: summary.scrollWidth,
                summaryClientWidth: summary.clientWidth,
                rowRights: rows.map(row => row.getBoundingClientRect().right)
              };
            });
            assert.equal(phoneLayout.documentWidth, viewportWidth,
              `Category picker must not overflow at ${viewportWidth}px / ${textSize}.`);
            assert.equal(phoneLayout.viewportWidth, viewportWidth);
            assert.equal(phoneLayout.surfaceLeft, 0);
            assert.equal(phoneLayout.surfaceRight, viewportWidth);
            assert.ok(phoneLayout.rowRights.every(right => right <= viewportWidth));
            assert.ok(phoneLayout.summaryWidth > 0);
            assert.ok(phoneLayout.summaryScrollWidth >= phoneLayout.summaryClientWidth);
          }

          await categoryPicker.getByRole('button', { name: 'Cancel', exact: true }).click();
          await rhythmEditor.getByRole('button', { name: 'Cancel', exact: true }).click();
          await rhythmEditor.waitFor({ state: 'detached' });
        }

        await page.setViewportSize({ width: 1280, height: 900 });
        await areaNavigation.getByRole('button', { name: 'Health & Fitness' }).click();
        const cardioWeightFoundations = [
          {
            name: 'Cardio',
            tablist: 'Cardio Foundation sections',
            tabs: ['Insights', 'Activities', 'Rhythms'],
            panels: ['cardio-panel-progress', 'cardio-panel-activities', 'cardio-panel-rhythms'],
            gear: 'Cardio tracking settings',
            dialog: 'Cardio goals',
            emptyActivity: 'No activity has been logged yet.',
            emptyRhythms: 'No Rhythms are linked to Cardio yet.',
            card: '.cardio-progress-card',
            toolZone: 'Activity insights'
          },
          {
            name: 'Weight',
            tablist: 'Weight Foundation sections',
            tabs: ['Insights', 'Weigh-Ins', 'Rhythms'],
            panels: ['weight-panel-progress', 'weight-panel-measurements', 'weight-panel-rhythms'],
            gear: 'Weight tracking settings',
            dialog: 'Weight goals',
            emptyActivity: 'No valid weigh-ins to show.',
            emptyRhythms: 'No Rhythms are linked to Weight yet.',
            card: '.weight-progress-card',
            toolZone: 'Weight insights'
          }
        ] as const;

        let cardioGoalsConfigured = false;
        for (const [foundationIndex, foundation] of cardioWeightFoundations.entries()) {
          if (foundationIndex > 0) {
            await page.getByRole('button', { name: /All Foundations/ }).click();
          }
          await page.getByRole('button', {
            name: `Open ${foundation.name} foundation details`
          }).click();
          const tabs = page.getByRole('tablist', { name: foundation.tablist });
          await tabs.getByRole('tab', { name: 'Insights', exact: true }).click();
          await verifyToolZoneResponsiveLayout(page, foundation.toolZone);
          const toolZonePlacement = await page.evaluate(({ tablistName, zoneName }) => {
            const tablist = document.querySelector<HTMLElement>(
              `[role="tablist"][aria-label="${tablistName}"]`
            );
            const zone = [...document.querySelectorAll<HTMLElement>('.tool-zone')]
              .find(element => element.querySelector('.tool-zone__purpose')?.textContent?.trim() === zoneName);
            const summary = document.querySelector<HTMLElement>('.foundation-health-card');
            if (!tablist || !zone || !summary) {
              throw new Error('Cardio or Weight progress must keep Health and tabs outside ToolZone.');
            }
            return {
              tabsOutsideZone: !zone.contains(tablist),
              healthOutsideZone: !zone.contains(summary)
            };
          }, { tablistName: foundation.tablist, zoneName: foundation.toolZone });
          assert.deepEqual(toolZonePlacement, {
            tabsOutsideZone: true,
            healthOutsideZone: true
          });

          for (const textSize of ['small', 'medium', 'large'] as const) {
            await page.setViewportSize({ width: 375, height: 844 });
            for (let attempt = 0; attempt < 3; attempt += 1) {
              if (await categorySizeToggle.getAttribute('data-text-size') === textSize) break;
              await setPreviewTextSize(page, textSize);
            }
            assert.equal(await categorySizeToggle.getAttribute('data-text-size'), textSize);

            for (const viewportWidth of [375, 390, 430]) {
              await page.setViewportSize({ width: viewportWidth, height: 844 });
              for (let tabIndex = 0; tabIndex < foundation.tabs.length; tabIndex += 1) {
                const tabName = foundation.tabs[tabIndex]!;
                const tab = tabs.getByRole('tab', { name: tabName, exact: true });
                await tab.click();
                const panel = page.locator(`#${foundation.panels[tabIndex]}`);
                if (foundation.name === 'Cardio' && tabName === 'Insights') {
                  await page.setViewportSize({ width: 320, height: 844 });
                  const narrowMetrics = await panel.evaluate(element => {
                    const metrics = [...element.querySelectorAll<HTMLElement>(
                      '.cardio-weekly-summary .cardio-activity-summary__metric'
                    )];
                    const rects = metrics.map(metric => {
                      const rect = metric.getBoundingClientRect();
                      const label = metric.querySelector<HTMLElement>('dt');
                      const value = metric.querySelector<HTMLElement>('.cardio-activity-summary__value');
                      const inside = (node: HTMLElement | null) => node
                        ? node.getBoundingClientRect().left >= rect.left - 1
                          && node.getBoundingClientRect().right <= rect.right + 1
                          && node.getBoundingClientRect().bottom <= rect.bottom + 1
                        : true;
                      return { top: rect.top, left: rect.left, right: rect.right,
                        labelInside: inside(label), valueInside: inside(value) };
                    });
                    return {
                      viewportWidth: document.documentElement.clientWidth,
                      documentWidth: document.documentElement.scrollWidth,
                      rects,
                      metricsFit: metrics.every(metric => metric.scrollWidth <= metric.clientWidth + 1)
                    };
                  });
                  assert.equal(narrowMetrics.viewportWidth, 320);
                  assert.equal(narrowMetrics.documentWidth, 320);
                  assert.equal(narrowMetrics.rects.length, 3);
                  assert.equal(new Set(narrowMetrics.rects.map(rect => rect.top)).size, 1);
                  assert.ok(narrowMetrics.rects.every(rect =>
                    rect.left >= 0 && rect.right <= 320
                    && rect.labelInside && rect.valueInside));
                  assert.equal(narrowMetrics.metricsFit, true);
                  await page.setViewportSize({ width: viewportWidth, height: 844 });
                }
                const panelLayout = await panel.evaluate((element, { tablistName, tabName, foundationName }) => {
                  const panelElement = element as HTMLElement;
                  const tablist = document.querySelector<HTMLElement>(
                    `[role="tablist"][aria-label="${tablistName}"]`
                  );
                  const zone = panelElement.querySelector<HTMLElement>('.tool-zone');
                  const heading = panelElement.querySelector<HTMLElement>('.strength-section-heading');
                  const isProgress = tabName === 'Insights';
                  const root = isProgress ? zone : heading;
                  const title = isProgress
                    ? zone?.querySelector<HTMLElement>('.tool-zone__intro')
                    : heading?.querySelector<HTMLElement>('.strength-section-heading__title-row');
                  const actions = isProgress
                    ? foundationName === 'Cardio'
                      ? zone?.querySelector<HTMLElement>('.tool-zone__actions')
                      : zone?.querySelector<HTMLElement>('.tool-zone__actions')
                    : heading?.querySelector<HTMLElement>('.strength-section-heading__actions');
                  const card = panelElement.querySelector<HTMLElement>(
                    '.cardio-progress-card, .weight-progress-card, .cardio-history-card, .weight-history-card'
                  );
                  if (!tablist || !root || !title || !actions) {
                    throw new Error('Cardio or Weight Foundation panel is missing its shared heading or ToolZone.');
                  }
                  const panelRect = panelElement.getBoundingClientRect();
                  const tablistRect = tablist.getBoundingClientRect();
                  const headingRect = root.getBoundingClientRect();
                  const titleRect = title.getBoundingClientRect();
                  const actionsRect = actions.getBoundingClientRect();
                  return {
                    viewportWidth: document.documentElement.clientWidth,
                    documentWidth: document.documentElement.scrollWidth,
                    tabSelected: tablist.querySelector('[aria-selected="true"]')?.textContent?.trim(),
                    panelVisible: !panelElement.hidden,
                    panelRole: panelElement.getAttribute('role'),
                    headingOffset: headingRect.top - tablistRect.bottom,
                    headingRight: headingRect.right,
                    panelRight: panelRect.right,
                    titleActionsOverlap: titleRect.left < actionsRect.right
                      && titleRect.right > actionsRect.left
                      && titleRect.top < actionsRect.bottom
                      && titleRect.bottom > actionsRect.top,
                    cardPadding: card ? getComputedStyle(card).padding : null,
                    actionHeights: [...actions.querySelectorAll<HTMLElement>('button')]
                      .map(button => button.getBoundingClientRect().height)
                  };
                }, {
                  tablistName: foundation.tablist,
                  tabName,
                  foundationName: foundation.name
                });
                assert.equal(panelLayout.viewportWidth, viewportWidth);
                assert.equal(panelLayout.documentWidth, viewportWidth,
                  `${foundation.name} ${tabName} must not overflow at ${viewportWidth}px / ${textSize} text.`);
                assert.equal(panelLayout.tabSelected, tabName);
                assert.equal(panelLayout.panelVisible, true);
                assert.equal(panelLayout.panelRole, 'tabpanel');
                assert.ok(panelLayout.headingOffset >= 16,
                  `${foundation.name} ${tabName} needs consistent space below the tabs.`);
                assert.ok(panelLayout.headingRight <= panelLayout.panelRight + 1);
                assert.equal(panelLayout.titleActionsOverlap, false,
                  `${foundation.name} ${tabName} title and actions must not overlap at ${viewportWidth}px / ${textSize} text.`);
                assert.ok(panelLayout.actionHeights.length > 0);
                assert.ok(panelLayout.actionHeights.every(height => height >= 44),
                  `${foundation.name} ${tabName} actions must retain touch targets.`);
                if ((foundation.name === 'Cardio' && tabName === 'Activities')
                  || (foundation.name === 'Weight' && tabName === 'Weigh-Ins')) {
                  const sectionSpacing = await panel.evaluate((element, isCardio) => {
                    const heading = element.querySelector<HTMLElement>('.strength-section-heading');
                    const historyCard = element.querySelector<HTMLElement>(
                      isCardio
                        ? '.cardio-all-activities-summary'
                        : '.weight-history-card'
                    );
                    if (!heading || !historyCard) {
                      throw new Error('A Foundation panel is missing its shared heading or card.');
                    }
                    return {
                      sharedSpacing: element.classList.contains('strength-workout-section'),
                      rowGap: getComputedStyle(element).rowGap,
                      headingToCard: historyCard.getBoundingClientRect().top - heading.getBoundingClientRect().bottom
                    };
                  }, foundation.name === 'Cardio');
                  assert.equal(sectionSpacing.sharedSpacing, true);
                  assert.equal(sectionSpacing.rowGap, '12px');
                  assert.ok(Math.abs(sectionSpacing.headingToCard - 12) < 0.5,
                    `${foundation.name} ${tabName} content should have the same section gap as Strength Add at ${viewportWidth}px / ${textSize} text.`);
                }
                if (tabName === 'Insights') {
                  if (foundation.name === 'Cardio') {
                    assert.ok(Number.parseFloat(panelLayout.cardPadding ?? '0') >= 16,
                      `${foundation.name} chart card must keep comfortable padding.`);
                  }
                  assert.equal(await page.getByRole('button', { name: foundation.gear }).isVisible(), true);
                  if (foundation.name === 'Cardio') {
                    const summaryLayout = await panel.evaluate(element => {
                      const summary = element.querySelector<HTMLElement>('.cardio-weekly-summary');
                      const summaryMetrics = [...(summary?.querySelectorAll<HTMLElement>(
                        '.cardio-activity-summary__metric'
                      ) ?? [])];
                      const measures = element.querySelector<HTMLElement>('.cardio-measures');
                      const measureCards = [...(measures?.querySelectorAll<HTMLElement>(
                        '.cardio-measure'
                      ) ?? [])];
                      const calendar = element.querySelector<HTMLElement>('.cardio-progress-card');
                      const weekHeading = calendar?.querySelector<HTMLElement>('#cardio-progress-title');
                      const weekdays = weekHeading?.nextElementSibling;
                      const gear = element.querySelector<HTMLElement>(
                        '[aria-label="Cardio tracking settings"]'
                      );
                      if (!summary || !calendar || !weekHeading || !(weekdays instanceof HTMLElement) || !gear) {
                        throw new Error('Cardio Progress needs its weekly summary, date heading, and goal settings.');
                      }
                      const summaryStyle = getComputedStyle(summary);
                      const metricRects = summaryMetrics.map(metric => {
                        const rect = metric.getBoundingClientRect();
                        return { top: rect.top, left: rect.left, width: rect.width, right: rect.right };
                      });
                      const metricAlignments = summaryMetrics.map(metric => {
                        const rect = metric.getBoundingClientRect();
                        const icon = metric.querySelector<HTMLElement>('.cardio-activity-summary__icon');
                        const label = metric.querySelector<HTMLElement>('dt');
                        const value = metric.querySelector<HTMLElement>('.cardio-activity-summary__value');
                        const unit = metric.querySelector<HTMLElement>('.cardio-activity-summary__unit');
                        const number = value?.querySelector<HTMLElement>('strong');
                        const definition = metric.querySelector<HTMLElement>('dd');
                        const center = rect.left + rect.width / 2;
                        const centerOf = (element: HTMLElement | null) => element
                          ? element.getBoundingClientRect().left + element.getBoundingClientRect().width / 2
                          : null;
                        return {
                          iconCenter: centerOf(icon),
                          labelCenter: centerOf(label),
                          valueCenter: centerOf(value),
                          cardCenter: center,
                          cardTop: rect.top,
                          cardBottom: rect.bottom,
                          labelInsideCard: label
                            ? label.getBoundingClientRect().left >= rect.left - 1
                              && label.getBoundingClientRect().right <= rect.right + 1
                              && label.getBoundingClientRect().bottom <= rect.bottom + 1
                            : true,
                          valueInsideCard: value
                            ? value.getBoundingClientRect().left >= rect.left - 1
                              && value.getBoundingClientRect().right <= rect.right + 1
                              && value.getBoundingClientRect().bottom <= rect.bottom + 1
                            : true,
                          iconTop: icon?.getBoundingClientRect().top ?? null,
                          definitionBottom: definition?.getBoundingClientRect().bottom ?? null,
                          unitText: unit?.textContent?.trim() ?? null,
                          numberText: number?.textContent?.trim() ?? null,
                          unitFontSize: unit ? getComputedStyle(unit).fontSize : null,
                          numberFontSize: number ? getComputedStyle(number).fontSize : null
                        };
                      });
                      return {
                        summaryBottom: summary.getBoundingClientRect().bottom,
                        measuresTop: measures?.getBoundingClientRect().top ?? null,
                        calendarTop: calendar.getBoundingClientRect().top,
                        summaryWidth: summary.clientWidth,
                        summaryScrollWidth: summary.scrollWidth,
                        metricCount: summaryMetrics.length,
                        metricsFit: summaryMetrics.every(metric => metric.scrollWidth <= metric.clientWidth + 1),
                        summaryHasCard: summary.classList.contains('card'),
                        summaryBorderWidth: summaryStyle.borderWidth,
                        metricRects,
                        measureCards: measureCards.map(card => {
                          const rect = card.getBoundingClientRect();
                          const ring = card.querySelector<HTMLElement>('.cardio-measure__ring');
                          const copy = card.querySelector<HTMLElement>('.cardio-measure__copy');
                          const badge = card.querySelector<HTMLElement>('.cardio-measure__badge');
                          const progress = card.querySelector<HTMLElement>('.cardio-measure__progress');
                          const ringRect = ring?.getBoundingClientRect();
                          const copyRect = copy?.getBoundingClientRect();
                          return {
                            label: ring?.getAttribute('aria-label') ?? '',
                            top: rect.top,
                            left: rect.left,
                            right: rect.right,
                            width: rect.width,
                            height: rect.height,
                            ringRight: ringRect?.right ?? null,
                            copyLeft: copyRect?.left ?? null,
                            copyWidth: copyRect?.width ?? null,
                            badgeText: badge?.textContent?.trim() ?? null,
                            progressWidth: progress?.getBoundingClientRect().width ?? null,
                            cardScrollWidth: card.scrollWidth,
                            cardClientWidth: card.clientWidth
                          };
                        }),
                        metricAlignments,
                        rangeHeading: weekHeading.textContent?.trim() ?? '',
                        weekdayHeading: weekdays.textContent?.trim() ?? '',
                        gearInsideCalendar: calendar.contains(gear)
                      };
                    });
                    assert.equal(summaryLayout.metricCount, 3);
                    assert.equal(summaryLayout.summaryHasCard, false,
                      'This week must not retain an outer card.');
                    assert.equal(summaryLayout.summaryBorderWidth, '0px');
                    assert.equal(
                      new Set(summaryLayout.metricRects.map(rect => rect.top)).size,
                      1,
                      `Weekly metric cards should remain in one row at ${viewportWidth}px / ${textSize} text.`
                    );
                    if (summaryLayout.metricRects.length > 0) {
                      assert.ok(summaryLayout.metricRects.every(rect => rect.left >= 0 && rect.right <= viewportWidth),
                        'Weekly metric cards must not overflow the viewport.');
                      assert.ok(summaryLayout.metricAlignments.every(alignment =>
                        alignment.labelInsideCard && alignment.valueInsideCard),
                        `Weekly labels and values must remain readable inside their cards at ${viewportWidth}px / ${textSize} text.`);
                    }
                    assert.ok(summaryLayout.summaryBottom < summaryLayout.calendarTop,
                      'This week should precede the calendar and its settings control.');
                    if (summaryLayout.measuresTop !== null) {
                      assert.ok(summaryLayout.summaryBottom <= summaryLayout.measuresTop,
                        `Weekly goal cards should appear below This week totals at ${viewportWidth}px / ${textSize} text.`);
                      assert.ok(summaryLayout.measuresTop < summaryLayout.calendarTop,
                        `Weekly goal cards should appear above the standalone calendar at ${viewportWidth}px / ${textSize} text.`);
                    }
                    if (cardioGoalsConfigured) {
                      assert.deepEqual(
                        summaryLayout.measureCards.map(card => card.label),
                        ['Weekly distance', 'Number of runs'],
                        `Weekly goal cards should preserve distance-first order at ${viewportWidth}px / ${textSize} text.`
                      );
                      for (const card of summaryLayout.measureCards) {
                        assert.equal(card.badgeText, 'This week');
                        assert.ok(card.left >= 0 && card.right <= viewportWidth,
                          `Weekly goal card ${card.label} must not overflow the viewport.`);
                        assert.ok(card.cardScrollWidth <= card.cardClientWidth + 1,
                          `Weekly goal card ${card.label} must fit at ${viewportWidth}px / ${textSize} text.`);
                        assert.ok(card.progressWidth !== null && card.progressWidth > 0,
                          `Weekly goal card ${card.label} should render a horizontal progress bar.`);
                        if (textSize !== 'large') {
                          assert.ok(card.ringRight !== null && card.copyLeft !== null && card.ringRight < card.copyLeft,
                            `Weekly goal card ${card.label} should keep ring-left, copy-right geometry at ${viewportWidth}px / ${textSize} text.`);
                        }
                      }
                    }
                    assert.ok(summaryLayout.summaryScrollWidth <= summaryLayout.summaryWidth + 1);
                    assert.equal(summaryLayout.metricsFit, true,
                      `Weekly metric cards must fit at ${viewportWidth}px / ${textSize} text.`);
                    for (const alignment of summaryLayout.metricAlignments) {
                      for (const center of [alignment.iconCenter, alignment.labelCenter, alignment.valueCenter]) {
                        assert.ok(center !== null
                          && Math.abs(center - alignment.cardCenter) <= 2,
                          `Weekly metric icon, label, and value must stay centered at ${viewportWidth}px / ${textSize} text.`);
                      }
                      if (alignment.iconTop !== null && alignment.definitionBottom !== null) {
                        const topSpace = alignment.iconTop - alignment.cardTop;
                        const bottomSpace = alignment.cardBottom - alignment.definitionBottom;
                        assert.ok(topSpace >= bottomSpace,
                          `Weekly metric icons should have at least as much top spacing as values have below at ${viewportWidth}px / ${textSize} text.`);
                      }
                    }
                    const calorieAlignment = summaryLayout.metricAlignments.find(alignment =>
                      alignment.unitText === 'kcal');
                    if (calorieAlignment?.unitFontSize && calorieAlignment.numberFontSize) {
                      const unitSize = Number.parseFloat(calorieAlignment.unitFontSize);
                      const numberSize = Number.parseFloat(calorieAlignment.numberFontSize);
                      assert.ok(unitSize / numberSize >= 0.58 && unitSize / numberSize <= 0.68,
                        `Kcal unit should be roughly 60–65% of the calorie number at ${viewportWidth}px / ${textSize} text.`);
                    }
                    assert.match(summaryLayout.rangeHeading, / – /);
                    assert.equal(summaryLayout.weekdayHeading, 'Monday – Sunday');
                    assert.equal(summaryLayout.gearInsideCalendar, false);

                    const todayHighlight = await panel.evaluate(element => {
                      const day = element.querySelector<HTMLElement>('.cardio-week-day.is-today');
                      const zone = element.querySelector<HTMLElement>('.tool-zone');
                      const purpose = zone?.querySelector<HTMLElement>('.tool-zone__purpose');
                      const weekday = day?.querySelector<HTMLElement>(':scope > span:first-child');
                      const date = day?.querySelector<HTMLElement>(':scope > small');
                      const today = day?.querySelector<HTMLElement>('.cardio-week-day__today');
                      const activity = day?.querySelector<HTMLElement>(
                        '.cardio-week-day__marker, .cardio-week-day__marker-placeholder'
                      );
                      if (!day || !zone || !purpose || !weekday || !date || !today || !activity) {
                        throw new Error('Cardio Activity insights needs a complete current-day highlight.');
                      }
                      const dayRect = day.getBoundingClientRect();
                      const dayCenter = dayRect.left + dayRect.width / 2;
                      const textCenters = [weekday, date, today].map(element => {
                        const rect = element.getBoundingClientRect();
                        return rect.left + rect.width / 2;
                      });
                      const meters = [...zone.querySelectorAll<HTMLElement>('.cardio-measure__ring')];
                      return {
                        dayBackground: getComputedStyle(day).backgroundColor,
                        zoneBackground: getComputedStyle(zone).backgroundColor,
                        dayBorder: getComputedStyle(day).borderTopColor,
                        zoneBorder: getComputedStyle(zone).borderTopColor,
                        weekdayColor: getComputedStyle(weekday).color,
                        dateColor: getComputedStyle(date).color,
                        todayColor: getComputedStyle(today).color,
                        accentColor: getComputedStyle(purpose).color,
                        activityColor: getComputedStyle(activity).color,
                        hasRunMarker: activity.classList.contains('cardio-week-day__marker'),
                        centeringOffsets: textCenters.map(center => center - dayCenter),
                        centered: textCenters.every(center => Math.abs(center - dayCenter) <= 1),
                        meterLabels: meters.map(meter => meter.getAttribute('aria-label')),
                        meterVisuals: meters.map(meter => ({
                          backgroundImage: getComputedStyle(meter).backgroundImage,
                          progress: getComputedStyle(meter).getPropertyValue('--cardio-gauge-progress').trim()
                        }))
                      };
                    });
                    assert.equal(todayHighlight.dayBackground, todayHighlight.zoneBackground);
                    assert.equal(todayHighlight.dayBorder, todayHighlight.zoneBorder);
                    assert.equal(todayHighlight.weekdayColor, todayHighlight.accentColor);
                    assert.equal(todayHighlight.dateColor, todayHighlight.accentColor);
                    assert.equal(todayHighlight.todayColor, todayHighlight.accentColor);
                    if (todayHighlight.hasRunMarker) {
                      assert.equal(todayHighlight.activityColor, todayHighlight.accentColor,
                        'Run markers use the existing Insights blue.');
                    }
                    assert.equal(todayHighlight.centered, true,
                      `The Today day, date, and label should be centered at ${viewportWidth}px / ${textSize} text: ${todayHighlight.centeringOffsets.join(', ')}px.`);
                    if (cardioGoalsConfigured) {
                      assert.deepEqual(todayHighlight.meterLabels, ['Weekly distance', 'Number of runs']);
                      assert.equal(todayHighlight.meterVisuals.length, 2);
                      for (const visual of todayHighlight.meterVisuals) {
                        assert.match(visual.backgroundImage, /conic-gradient/);
                        assert.match(visual.backgroundImage, /rgb\(38, 139, 210\)/);
                        assert.notEqual(visual.progress, '');
                      }
                    }
                  } else {
                    const calculationLink = panel.locator('.weight-calculation-info summary');
                    const baseStyle = await panel.evaluate(element => {
                      const summary = element.querySelector<HTMLElement>('.weight-calculation-info summary');
                      const zone = element.querySelector<HTMLElement>('.tool-zone');
                      const purpose = zone?.querySelector<HTMLElement>('.tool-zone__purpose');
                      const icon = zone?.querySelector<HTMLElement>('.tool-zone__icon');
                      if (!summary || !zone || !purpose || !icon) {
                        throw new Error('Weight insights needs its calculation disclosure and shared ToolZone.');
                      }
                      return {
                        color: getComputedStyle(summary).color,
                        accentColor: getComputedStyle(purpose).color,
                        secondaryColor: getComputedStyle(icon).borderTopColor
                      };
                    });
                    assert.equal(baseStyle.color, baseStyle.accentColor);
                    await calculationLink.hover();
                    assert.equal(await calculationLink.evaluate(summary => getComputedStyle(summary).color),
                      baseStyle.secondaryColor);
                    await calculationLink.evaluate(() => {
                      const summary = document.querySelector<HTMLElement>(
                        '.weight-calculation-info summary'
                      );
                      if (!summary) throw new Error('Weight estimate disclosure is unavailable.');
                      const focusable = [...document.querySelectorAll<HTMLElement>(
                        'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), summary, [tabindex]:not([tabindex="-1"])'
                      )].filter((element): element is HTMLElement => element instanceof HTMLElement
                        && element.getClientRects().length > 0
                        && !element.closest('[hidden]'));
                      const targetIndex = focusable.indexOf(summary);
                      const previous = focusable[targetIndex - 1];
                      if (targetIndex < 1 || !previous) {
                        throw new Error('Weight estimate disclosure needs a preceding keyboard focus target.');
                      }
                      previous.focus();
                    });
                    await page.keyboard.press('Tab');
                    const keyboardFocus = await calculationLink.evaluate(summary => ({
                      active: document.activeElement === summary,
                      visible: summary.matches(':focus-visible'),
                      outlineWidth: getComputedStyle(summary).outlineWidth,
                      outlineStyle: getComputedStyle(summary).outlineStyle,
                      outlineColor: getComputedStyle(summary).outlineColor,
                      expectedColor: getComputedStyle(summary.closest('.tool-zone')!
                        .querySelector('.tool-zone__icon')!).borderTopColor
                    }));
                    assert.equal(keyboardFocus.active, true);
                    assert.equal(keyboardFocus.visible, true);
                    assert.equal(keyboardFocus.outlineWidth, '2px');
                    assert.equal(keyboardFocus.outlineStyle, 'solid');
                    assert.equal(keyboardFocus.outlineColor, keyboardFocus.expectedColor);
                  }
                  if (viewportWidth === 375) {
                    await page.getByRole('button', { name: foundation.gear }).click();
                    const settings = page.getByRole('dialog', { name: foundation.dialog });
                    const settingsLayout = await settings.evaluate(dialog => {
                      const rect = dialog.getBoundingClientRect();
                      const scroll = dialog.querySelector<HTMLElement>('.fitness-goals-scroll');
                      if (!scroll) throw new Error('Foundation tracking settings need a scrollable form body.');
                      return {
                        left: rect.left,
                        top: rect.top,
                        width: rect.width,
                        height: rect.height,
                        viewportWidth: document.documentElement.clientWidth,
                        viewportHeight: document.documentElement.clientHeight,
                        overflowY: getComputedStyle(scroll).overflowY,
                        documentWidth: document.documentElement.scrollWidth
                      };
                    });
                    assert.deepEqual(settingsLayout, {
                      left: 0,
                      top: 0,
                      width: 375,
                      height: 844,
                      viewportWidth: 375,
                      viewportHeight: 844,
                      overflowY: 'auto',
                      documentWidth: 375
                    });
                    assert.equal(await settings.getByRole('button', { name: 'Save goals' }).isVisible(), true);
                    const firstInput = settings.locator('input').first();
                    await firstInput.focus();
                    await page.keyboard.press('Tab');
                    await page.keyboard.press('Shift+Tab');
                    const fieldFocus = await firstInput.evaluate(input => {
                      const region = input.closest<HTMLElement>('.fitness-goals-scroll');
                      if (!region) throw new Error('Foundation settings input needs a scroll region.');
                      const style = getComputedStyle(input);
                      const rect = input.getBoundingClientRect();
                      const regionRect = region.getBoundingClientRect();
                      const clearance = Number.parseFloat(style.outlineWidth) + Number.parseFloat(style.outlineOffset);
                      return {
                        active: document.activeElement === input,
                        visible: input.matches(':focus-visible'),
                        outlineWidth: style.outlineWidth,
                        outlineOffset: style.outlineOffset,
                        leftClearance: rect.left - regionRect.left,
                        rightClearance: regionRect.right - rect.right,
                        requiredClearance: clearance
                      };
                    });
                    assert.equal(fieldFocus.active, true);
                    assert.equal(fieldFocus.visible, true);
                    assert.ok(fieldFocus.leftClearance >= fieldFocus.requiredClearance);
                    assert.ok(fieldFocus.rightClearance >= fieldFocus.requiredClearance);

                    const numericInput = settings.locator('.numeric-control__input').first();
                    await numericInput.focus();
                    const numericFocus = await numericInput.evaluate(input => {
                      const control = input.closest<HTMLElement>('.numeric-control');
                      const region = input.closest<HTMLElement>('.fitness-goals-scroll');
                      if (!control || !region) throw new Error('Foundation numeric input needs its shared control and scroll region.');
                      const style = getComputedStyle(control);
                      const rect = control.getBoundingClientRect();
                      const regionRect = region.getBoundingClientRect();
                      const clearance = Number.parseFloat(style.outlineWidth) + Number.parseFloat(style.outlineOffset);
                      return {
                        active: document.activeElement === input,
                        overflow: style.overflow,
                        outlineWidth: style.outlineWidth,
                        outlineOffset: style.outlineOffset,
                        borderColor: style.borderColor,
                        boxShadow: style.boxShadow,
                        leftClearance: rect.left - regionRect.left,
                        rightClearance: regionRect.right - rect.right,
                        requiredClearance: clearance,
                        outlineStyle: style.outlineStyle
                      };
                    });
                    assert.equal(numericFocus.active, true);
                    assert.equal(numericFocus.overflow, 'visible');
                    assert.equal(numericFocus.outlineStyle, 'none');
                    assert.equal(numericFocus.outlineOffset, '0px');
                    assert.equal(numericFocus.boxShadow, 'none');
                    assert.notEqual(numericFocus.borderColor, 'rgb(220, 228, 221)');
                    assert.ok(numericFocus.leftClearance >= numericFocus.requiredClearance);
                    assert.ok(numericFocus.rightClearance >= numericFocus.requiredClearance);
                    if (foundation.name === 'Cardio' && !cardioGoalsConfigured) {
                      await settings.getByRole('spinbutton', { name: 'Runs per week' }).fill('3');
                      await settings.getByRole('spinbutton', { name: 'Miles per week' }).fill('12');
                      await settings.getByRole('button', { name: 'Save goals' }).click();
                      cardioGoalsConfigured = true;
                    } else {
                      await settings.getByRole('button', { name: 'Cancel' }).click();
                    }
                    await page.waitForFunction(label =>
                      document.activeElement?.getAttribute('aria-label') === label, foundation.gear);
                  }
                } else if (tabName === 'Activities' || tabName === 'Weigh-Ins') {
                  assert.equal(await panel.getByText(foundation.emptyActivity, { exact: true }).isVisible(), true);
                  if (foundation.name === 'Cardio') {
                    const runDivider = await panel.evaluate(element => {
                      const card = element.querySelector<HTMLElement>('.cardio-history-card');
                      if (!card) throw new Error('Cardio Activities needs its activity-history card.');
                      const list = document.createElement('ol');
                      list.className = 'cardio-history-list';
                      const row = document.createElement('li');
                      list.append(row);
                      card.append(list);
                      const borderWidth = getComputedStyle(row).borderTopWidth;
                      list.remove();
                      return borderWidth;
                    });
                    assert.equal(runDivider, '0px',
                      'Activity-history rows should not use an internal top divider.');
                    await panel.getByRole('button', { name: 'Add activity' }).click();
                    const activityDialog = page.getByRole('dialog', { name: 'Log activity' });
                    const activityHeading = activityDialog.getByRole('heading', { name: 'Log activity' });
                    assert.equal(await activityHeading.evaluate(heading => heading === document.activeElement), true);
                    assert.equal(await activityDialog.getByLabel('Activity date')
                      .evaluate(input => input === document.activeElement), false);
                    await verifyCardioActivityDialogLayout(page, viewportWidth);
                    await activityDialog.getByRole('button', { name: 'Cancel' }).click();
                  } else {
                    await panel.getByRole('button', { name: 'Add weigh-in' }).last().click();
                    const weighInDialog = page.getByRole('dialog', { name: 'Add weigh-in' });
                    const weighInHeading = weighInDialog.getByRole('heading', { name: 'Add weigh-in' });
                    assert.equal(await weighInHeading.evaluate(heading => heading === document.activeElement), true);
                    assert.equal(await weighInDialog.getByLabel('Date')
                      .evaluate(input => input === document.activeElement), false);
                    await verifyWeightEntryDialogLayout(page, viewportWidth);
                    await weighInDialog.getByRole('button', { name: 'Cancel' }).click();
                  }
                } else {
                  assert.equal(await panel.getByText(foundation.emptyRhythms, { exact: true }).isVisible(), true);
                }
              }

            }
          }
        }

        const categoryHeaderGeometry = new Map<string, { left: number; top: number; width: number; height: number }>();
        const verifyCategoryAt320 = async (area: string) => {
          for (const textSize of ['small', 'medium', 'large'] as const) {
            await setPreviewTextSize(page, textSize);
            await page.setViewportSize({ width: 320, height: 844 });
            const categoryHeader = page.locator('.category-header--hero:visible');
            await categoryHeader.waitFor({ state: 'visible' });
            const tagline = categoryHeader.locator('.category-header__copy p');
            assert.equal(await tagline.textContent(), 'Structure beats good intentions.',
              `${area} should use the shared Category tagline.`);
            const geometry = await measureHeroHeader(page, '.category-header--hero:visible');
            const geometryKey = `320/${textSize}`;
            assertCategoryCompactHeroHeader(geometry, `${area} Category header at ${geometryKey}`);
            const reference = categoryHeaderGeometry.get(geometryKey);
            if (reference) {
              for (const key of ['left', 'top', 'width'] as const) {
                assert.ok(
                  Math.abs(reference[key] - geometry[key]) <= 1,
                  `${area} Category header must align ${key} at 320px / ${textSize}.`
                );
              }
            } else {
              categoryHeaderGeometry.set(geometryKey, {
                left: geometry.left,
                top: geometry.top,
                width: geometry.width,
                height: geometry.height
              });
            }
            assert.equal(geometry.documentWidth, 320, `${area} must not overflow at 320px / ${textSize}.`);
            assert.equal(geometry.contentFits, true);
            assert.equal(geometry.iconBesideCopy, true);
            if (textSize !== 'small') {
              const taglineHeight = await tagline.evaluate(element => ({
                height: element.getBoundingClientRect().height,
                lineHeight: Number.parseFloat(getComputedStyle(element).lineHeight)
              }));
              assert.ok(taglineHeight.height > taglineHeight.lineHeight,
                `${area} tagline should wrap at 320px / ${textSize}.`);
            }
          }
        };

        const verifyHeaderPair = async ({
          area,
          openDetail,
          backLabel,
          prepare,
          longFoundation
        }: {
          area: string;
          openDetail: string;
          backLabel: string;
          prepare?: () => Promise<void>;
          longFoundation?: { title: string; description: string };
        }) => {
          await page.setViewportSize({ width: 1280, height: 900 });
          await areaNavigation.getByRole('button', { name: area, exact: true }).click();
          const categoryHeader = '.category-header--hero:visible';
          let longFoundationDesktopHeight: number | undefined;
          for (const textSize of ['small', 'medium', 'large'] as const) {
            await setPreviewTextSize(page, textSize);
            for (const width of [375, 390, 430, 1280] as const) {
              await page.setViewportSize({ width, height: 900 });
              await page.locator(categoryHeader).waitFor({ state: 'visible' });
              await prepare?.();
              const tagline = page.locator(`${categoryHeader} .category-header__copy p`);
              assert.equal(await tagline.textContent(), 'Structure beats good intentions.',
                `${area} should use the shared Category tagline.`);
              const categoryGeometry = await measureHeroHeader(page, categoryHeader);
              assertCategoryCompactHeroHeader(
                categoryGeometry,
                `${area} Category header at ${width}px / ${textSize}`
              );
              const categoryDisclosure = page.locator(
                '.category-page--segmented > .category-health-summary .health-score-breakdown__measure-toggle:visible'
              ).last();
              if (await categoryDisclosure.getAttribute('aria-expanded') === 'true') {
                await categoryDisclosure.click();
              }
              assert.equal(await categoryDisclosure.getAttribute('aria-expanded'), 'false');
              const categoryLayout = await measureTopPageGeometry(page, {
                stack: '.category-page--segmented > .page-hero-header-stack',
                header: '.category-header--hero',
                health: '.category-health-summary'
              });
              assert.equal(categoryLayout.documentWidth, width,
                `${area} Category page must not overflow at ${width}px / ${textSize}.`);
              await categoryDisclosure.click();
              await page.waitForFunction(() =>
                [...document.querySelectorAll('.category-page--segmented > .category-health-summary .health-score-breakdown__measure-toggle')]
                  .filter(button => button.getClientRects().length > 0)
                  .at(-1)?.getAttribute('aria-expanded') === 'true'
              );
              const categoryExpandedLayout = await measureTopPageGeometry(page, {
                stack: '.category-page--segmented > .page-hero-header-stack',
                header: '.category-header--hero',
                health: '.category-health-summary'
              });
              const geometryKey = `${width}/${textSize}`;
              const referenceCategory = categoryHeaderGeometry.get(geometryKey);
              if (referenceCategory) {
                for (const key of ['left', 'top', 'width'] as const) {
                  assert.ok(
                    Math.abs(referenceCategory[key] - categoryGeometry[key]) <= 1,
                    `Category headers must align ${key} across ${area} at ${width}px / ${textSize}.`
                  );
                }
              } else {
                categoryHeaderGeometry.set(geometryKey, {
                  left: categoryGeometry.left,
                  top: categoryGeometry.top,
                  width: categoryGeometry.width,
                  height: categoryGeometry.height
                });
              }
              const openDetailButton = page.getByRole('button', { name: openDetail });
              await openDetailButton.evaluate(button =>
                button.scrollIntoView({ block: 'center', behavior: 'instant' })
              );
              await openDetailButton.click();
              const foundationGeometry = await measureHeroHeader(page, '.foundation-detail-header--hero:visible');
              assertNaturalCompactHeroHeader(
                foundationGeometry,
                `${area} Foundation detail header at ${width}px / ${textSize}`
              );
              const foundationHealthSelector = area === 'Finances'
                ? '.category-health-summary'
                : '.foundation-health-card';
              const foundationDisclosure = page.locator(
                `${foundationHealthSelector} .health-score-breakdown__measure-toggle:visible`
              ).last();
              if (await foundationDisclosure.getAttribute('aria-expanded') === 'true') {
                await foundationDisclosure.click();
              }
              assert.equal(await foundationDisclosure.getAttribute('aria-expanded'), 'false');
              const foundationLayout = await measureTopPageGeometry(page, {
                stack: '.marriage-foundation-detail > .page-hero-header-stack, .health-fitness-progress__detail:not([hidden]) > .page-hero-header-stack, .finance-foundation-detail > .page-hero-header-stack',
                header: '.foundation-detail-header--hero',
                health: foundationHealthSelector
              });
              assert.equal(foundationLayout.documentWidth, width,
                `${area} Foundation page must not overflow at ${width}px / ${textSize}.`);
              await foundationDisclosure.click();
              await page.waitForFunction(
                selector => [...document.querySelectorAll(`${selector} .health-score-breakdown__measure-toggle`)]
                  .filter(button => button.getClientRects().length > 0)
                  .at(-1)?.getAttribute('aria-expanded') === 'true',
                foundationHealthSelector
              );
              const foundationExpandedLayout = await measureTopPageGeometry(page, {
                stack: '.marriage-foundation-detail > .page-hero-header-stack, .health-fitness-progress__detail:not([hidden]) > .page-hero-header-stack, .finance-foundation-detail > .page-hero-header-stack',
                header: '.foundation-detail-header--hero',
                health: foundationHealthSelector
              });
              const hasDifferentHeaderLineCounts =
                categoryGeometry.textLineCounts.join(',') !== foundationGeometry.textLineCounts.join(',');
              const naturalHeaderGrowth = Boolean(longFoundation) || hasDifferentHeaderLineCounts;
              const comparePageLayout = (
                category: Awaited<ReturnType<typeof measureTopPageGeometry>>,
                foundation: Awaited<ReturnType<typeof measureTopPageGeometry>>,
                state: 'collapsed' | 'expanded'
              ) => {
                const context = `${area} ${state} page geometry at ${width}px / ${textSize}`;
                const equal = (first: number, second: number, measurement: string) => {
                  assert.ok(Math.abs(first - second) <= 1,
                    `${context}: ${measurement} differs (${first}px vs ${second}px).`);
                };
                const same = (first: string, second: string, measurement: string) => {
                  assert.equal(first, second, `${context}: ${measurement} should match.`);
                };
                for (const key of ['left', 'top', 'height'] as const) {
                  equal(category.back![key], foundation.back![key], `back-control ${key}`);
                }
                equal(category.header!.left, foundation.header!.left, 'header left');
                equal(category.header!.top, foundation.header!.top, 'header top');
                equal(category.header!.width, foundation.header!.width, 'header width');
                const sameHeaderHeight = Math.abs(category.header!.height - foundation.header!.height) <= 1;
                if (!naturalHeaderGrowth || sameHeaderHeight) {
                  equal(category.header!.height, foundation.header!.height, 'header height');
                }
                equal(
                  category.header!.top - (category.back!.top + category.back!.height),
                  foundation.header!.top - (foundation.back!.top + foundation.back!.height),
                  'back-to-header spacing'
                );
                equal(
                  category.health!.top - (category.header!.top + category.header!.height),
                  foundation.health!.top - (foundation.header!.top + foundation.header!.height),
                  'header-to-Health spacing'
                );
                equal(category.health!.left, foundation.health!.left, 'Health card left');
                equal(category.health!.width, foundation.health!.width, 'Health card width');
                same(category.healthStyle.padding, foundation.healthStyle.padding, 'Health card padding');
                same(category.healthStyle.border, foundation.healthStyle.border, 'Health card border');
                same(category.titleStyle!.fontSize, foundation.titleStyle!.fontSize, 'Health title font size');
                same(category.titleStyle!.fontWeight, foundation.titleStyle!.fontWeight, 'Health title font weight');
                same(category.titleStyle!.lineHeight, foundation.titleStyle!.lineHeight, 'Health title line height');
                assert.equal(category.scoreText, foundation.scoreText, `${context}: score value should match.`);
                assert.equal(category.disclosureExpanded, state === 'expanded' ? 'true' : 'false',
                  `${context}: Category measure disclosure state.`);
                assert.equal(foundation.disclosureExpanded, state === 'expanded' ? 'true' : 'false',
                  `${context}: Foundation measure disclosure state.`);
                equal(category.health!.height, foundation.health!.height, 'Health card height');
                equal(category.meterFillWidth!, foundation.meterFillWidth!, 'progress fill width');
                for (const part of ['header', 'score', 'disclosure', 'info', 'meter'] as const) {
                  const categoryPart = category.cardParts[part];
                  const foundationPart = foundation.cardParts[part];
                  assert.ok(categoryPart && foundationPart, `${context}: ${part} should be visible.`);
                  equal(categoryPart.width, foundationPart.width, `${part} width`);
                  equal(categoryPart.height, foundationPart.height, `${part} height`);
                  equal(categoryPart.left, foundationPart.left, `${part} horizontal position`);
                  equal(categoryPart.top, foundationPart.top, `${part} vertical position`);
                }
                const contentGap = (layout: typeof category) =>
                  layout.content!.top - (layout.health!.top + layout.health!.height);
                equal(contentGap(category), contentGap(foundation), 'Health-to-content spacing');
                equal(contentGap(category), 16, 'shared Health-to-content spacing');
                if (sameHeaderHeight) {
                  equal(category.health!.top, foundation.health!.top, 'Health card top');
                  equal(category.content!.top, foundation.content!.top, 'first content top');
                } else {
                  equal(
                    foundation.health!.top - category.health!.top,
                    foundation.header!.height - category.header!.height,
                    'content-driven Health offset'
                  );
                  equal(
                    foundation.content!.top - category.content!.top,
                    foundation.health!.top - category.health!.top,
                    'content-driven first-section offset'
                  );
                }
              };
              comparePageLayout(categoryLayout, foundationLayout, 'collapsed');
              comparePageLayout(categoryExpandedLayout, foundationExpandedLayout, 'expanded');
              for (const key of ['left', 'top', 'width'] as const) {
                assert.ok(
                  Math.abs(categoryGeometry[key] - foundationGeometry[key]) <= 1,
                  `${area} category and detail headers must match ${key} at ${width}px / ${textSize}: `
                    + `${categoryGeometry[key]} vs ${foundationGeometry[key]}.`
                );
              }
              if (!naturalHeaderGrowth) {
                assert.ok(Math.abs(categoryLayout.header!.height - foundationLayout.header!.height) <= 1,
                  `${area} Category and Foundation header heights should match at ${width}px / ${textSize}.`);
              }
              if (Math.abs(categoryLayout.header!.height - foundationLayout.header!.height) > 1
                && width === 375 && textSize === 'large') {
                console.log(
                  `Natural header wrap: ${area} at ${width}px / ${textSize}; `
                  + `Category ${categoryLayout.header!.height}px, Foundation ${foundationLayout.header!.height}px, `
                  + `Health offset ${foundationLayout.health!.top - categoryLayout.health!.top}px.`
                );
              }
              assert.ok(Math.abs(categoryGeometry.verticalInsets - foundationGeometry.verticalInsets) <= 1,
                `${area} Category and Foundation headers should share the compact PR #160 vertical spacing.`);
              if (categoryGeometry.textLineCounts.join(',') === foundationGeometry.textLineCounts.join(',')) {
                assert.ok(Math.abs(categoryGeometry.height - foundationGeometry.height) <= 1,
                  `${area} headers with the same line counts should match the compact Foundation baseline.`);
              }
              if (area === 'Faith') {
                assert.ok(Math.abs(categoryGeometry.height - foundationGeometry.height) <= 1,
                  `Faith Category and Sabbath Foundation headers should match at ${width}px / ${textSize}: `
                    + `${categoryGeometry.height}px vs ${foundationGeometry.height}px.`);
              }
              for (const geometry of [categoryGeometry, foundationGeometry]) {
                assert.equal(geometry.documentWidth, width);
                assert.equal(geometry.viewportWidth, width);
                assert.equal(geometry.contentFits, true,
                  `${area} header text and icon must fit at ${width}px / ${textSize}.`);
                assert.equal(geometry.iconBesideCopy, true,
                  `${area} icon must sit beside its header copy at ${width}px / ${textSize}.`);
              }
              const foundationCopy = await page.locator('.foundation-detail-header--hero:visible').evaluate(element => {
                const title = element.querySelector<HTMLElement>('h2');
                const description = element.querySelector<HTMLElement>('p');
                if (!title || !description) throw new Error('Foundation detail copy is incomplete.');
                return {
                  title: title.textContent?.trim() ?? '',
                  description: description.textContent?.trim() ?? '',
                  minHeight: getComputedStyle(element).minHeight,
                  titleHeight: title.getBoundingClientRect().height,
                  titleLineHeight: Number.parseFloat(getComputedStyle(title).lineHeight),
                  titleScrollHeight: title.scrollHeight,
                  titleClientHeight: title.clientHeight,
                  descriptionHeight: description.getBoundingClientRect().height,
                  descriptionLineHeight: Number.parseFloat(getComputedStyle(description).lineHeight),
                  descriptionScrollHeight: description.scrollHeight,
                  descriptionClientHeight: description.clientHeight
                };
              });
              assert.equal(foundationCopy.minHeight, 'auto',
                `${area} detail header must grow naturally with its content.`);
              assert.ok(foundationCopy.title.length > 0);
              assert.ok(foundationCopy.description.length > 0);
              assert.ok(foundationCopy.descriptionScrollHeight <= foundationCopy.descriptionClientHeight + 1,
                `${area} detail description must remain fully readable.`);
              if (longFoundation) {
                assert.equal(foundationCopy.title, longFoundation.title);
                assert.equal(foundationCopy.description, longFoundation.description);
                if (width === 1280 && textSize === 'medium') {
                  longFoundationDesktopHeight = foundationGeometry.height;
                }
              }
              await page.getByRole('button', { name: backLabel, exact: true }).click();
              await page.locator(categoryHeader).waitFor({ state: 'visible' });
            }
          }
          await verifyCategoryAt320(area);
          if (longFoundation) {
            for (const textSize of ['small', 'medium', 'large'] as const) {
              await page.setViewportSize({ width: 1280, height: 900 });
              await setPreviewTextSize(page, textSize);
              await prepare?.();
              await page.setViewportSize({ width: 320, height: 844 });
              const openDetailButton = page.getByRole('button', { name: openDetail });
              await openDetailButton.evaluate(button =>
                button.scrollIntoView({ block: 'center', behavior: 'instant' })
              );
              await openDetailButton.click();
              const foundationGeometry = await measureHeroHeader(page, '.foundation-detail-header--hero:visible');
              assertNaturalCompactHeroHeader(
                foundationGeometry,
                `${area} Foundation detail header at 320px / ${textSize}`
              );
              const foundationCopy = await page.locator('.foundation-detail-header--hero:visible').evaluate(element => {
                const title = element.querySelector<HTMLElement>('h2');
                const description = element.querySelector<HTMLElement>('p');
                if (!title || !description) throw new Error('Foundation detail copy is incomplete.');
                return {
                  title: title.textContent?.trim() ?? '',
                  description: description.textContent?.trim() ?? '',
                  minHeight: getComputedStyle(element).minHeight,
                  titleHeight: title.getBoundingClientRect().height,
                  titleLineHeight: Number.parseFloat(getComputedStyle(title).lineHeight),
                  titleScrollHeight: title.scrollHeight,
                  titleClientHeight: title.clientHeight,
                  descriptionScrollHeight: description.scrollHeight,
                  descriptionClientHeight: description.clientHeight
                };
              });
              assert.equal(foundationCopy.title, longFoundation.title);
              assert.equal(foundationCopy.description, longFoundation.description);
              assert.equal(foundationCopy.minHeight, 'auto');
              assert.ok(foundationCopy.titleScrollHeight <= foundationCopy.titleClientHeight + 1);
              assert.ok(foundationCopy.descriptionScrollHeight <= foundationCopy.descriptionClientHeight + 1);
              assert.equal(foundationGeometry.viewportWidth, 320);
              assert.equal(foundationGeometry.documentWidth, 320);
              assert.equal(foundationGeometry.contentFits, true);
              assert.equal(foundationGeometry.iconBesideCopy, true);
              if (textSize === 'medium') {
                assert.ok(longFoundationDesktopHeight !== undefined);
                assert.ok(foundationGeometry.height > longFoundationDesktopHeight,
                  `${area} should grow naturally with the wrapped long Foundation content on a phone.`);
              }
              if (longFoundation.title === 'Encouragement & Affirmation') {
                assert.ok(foundationCopy.titleHeight > foundationCopy.titleLineHeight,
                  `The longest Foundation title should wrap at 320px / ${textSize}.`);
              }
              await page.getByRole('button', { name: backLabel, exact: true }).click();
              await page.locator(categoryHeader).waitFor({ state: 'visible' });
            }
          }
        };

        const verifyCategoryOnly = async (area: string) => {
          await page.setViewportSize({ width: 1280, height: 900 });
          await areaNavigation.getByRole('button', { name: area, exact: true }).click();
          for (const textSize of ['small', 'medium', 'large'] as const) {
            await setPreviewTextSize(page, textSize);
            for (const width of [375, 390, 430, 1280] as const) {
              await page.setViewportSize({ width, height: 900 });
              const categoryHeader = page.locator('.category-header--hero:visible');
              await categoryHeader.waitFor({ state: 'visible' });
              const tagline = categoryHeader.locator('.category-header__copy p');
              assert.equal(await tagline.textContent(), 'Structure beats good intentions.',
                `${area} should use the shared Category tagline.`);
              const geometry = await measureHeroHeader(page, '.category-header--hero:visible');
              assertCategoryCompactHeroHeader(geometry, `${area} Category header at ${width}px / ${textSize}`);
              const reference = categoryHeaderGeometry.get(`${width}/${textSize}`);
              assert.ok(reference, `A Category header reference is needed for ${width}px / ${textSize}.`);
              for (const key of ['left', 'top', 'width'] as const) {
                assert.ok(
                  Math.abs(reference[key] - geometry[key]) <= 1,
                  `${area} Category header must align ${key} at ${width}px / ${textSize}.`
                );
              }
              assert.equal(geometry.documentWidth, width);
              assert.equal(geometry.contentFits, true);
              assert.equal(geometry.iconBesideCopy, true);
            }
          }
          await verifyCategoryAt320(area);
        };

        const activeFoundationBack = page.getByRole('button', { name: 'All Foundations', exact: true });
        if (await activeFoundationBack.count()) await activeFoundationBack.click();
        const setCategoryEnabled = async (categoryName: string, enabled: boolean) => {
          await page.getByRole('button', { name: 'Open settings menu' }).click();
          await page.getByRole('button', { name: 'App settings' }).click();
          await page.getByRole('button', { name: 'Categories', exact: true }).click();
          const categorySwitch = page.getByRole('switch', { name: categoryName, exact: true });
          if (await categorySwitch.isChecked() !== enabled) await categorySwitch.click();
          await page.getByRole('button', { name: '‹ Settings' }).click();
          await page.getByRole('button', { name: 'Back to settings panel' }).click();
          await page.getByRole('button', { name: 'Close settings' }).click();
          await page.getByRole('navigation', { name: 'Tools and navigation' })
            .getByRole('button', { name: 'Today', exact: true }).click();
        };
        await verifyHeaderPair({
          area: 'Health & Fitness',
          openDetail: 'Open Strength foundation details',
          backLabel: 'All Foundations',
          prepare: async () => {
            await page.getByRole('tab', { name: 'Foundations', exact: true }).click();
          }
        });
        await verifyHeaderPair({
          area: 'Marriage',
          openDetail: 'Open Partnership foundation details',
          backLabel: 'All Foundations',
          prepare: async () => {
            await page.getByRole('tab', { name: 'Foundations', exact: true }).click();
          }
        });
        await verifyHeaderPair({
          area: 'Faith',
          openDetail: 'Open Sabbath Foundation details',
          backLabel: 'All Foundations',
          prepare: async () => {
            await page.getByRole('tab', { name: 'Foundations', exact: true }).click();
          }
        });
        await setCategoryEnabled('Dating', true);
        await verifyHeaderPair({
          area: 'Dating',
          openDetail: 'Open Shared Faith foundation details',
          backLabel: 'All Foundations',
          prepare: async () => {
            await page.getByRole('tab', { name: 'Foundations', exact: true }).click();
          },
          longFoundation: {
            title: 'Shared Faith',
            description: 'Exploring faith together, encouraging each other, and heading the same direction spiritually.'
          }
        });
        await setCategoryEnabled('Dating', false);
        await setCategoryEnabled('Marriage', true);
        await verifyHeaderPair({
          area: 'Parenting',
          openDetail: 'Open Encouragement & Affirmation foundation details',
          backLabel: 'All Foundations',
          prepare: async () => {
            await page.getByRole('tab', { name: 'Foundations', exact: true }).click();
          },
          longFoundation: {
            title: 'Encouragement & Affirmation',
            description: 'Recognizing your child’s strengths, effort and growth.'
          }
        });
        await verifyHeaderPair({
          area: 'Friendships',
          openDetail: 'Open Connection foundation details',
          backLabel: 'All Foundations',
          prepare: async () => {
            await page.getByRole('tab', { name: 'Foundations', exact: true }).click();
          }
        });
        await verifyHeaderPair({
          area: 'Finances',
          openDetail: 'Open Saving & Reserves',
          backLabel: 'Back to Finance Foundations',
          prepare: async () => {
            await page.getByRole('tab', { name: 'Foundations', exact: true }).click();
          }
        });
        await verifyCategoryOnly('Friendships');
      }

      if (identity === 'dashboard') {
        await page.setViewportSize({ width: 375, height: 812 });
        const categorySizeToggle = page.locator('.app-head-settings-trigger');
        for (let attempt = 0; attempt < 3; attempt += 1) {
          if (await categorySizeToggle.getAttribute('data-text-size') === 'small') break;
          await setPreviewTextSize(page, 'small');
        }
        assert.equal(await categorySizeToggle.getAttribute('data-text-size'), 'small');
        const areaNavigation = page.getByRole('navigation', { name: 'Areas' });
        await page.setViewportSize({ width: 1280, height: 900 });
        await areaNavigation.getByRole('button', { name: 'Marriage', exact: true }).click();
        const categoryHero = page.locator('.marriage-page .category-header--hero:visible').last();
        await categoryHero.waitFor();
        const categoryHome = page.getByRole('button', { name: 'Home', exact: true });
        await categoryHome.waitFor();
        assert.equal(await categoryHome.evaluate(button =>
          button.parentElement?.classList.contains('category-header-stack')
        ), true);
        assert.equal(await categoryHome.evaluate(button =>
          button.nextElementSibling?.classList.contains('category-header--hero')
        ), true);
        const categoryHeroStyle = await categoryHero.evaluate(element => {
          const title = element.querySelector<HTMLElement>('h2');
          const icon = element.querySelector<HTMLElement>('.page-hero-header__icon');
          if (!title || !icon) throw new Error('Category hero is missing its title or icon.');
          const headerStyle = getComputedStyle(element);
          const titleStyle = getComputedStyle(title);
          const subtitleStyle = getComputedStyle(element.querySelector('p')!);
          const iconStyle = getComputedStyle(icon);
          return {
            background: headerStyle.backgroundImage,
            borderRadius: headerStyle.borderRadius,
            padding: headerStyle.padding,
            gap: headerStyle.gap,
            height: element.getBoundingClientRect().height,
            minHeight: headerStyle.minHeight,
            titleFontSize: titleStyle.fontSize,
            titleFontWeight: titleStyle.fontWeight,
            titleColor: titleStyle.color,
            subtitleColor: subtitleStyle.color,
            subtitleMarginTop: subtitleStyle.marginTop,
            subtitleMaxWidth: subtitleStyle.maxWidth,
            iconColor: iconStyle.color,
            iconWidth: iconStyle.width,
            iconHeight: iconStyle.height,
            iconHiddenFromAccessibility: icon.getAttribute('aria-hidden')
          };
        });
        assert.match(categoryHeroStyle.background, /linear-gradient/);
        assert.equal(categoryHeroStyle.borderRadius, '20px');
        assert.equal(categoryHeroStyle.padding, '11px 18px');
        assert.equal(categoryHeroStyle.gap, '12px');
        assert.equal(categoryHeroStyle.minHeight, 'auto');
        assertNaturalCompactHeroHeader(
          await measureHeroHeader(page, '.category-header--hero:visible'),
          'Marriage Category header at desktop'
        );
        assert.equal(categoryHeroStyle.titleFontSize, '26px');
        assert.equal(categoryHeroStyle.titleFontWeight, '800');
        assert.equal(categoryHeroStyle.titleColor, 'rgb(255, 255, 255)');
        assert.equal(categoryHeroStyle.subtitleColor, 'rgb(216, 230, 222)');
        assert.equal(categoryHeroStyle.subtitleMarginTop, '4px');
        assert.equal(categoryHeroStyle.subtitleMaxWidth, '100%');
        assert.equal(categoryHeroStyle.iconColor, 'rgb(255, 255, 255)');
        assert.equal(categoryHeroStyle.iconWidth, '44px');
        assert.equal(categoryHeroStyle.iconHeight, '44px');
        assert.equal(categoryHeroStyle.iconHiddenFromAccessibility, 'true');
        await page.setViewportSize({ width: 375, height: 844 });
        for (const textSize of ['small', 'medium', 'large'] as const) {
          for (let attempt = 0; attempt < 3; attempt += 1) {
            if (await categorySizeToggle.getAttribute('data-text-size') === textSize) break;
            await setPreviewTextSize(page, textSize);
          }
          const homeStyle = await categoryHome.evaluate(button => {
            const style = getComputedStyle(button);
            const scale = Number.parseFloat(
              getComputedStyle(document.documentElement).getPropertyValue('--app-text-scale')
            ) || 1;
            const rect = button.getBoundingClientRect();
            return {
              minHeight: style.minHeight,
              height: rect.height,
              gap: style.gap,
              fontSize: style.fontSize,
              scale,
              documentWidth: document.documentElement.scrollWidth,
              viewportWidth: document.documentElement.clientWidth
            };
          });
          assert.equal(homeStyle.minHeight, '44px');
          assert.ok(homeStyle.height >= 44);
          assert.equal(homeStyle.gap, '10px');
          assert.ok(Math.abs(Number.parseFloat(homeStyle.fontSize) - 14 * homeStyle.scale) < 0.1);
          assert.equal(homeStyle.documentWidth, 375);
          assert.equal(homeStyle.viewportWidth, 375);
        }
        const categoryIconSpacing = await categoryHero.evaluate(element => {
          const title = element.querySelector<HTMLElement>('h2');
          const icon = element.querySelector<HTMLElement>('.page-hero-header__icon');
          if (!title || !icon) throw new Error('Category hero is incomplete.');
          const titleRect = title.getBoundingClientRect();
          const iconRect = icon.getBoundingClientRect();
          return {
            documentWidth: document.documentElement.scrollWidth,
            viewportWidth: document.documentElement.clientWidth,
            titleRight: titleRect.right,
            iconLeft: iconRect.left,
            iconDisplay: getComputedStyle(icon).display
          };
        });
        assert.equal(categoryIconSpacing.documentWidth, 375);
        assert.equal(categoryIconSpacing.viewportWidth, 375);
        assert.ok(categoryIconSpacing.titleRight <= categoryIconSpacing.iconLeft);
        assert.equal(categoryIconSpacing.iconDisplay, 'grid');
        await page.setViewportSize({ width: 1280, height: 900 });
        await categoryHome.click();
        const todayNavigation = page.getByRole('navigation', { name: 'Tools and navigation' })
          .getByRole('button', { name: 'Today' });
        assert.equal(await todayNavigation.getAttribute('aria-current'), 'page');
        await areaNavigation.getByRole('button', { name: 'Marriage', exact: true }).click();
        await categoryHero.waitFor();
        await page.setViewportSize({ width: 359, height: 844 });
        assert.equal(await categoryHero.locator('.page-hero-header__icon').evaluate(
          element => getComputedStyle(element).display
        ), 'grid');
        const narrowCategoryGeometry = await measureHeroHeader(
          page,
          '.marriage-page .category-header--hero:visible'
        );
        assert.equal(narrowCategoryGeometry.contentFits, true);
        assert.equal(narrowCategoryGeometry.iconBesideCopy, true);
        assert.equal(narrowCategoryGeometry.documentWidth, 359);

        await page.setViewportSize({ width: 1280, height: 900 });
        await areaNavigation.getByRole('button', { name: 'Health & Fitness', exact: true }).click();
        await page.getByRole('button', { name: 'Home', exact: true }).waitFor();
        await page.getByRole('button', { name: 'Open Strength foundation details' }).click();
        assert.equal(await page.getByRole('button', { name: 'Home', exact: true }).count(), 0);
        const foundationHero = page.locator('.foundation-detail-header--hero')
          .filter({ hasText: 'Your training, workouts, and muscle balance.' });
        await foundationHero.waitFor();
        const foundationHeroStyle = await foundationHero.evaluate(element => {
          const title = element.querySelector<HTMLElement>('h2');
          const icon = element.querySelector<HTMLElement>('.page-hero-header__icon');
          if (!title || !icon) throw new Error('Foundation hero is missing its title or icon.');
          const subtitle = element.querySelector<HTMLElement>('p');
          if (!subtitle) throw new Error('Foundation hero is missing its description.');
          const circles = [...element.querySelectorAll<HTMLElement>('.foundation-detail-header__circle')];
          return {
            height: element.getBoundingClientRect().height,
            minHeight: getComputedStyle(element).minHeight,
            gap: getComputedStyle(element).gap,
            background: getComputedStyle(element).backgroundImage,
            borderColor: getComputedStyle(element).borderTopColor,
            borderRadius: getComputedStyle(element).borderRadius,
            padding: getComputedStyle(element).padding,
            textScale: Number.parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--app-text-scale')) || 1,
            titleFontSize: getComputedStyle(title).fontSize,
            titleFontWeight: getComputedStyle(title).fontWeight,
            titleColor: getComputedStyle(title).color,
            subtitleFontSize: getComputedStyle(subtitle).fontSize,
            subtitleLineHeight: getComputedStyle(subtitle).lineHeight,
            subtitleMarginTop: getComputedStyle(subtitle).marginTop,
            subtitleColor: getComputedStyle(subtitle).color,
            iconBackground: getComputedStyle(icon).backgroundColor,
            iconColor: getComputedStyle(icon).color,
            iconWidth: getComputedStyle(icon).width,
            iconHeight: getComputedStyle(icon).height,
            iconHiddenFromAccessibility: icon.getAttribute('aria-hidden'),
            circlesHiddenFromAccessibility: element.querySelector('.foundation-detail-header__circles')?.getAttribute('aria-hidden'),
            circlesLayer: getComputedStyle(element.querySelector<HTMLElement>('.foundation-detail-header__circles')!).zIndex,
            copyLayer: getComputedStyle(element.querySelector<HTMLElement>('.foundation-detail-header__copy')!).zIndex,
            circles: circles.map(circle => ({
              position: getComputedStyle(circle).position,
              top: getComputedStyle(circle).top,
              right: getComputedStyle(circle).right,
              bottom: getComputedStyle(circle).bottom,
              left: getComputedStyle(circle).left,
              width: getComputedStyle(circle).width,
              height: getComputedStyle(circle).height,
              pointerEvents: getComputedStyle(circle).pointerEvents,
              zIndex: getComputedStyle(circle).zIndex,
              background: getComputedStyle(circle).backgroundColor
            }))
          };
        });
        assert.ok(foundationHeroStyle.background.includes('rgb(220, 232, 222)'));
        assert.ok(foundationHeroStyle.background.includes('rgb(207, 224, 212)'));
        assert.equal(foundationHeroStyle.borderColor, 'rgb(220, 228, 222)');
        assert.equal(foundationHeroStyle.borderRadius, '20px');
        assert.equal(foundationHeroStyle.padding, '10px 18px');
        assert.equal(foundationHeroStyle.minHeight, 'auto');
        assert.equal(foundationHeroStyle.gap, '12px');
        assert.equal(foundationHeroStyle.subtitleMarginTop, '4px');
        assert.ok(foundationHeroStyle.height < 100 * foundationHeroStyle.textScale,
          'A short Foundation detail header should stay near the compact PR #160 baseline.');
        assertNaturalCompactHeroHeader(
          await measureHeroHeader(page, '.foundation-detail-header--hero:visible'),
          'Strength Foundation detail header at desktop'
        );
        assert.ok(Math.abs(Number.parseFloat(foundationHeroStyle.titleFontSize) - 26 * foundationHeroStyle.textScale) < 0.1);
        assert.equal(foundationHeroStyle.titleFontWeight, '800');
        assert.equal(foundationHeroStyle.titleColor, 'rgb(36, 107, 82)');
        assert.ok(Math.abs(Number.parseFloat(foundationHeroStyle.subtitleFontSize) - 14 * foundationHeroStyle.textScale) < 0.1);
        assert.ok(Math.abs(Number.parseFloat(foundationHeroStyle.subtitleLineHeight) - 21 * foundationHeroStyle.textScale) < 0.1);
        assert.equal(foundationHeroStyle.subtitleColor, 'rgb(74, 95, 84)');
        assert.equal(foundationHeroStyle.iconBackground, 'rgb(36, 107, 82)');
        assert.equal(foundationHeroStyle.iconColor, 'rgb(255, 255, 255)');
        assert.equal(foundationHeroStyle.iconWidth, '44px');
        assert.equal(foundationHeroStyle.iconHeight, '44px');
        assert.equal(foundationHeroStyle.iconHiddenFromAccessibility, 'true');
        assert.equal(foundationHeroStyle.circlesHiddenFromAccessibility, 'true');
        assert.equal(foundationHeroStyle.circlesLayer, '0');
        assert.equal(foundationHeroStyle.copyLayer, '1');
        const [topRightCircle, bottomRightCircle, bottomLeftCircle] = foundationHeroStyle.circles;
        assert.equal(foundationHeroStyle.circles.length, 3);
        assert.deepEqual(foundationHeroStyle.circles.map(({ position, width, height, pointerEvents, background }) => ({
          position,
          width,
          height,
          pointerEvents,
          background
        })), [
          {
            position: 'absolute',
            width: '150px',
            height: '150px',
            pointerEvents: 'none',
            background: 'rgba(28, 88, 68, 0.08)'
          },
          {
            position: 'absolute',
            width: '110px',
            height: '110px',
            pointerEvents: 'none',
            background: 'rgba(28, 88, 68, 0.08)'
          },
          {
            position: 'absolute',
            width: '90px',
            height: '90px',
            pointerEvents: 'none',
            background: 'rgba(28, 88, 68, 0.08)'
          }
        ]);
        assert.equal(topRightCircle?.top, '-40px');
        assert.equal(topRightCircle?.right, '-40px');
        assert.equal(bottomRightCircle?.right, '20px');
        assert.equal(bottomRightCircle?.bottom, '-55px');
        assert.equal(bottomLeftCircle?.bottom, '-40px');
        assert.equal(bottomLeftCircle?.left, '-30px');
        assert.equal(await page.locator('.health-fitness-page .category-header--hero').count(), 0);
        const foundationBack = page.getByRole('button', { name: 'All Foundations' });
        assert.ok((await foundationBack.getAttribute('class'))?.includes('tend-back-button--plain'));
        const foundationBackStyle = await foundationBack.evaluate(button => {
          const style = getComputedStyle(button);
          const icon = button.querySelector('svg');
          if (!icon) throw new Error('The Foundation back link needs a chevron.');
          const iconStyle = getComputedStyle(icon);
          return {
            borderWidth: style.borderTopWidth,
            background: style.backgroundColor,
            fontSize: style.fontSize,
            textScale: Number.parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--app-text-scale')) || 1,
            gap: style.gap,
            minHeight: style.minHeight,
            marginBottom: style.marginBottom,
            stackGap: button.parentElement ? getComputedStyle(button.parentElement).gap : null,
            iconWidth: iconStyle.width,
            iconHeight: iconStyle.height,
            iconStroke: iconStyle.stroke
          };
        });
        assert.equal(foundationBackStyle.borderWidth, '0px');
        assert.equal(foundationBackStyle.background, 'rgba(0, 0, 0, 0)');
        assert.ok(Math.abs(Number.parseFloat(foundationBackStyle.fontSize) - 14 * foundationBackStyle.textScale) < 0.1);
        assert.equal(foundationBackStyle.gap, '10px');
        assert.equal(foundationBackStyle.minHeight, '44px');
        assert.equal(foundationBackStyle.marginBottom, '0px');
        assert.equal(foundationBackStyle.stackGap, '10px');
        assert.equal(foundationBackStyle.iconWidth, '12px');
        assert.equal(foundationBackStyle.iconHeight, '12px');
        assert.equal(foundationBackStyle.iconStroke, 'rgb(36, 107, 82)');
        await page.setViewportSize({ width: 359, height: 844 });
        assert.equal(await foundationHero.locator('.page-hero-header__icon').evaluate(
          element => getComputedStyle(element).display
        ), 'grid');
        const foundationSizeToggle = page.locator('.app-head-settings-trigger');
        for (const textSize of ['small', 'medium', 'large'] as const) {
          await page.setViewportSize({ width: 375, height: 844 });
          for (let attempt = 0; attempt < 3; attempt += 1) {
            if (await foundationSizeToggle.getAttribute('data-text-size') === textSize) break;
            await setPreviewTextSize(page, textSize);
          }
          assert.equal(await foundationSizeToggle.getAttribute('data-text-size'), textSize);
          for (const viewportWidth of [320, 375, 430]) {
            await page.setViewportSize({ width: viewportWidth, height: 844 });
            const heroLayout = await foundationHero.evaluate(element => {
              const copy = element.querySelector<HTMLElement>('.foundation-detail-header__copy');
              const icon = element.querySelector<HTMLElement>('.page-hero-header__icon');
              if (!copy || !icon) throw new Error('Foundation hero copy and icon are required.');
              const copyStyle = getComputedStyle(copy);
              return {
                copyContentRight: copy.getBoundingClientRect().right - Number.parseFloat(copyStyle.paddingRight),
                iconLeft: icon.getBoundingClientRect().left,
                iconDisplay: getComputedStyle(icon).display,
                copyPaddingRight: copyStyle.paddingRight,
                heroRight: element.getBoundingClientRect().right,
                documentWidth: document.documentElement.scrollWidth,
                viewportWidth: document.documentElement.clientWidth
              };
            });
            assert.equal(heroLayout.viewportWidth, viewportWidth);
            if (viewportWidth >= 375) assert.equal(heroLayout.documentWidth, viewportWidth);
            assert.ok(heroLayout.heroRight <= viewportWidth);
            assert.equal(heroLayout.iconDisplay, 'grid');
            assert.equal(heroLayout.copyPaddingRight, '0px');
            assert.ok(heroLayout.copyContentRight < heroLayout.iconLeft,
              `Foundation hero copy must not overlap its icon at ${viewportWidth}px / ${textSize}.`);
            const geometry = await measureHeroHeader(page, '.foundation-detail-header--hero:visible');
            assertNaturalCompactHeroHeader(
              geometry,
              `Foundation detail header at ${viewportWidth}px / ${textSize}`
            );
            assert.equal(geometry.contentFits, true);
            assert.equal(geometry.iconBesideCopy, true);
            if (viewportWidth >= 375) assert.equal(geometry.documentWidth, viewportWidth);
          }
        }
      }

      if (identity === 'dashboard') {
        await page.setViewportSize({ width: 375, height: 844 });
        await page.getByRole('button', { name: 'Open settings menu' }).click();
        await page.getByRole('button', { name: 'App settings' }).click();
        await page.getByRole('button', { name: 'Categories', exact: true }).click();
        const financeSwitch = page.getByRole('switch', { name: 'Finances', exact: true });
        if (!(await financeSwitch.isChecked())) await financeSwitch.click();
        const financePage = page.locator('main.finance-page');
        const financeTabs = financePage.getByRole('tablist', { name: 'Finances' });
        let browserGoalCreated = false;

        for (const [sizeIndex, textSize] of (['small', 'medium', 'large'] as const).entries()) {
          if (sizeIndex > 0) {
            await page.setViewportSize({ width: 375, height: 844 });
            await page.getByRole('button', { name: 'Open settings menu' }).click();
            await page.getByRole('button', { name: 'App settings' }).click();
            await page.getByRole('button', { name: 'Categories', exact: true }).click();
          }
          const financeSizeToggle = page.locator('.app-head-settings-trigger');
          for (let attempt = 0; attempt < 3; attempt += 1) {
            if (await financeSizeToggle.getAttribute('data-text-size') === textSize) break;
            await setPreviewTextSize(page, textSize);
          }
          assert.equal(await financeSizeToggle.getAttribute('data-text-size'), textSize);
          await page.setViewportSize({ width: 1280, height: 900 });
          await page.getByRole('navigation', { name: 'Areas' })
            .getByRole('button', { name: 'Finances', exact: true })
            .click();
          await page.getByRole('heading', { name: 'Finances' }).waitFor();
          for (const viewportWidth of [375, 390, 430]) {
            await page.setViewportSize({ width: viewportWidth, height: 844 });
            const layout = await financePage.evaluate(element => {
              const tablist = element.querySelector<HTMLElement>('[role="tablist"]');
              const panel = element.querySelector<HTMLElement>('[role="tabpanel"]:not([hidden])');
              const content = panel?.firstElementChild as HTMLElement | null;
              const hero = element.querySelector<HTMLElement>('.page-hero-header-stack');
              const healthCard = element.querySelector<HTMLElement>('.category-health-summary');
              if (!tablist || !panel || !content || !hero || !healthCard) {
                throw new Error('Finance must expose a tablist and one visible panel.');
              }
              const heroRect = hero.getBoundingClientRect();
              const healthRect = healthCard.getBoundingClientRect();
              const tabsRect = tablist.getBoundingClientRect();
              const panelRect = panel.getBoundingClientRect();
              const contentRect = content.getBoundingClientRect();
              return {
                viewportWidth: document.documentElement.clientWidth,
                documentWidth: document.documentElement.scrollWidth,
                summaryAndTabs: Math.round(tabsRect.top - element.querySelector('.category-health-summary')!.getBoundingClientRect().bottom),
                tabsToContent: Math.round(contentRect.top - tabsRect.bottom),
                panelVisible: panelRect.width > 0 && panelRect.height > 0,
                heroLeft: heroRect.left,
                heroRight: heroRect.right,
                healthLeft: healthRect.left,
                healthRight: healthRect.right,
                tabsLeft: tabsRect.left,
                tabsRight: tabsRect.right
              };
            });
            assert.equal(layout.viewportWidth, viewportWidth);
            assert.equal(layout.documentWidth, viewportWidth,
              `Finance must not overflow at ${viewportWidth}px / ${textSize}.`);
            assert.ok(Math.abs(layout.summaryAndTabs - 16) <= 1,
              `Finance Health and tabs should use the shared 16px section gap at ${viewportWidth}px / ${textSize}.`);
            assert.ok(Math.abs(layout.tabsToContent - 12) <= 1,
              `Finance tabs and content should use the shared 12px gap at ${viewportWidth}px / ${textSize}.`);
            assert.equal(layout.panelVisible, true);
            assert.ok(Math.abs(layout.heroLeft - layout.healthLeft) <= 1
              && Math.abs(layout.heroRight - layout.healthRight) <= 1,
            `Finance content should align with its header card at ${viewportWidth}px / ${textSize}.`);
            assert.ok(Math.abs(layout.tabsLeft - layout.healthLeft) <= 1
              && Math.abs(layout.tabsRight - layout.healthRight) <= 1,
            `Finance tabs should match the Health card width at ${viewportWidth}px / ${textSize}.`);

            for (const tabName of ['Foundations', 'Goals', 'Rhythms'] as const) {
              await financeTabs.getByRole('tab', { name: tabName, exact: true }).click();
              const panel = financePage.getByRole('tabpanel', { name: tabName });
              assert.equal(await panel.isVisible(), true);
              assert.equal(await financePage.getByRole('button', { name: 'Home' }).isVisible(), true);
              assert.equal(await financePage.getByRole('button', { name: 'Back to Today' }).count(), 0);
              if (tabName === 'Foundations') {
                assert.equal(await panel.getByRole('heading', { name: 'Overview', exact: true }).count(), 0);
                assert.equal(await panel.getByRole('heading', { name: 'Foundations', exact: true }).count(), 0);
                assert.equal(await panel.locator('.marriage-foundation-list').count(), 1);
                assert.equal(await panel.locator('.finance-preview-note').count(), 0);
                assert.equal(await panel.locator('.finance-overview__grid').count(), 0);
                assert.equal(await panel.locator('.finance-overview').count(), 0);
                assert.equal(await panel.locator('.marriage-foundation-list > *').count(), 5);
              } else if (tabName === 'Goals') {
                assert.equal(await panel.getByRole('heading', { name: 'Progress tracker' }).isVisible(), true);
                assert.equal(await panel.getByRole('button', { name: '+ Add' }).first().isVisible(), true);
                assert.equal(await panel.getByText(/Balances are manually tracked values, not bank balances or a complete financial picture/).isVisible(), true);
                if (!browserGoalCreated
                  && await panel.getByRole('button', { name: /^View details for / }).count() === 0) {
                  await panel.getByRole('button', { name: '+ Add' }).first().click();
                  const library = page.getByRole('dialog', { name: 'Add a goal' });
                  await library.getByRole('button', { name: 'Create', exact: true }).click();
                  const editor = page.getByRole('dialog', { name: 'Create goal' });
                  await editor.getByLabel('Title').fill('Browser review goal');
                  await editor.getByLabel('Starting balance').fill('1000');
                  await editor.getByLabel('Starting date').fill('2026-10-01');
                  await editor.getByLabel('Target balance').fill('5000');
                  await editor.getByLabel('Target date').fill('2027-06-30');
                  await editor.getByRole('button', { name: 'Add goal' }).click();
                  await panel.getByRole('button', { name: 'View details for Browser review goal' }).waitFor();
                  browserGoalCreated = true;
                }
                const checkInTrigger = panel.getByRole('button', { name: 'Check in' }).first();
                await checkInTrigger.click();
                const checkInDialog = page.getByRole('dialog', { name: 'Record balance check-in' });
                const checkInHeading = checkInDialog.getByRole('heading', { name: 'Record balance check-in' });
                assert.equal(await checkInHeading.evaluate(heading => heading === document.activeElement), true);
                await page.keyboard.press('Tab');
                const closeCheckIn = checkInDialog.getByRole('button', { name: 'Close balance check-in' });
                assert.equal(await closeCheckIn.evaluate(button => button === document.activeElement), true);
                assert.equal(await closeCheckIn.evaluate(button => getComputedStyle(button).outlineStyle), 'solid');
                await verifyFinanceCheckInPalette(page, viewportWidth);
                await checkInDialog.getByRole('button', { name: 'Cancel' }).click();
                assert.equal(await checkInTrigger.evaluate(button => button === document.activeElement), true);

                const detailsTrigger = panel.getByRole('button', { name: /^View details for / }).first();
                const detailsLabel = await detailsTrigger.getAttribute('aria-label');
                assert.ok(detailsLabel);
                const detailTitle = detailsLabel.replace('View details for ', '');
                const pageBodyStyles = await page.evaluate(() => ({
                  overflow: document.body.style.overflow,
                  position: document.body.style.position,
                  top: document.body.style.top
                }));
                await detailsTrigger.click();
                const details = page.getByRole('dialog', { name: detailTitle });
                await verifyFinanceGoalDetailsPalette(page, detailTitle);
                const detailCard = details.getByRole('article', { name: detailTitle });
                if (await detailCard.getByRole('button', { name: 'Correct' }).count() === 0) {
                  await detailCard.getByRole('button', { name: 'Record check-in' }).click();
                  const recordCheckIn = page.getByRole('dialog', { name: 'Record balance check-in' });
                  await recordCheckIn.getByLabel('Effective date').fill('2026-10-18');
                  await recordCheckIn.getByLabel('Current balance').fill('1250');
                  await recordCheckIn.getByRole('button', { name: 'Save check-in' }).click();
                  await detailCard.getByRole('button', { name: 'Correct' }).first().waitFor();
                  await verifyFinanceGoalDetailsPalette(page, detailTitle);
                }
                const detailsGeometry = await details.evaluate(dialog => {
                  const surface = dialog.querySelector<HTMLElement>('.money-goal-dialog__surface');
                  if (!surface) throw new Error('Goal details need a scrollable surface.');
                  surface.scrollTop = surface.scrollHeight;
                  const rect = dialog.getBoundingClientRect();
                  return {
                    left: rect.left,
                    top: rect.top,
                    width: rect.width,
                    height: rect.height,
                    viewportWidth: document.documentElement.clientWidth,
                    viewportHeight: document.documentElement.clientHeight,
                    overflowY: getComputedStyle(surface).overflowY,
                    scrollable: surface.scrollHeight > surface.clientHeight,
                    horizontalOverflow: document.documentElement.scrollWidth > document.documentElement.clientWidth
                  };
                });
                assert.deepEqual(detailsGeometry, {
                  left: 0,
                  top: 0,
                  width: viewportWidth,
                  height: 844,
                  viewportWidth,
                  viewportHeight: 844,
                  overflowY: 'auto',
                  scrollable: true,
                  horizontalOverflow: false
                });
                assert.equal(await page.evaluate(() => document.body.style.overflow), 'hidden');
                assert.equal(await details.getByRole('heading', { name: 'Recorded check-ins' }).isVisible(), true);
                assert.equal(await details.getByRole('button', { name: 'Close goal details' }).isVisible(), true);

                await page.setViewportSize({ width: viewportWidth, height: 400 });
                await details.getByRole('button', { name: 'Correct' }).first().click();
                const correction = page.getByRole('dialog', { name: 'Correct balance check-in' });
                const correctionDate = correction.getByLabel('Effective date');
                const dateField = await correctionDate.evaluate(input => ({
                  type: (input as HTMLInputElement).type,
                  value: (input as HTMLInputElement).value,
                  min: (input as HTMLInputElement).min,
                  max: (input as HTMLInputElement).max,
                  readOnly: (input as HTMLInputElement).readOnly
                }));
                assert.equal(dateField.type, 'date');
                assert.equal(dateField.value, '2026-10-18');
                assert.equal(dateField.min, '2026-10-01');
                assert.ok(dateField.max);
                assert.equal(dateField.readOnly, false);
                await correctionDate.fill('2026-10-19');
                assert.equal(await correctionDate.inputValue(), '2026-10-19');
                const correctionLayout = await correction.evaluate(dialog => {
                  const rect = dialog.getBoundingClientRect();
                  const scrollRegion = dialog.querySelector<HTMLElement>('.money-goal-dialog__scroll-region');
                  if (!scrollRegion) throw new Error('The correction form needs a scrollable body.');
                  const scrollStyle = getComputedStyle(scrollRegion);
                  scrollRegion.scrollTop = scrollRegion.scrollHeight;
                  return {
                    left: rect.left,
                    top: rect.top,
                    width: rect.width,
                    height: rect.height,
                    viewportWidth: document.documentElement.clientWidth,
                    viewportHeight: document.documentElement.clientHeight,
                    overflowY: scrollStyle.overflowY,
                    scrollable: scrollRegion.scrollHeight > scrollRegion.clientHeight,
                    scrollTop: scrollRegion.scrollTop,
                    documentWidth: document.documentElement.scrollWidth
                  };
                });
                const { scrollTop, ...correctionBounds } = correctionLayout;
                assert.deepEqual(correctionBounds, {
                  left: 0,
                  top: 0,
                  width: viewportWidth,
                  height: 400,
                  viewportWidth,
                  viewportHeight: 400,
                  overflowY: 'auto',
                  scrollable: true,
                  documentWidth: viewportWidth
                });
                assert.ok(scrollTop > 0);
                const cancelCorrection = correction.getByRole('button', { name: 'Cancel' });
                await cancelCorrection.scrollIntoViewIfNeeded();
                assert.equal(await cancelCorrection.isVisible(), true);
                await cancelCorrection.click();
                await page.setViewportSize({ width: viewportWidth, height: 844 });

                await details.getByRole('button', { name: 'Close goal details' }).click();
                await page.waitForFunction(label =>
                  document.activeElement?.getAttribute('aria-label') === label, detailsLabel);
                assert.deepEqual(await page.evaluate(() => ({
                  overflow: document.body.style.overflow,
                  position: document.body.style.position,
                  top: document.body.style.top
                })), pageBodyStyles);
                await verifyFinanceGoalToolPalette(page);
              } else {
                assert.equal(await panel.getByRole('heading', { name: 'Your Rhythms' }).isVisible(), true);
                assert.equal(await panel.getByRole('button', { name: 'Add Rhythm' }).isVisible(), true);
                assert.equal(await panel.getByRole('button', { name: 'Suggestions' }).isDisabled(), false);
              }
            }

            await financeTabs.getByRole('tab', { name: 'Foundations', exact: true }).click();
            await financePage.getByRole('tabpanel', { name: 'Foundations' })
              .getByRole('button', { name: 'Open Saving & Reserves' }).click();
            const foundationDetail = financePage.locator('.finance-foundation-detail');
            await foundationDetail.getByRole('heading', { name: 'Saving & Reserves' }).waitFor();
            assert.equal(await financePage.locator('.category-header--hero').count(), 0);
            const financeBack = foundationDetail.getByRole('button', { name: 'Back to Finance Foundations' });
            assert.ok((await financeBack.getAttribute('class'))?.includes('tend-back-button--plain'));
            assert.equal(await foundationDetail.locator('.category-health-summary').isVisible(), true);
            assert.equal(await foundationDetail.getByRole('heading', { name: /Linked Rhythms/ }).isVisible(), true);
            const foundationLayout = await foundationDetail.evaluate(element => ({
              documentWidth: document.documentElement.scrollWidth,
              viewportWidth: document.documentElement.clientWidth,
              detailWidth: Math.round(element.getBoundingClientRect().width)
            }));
            assert.equal(foundationLayout.viewportWidth, viewportWidth);
            assert.equal(foundationLayout.documentWidth, viewportWidth,
              `Finance Foundation detail must not overflow at ${viewportWidth}px / ${textSize}.`);
            assert.ok(foundationLayout.detailWidth <= viewportWidth);
            await financeBack.click();
            assert.equal(await financePage.locator('.category-header--hero').count(), 1);
          }
        }

        await page.setViewportSize({ width: 375, height: 844 });
        const foundationsTab = financeTabs.getByRole('tab', { name: 'Foundations', exact: true });
        const goalsTab = financeTabs.getByRole('tab', { name: 'Goals', exact: true });
        const rhythmsTab = financeTabs.getByRole('tab', { name: 'Rhythms', exact: true });
        await foundationsTab.focus();
        await page.keyboard.press('ArrowRight');
        assert.equal(await goalsTab.getAttribute('aria-selected'), 'true');
        assert.equal(await page.evaluate(() => (document.activeElement as HTMLElement | null)?.id), await goalsTab.getAttribute('id'));
        await page.keyboard.press('End');
        assert.equal(await rhythmsTab.getAttribute('aria-selected'), 'true');
        await page.keyboard.press('ArrowRight');
        assert.equal(await foundationsTab.getAttribute('aria-selected'), 'true');
        await page.keyboard.press('Home');
        assert.equal(await foundationsTab.getAttribute('aria-selected'), 'true');

        await goalsTab.click();
        const addGoal = page.getByRole('button', { name: '+ Add', exact: true }).first();
        const originalBodyStyles = await page.evaluate(() => ({
          overflow: document.body.style.overflow,
          position: document.body.style.position,
          top: document.body.style.top
        }));
        await addGoal.click();
        const library = page.getByRole('dialog', { name: 'Add a goal' });
        const libraryGeometry = await library.evaluate(dialog => {
          const rect = dialog.getBoundingClientRect();
          const surface = dialog.querySelector<HTMLElement>('.money-goal-dialog__surface');
          if (!surface) throw new Error('The Finance library needs a scrollable surface.');
          return {
            left: rect.left,
            top: rect.top,
            width: rect.width,
            height: rect.height,
            overflowY: getComputedStyle(surface).overflowY,
            className: dialog.className,
            position: getComputedStyle(dialog).position,
            classicCss: [...document.styleSheets].some(sheet => sheet.href?.endsWith('/tend.css'))
          };
        });
        assert.deepEqual(libraryGeometry, {
          left: 0,
          top: 0,
          width: 375,
          height: 844,
          overflowY: 'auto',
          className: 'money-goal-dialog finance-goal-fullscreen-dialog dialog--phone-fullscreen',
          position: 'fixed',
          classicCss: false
        });
        assert.equal(await page.evaluate(() => document.body.style.overflow), 'hidden');
        await library.getByRole('button', { name: 'Create', exact: true }).click();
        const editor = page.getByRole('dialog', { name: 'Create goal' });
        const editorGeometry = await editor.evaluate(async dialog => {
          const surface = dialog.querySelector<HTMLElement>('.money-goal-dialog__surface');
          const actions = dialog.querySelector<HTMLElement>('.money-goal-dialog__actions');
          if (!surface || !actions) throw new Error('The Finance goal editor needs a scrollable body and actions.');
          surface.scrollTop = surface.scrollHeight;
          await new Promise(resolve => requestAnimationFrame(() => resolve(undefined)));
          const surfaceRect = surface.getBoundingClientRect();
          const actionsRect = actions.getBoundingClientRect();
          return {
            width: dialog.getBoundingClientRect().width,
            height: dialog.getBoundingClientRect().height,
            overflowY: getComputedStyle(surface).overflowY,
            actionTop: actionsRect.top,
            actionBottom: actionsRect.bottom,
            surfaceTop: surfaceRect.top,
            surfaceBottom: surfaceRect.bottom,
            horizontalOverflow: document.documentElement.scrollWidth > document.documentElement.clientWidth
          };
        });
        assert.equal(editorGeometry.width, 375);
        assert.equal(editorGeometry.height, 844);
        assert.equal(editorGeometry.overflowY, 'auto');
        assert.ok(editorGeometry.actionTop >= editorGeometry.surfaceTop - 1);
        assert.ok(editorGeometry.actionBottom <= editorGeometry.surfaceBottom + 1);
        assert.equal(editorGeometry.horizontalOverflow, false);
        assert.equal(await editor.getByRole('button', { name: 'Add goal' }).isVisible(), true);
        assert.equal(await editor.getByRole('button', { name: 'Cancel' }).isVisible(), true);
        await editor.getByRole('button', { name: 'Cancel' }).click();
        await page.waitForFunction(() => document.activeElement?.textContent?.trim() === '+ Add');
        assert.deepEqual(await page.evaluate(() => ({
          overflow: document.body.style.overflow,
          position: document.body.style.position,
          top: document.body.style.top
        })), originalBodyStyles);
      }

      if (identity === 'dashboard') {
        const searchFixture = createEmptyPreviewData();
        const searchPersonId = 'browser-search-person-avery';
        searchFixture.people = [{ id: searchPersonId, displayName: 'Avery Synthetic Person' }];
        searchFixture.savedRhythms = Array.from({ length: 12 }, (_, index) => ({
          id: `user-rhythm-00000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`,
          title: `Avery synthetic rhythm ${index + 1} with a deliberately long title for wrapping`,
          description: 'Synthetic secondary metadata for the production Search layout check.',
          cadence: 'Daily',
          timeLabel: 'Anytime',
          automation: 'manual' as const,
          status: 'Not confirmed' as const,
          personIds: [searchPersonId],
          categoryIds: ['faith'] as const
        }));
        const searchAccountId = 'c0000000-0000-4000-8000-000000000003';
        const searchStorageKey = `${PREVIEW_ACCOUNT_STORAGE_PREFIX}:${searchAccountId}`;
        await page.evaluate(({ key, value }) => window.localStorage.setItem(key, value), {
          key: searchStorageKey,
          value: JSON.stringify(createPreviewEnvelope(searchFixture))
        });
        await page.reload();
        await page.locator('.mobile-head-button[aria-label="Open search"]').waitFor();

        const searchToggle = page.locator('.mobile-head-button[aria-label="Open search"]');
        for (const textSize of ['small', 'medium', 'large'] as const) {
          await page.evaluate(size => {
            document.documentElement.dataset.mobileTextSize = size === 'small'
              ? 'normal'
              : size === 'medium' ? 'large' : 'larger';
            document.documentElement.dataset.mobileTextSizeLevel = size === 'large' ? 'larger' : size;
          }, textSize);
          for (const viewportWidth of [375, 390, 430]) {
            await page.setViewportSize({ width: viewportWidth, height: 844 });
            await searchToggle.click();
            const dialog = page.getByRole('dialog', { name: 'Search Tend' });
            const input = dialog.getByRole('combobox', { name: 'Search Tend' });
            const close = dialog.getByRole('button', { name: 'Close search' });
            await input.fill('Avery');
            if (await dialog.getByRole('option').count() === 0) {
              const debugState = await page.evaluate(key => ({
                bodyText: document.body.innerText.slice(0, 1200),
                storedFixture: window.localStorage.getItem(key) !== null,
                resultText: document.querySelector('.utility-search-results')?.textContent ?? null
              }), searchStorageKey);
              throw new Error(`Synthetic Search fixture was not loaded: ${JSON.stringify(debugState)}`);
            }
            await dialog.getByRole('option').first().waitFor();

            const populatedLayout = await dialog.evaluate(element => {
              const toolbar = element.querySelector<HTMLElement>('.utility-search-toolbar');
              const field = element.querySelector<HTMLElement>('.utility-search-field');
              const closeButton = element.querySelector<HTMLElement>('.utility-search-close');
              const results = element.querySelector<HTMLElement>('.utility-search-results');
              const input = field?.querySelector<HTMLInputElement>('input');
              const liveStatus = element.querySelector<HTMLElement>('.sr-only');
              if (!toolbar || !field || !closeButton || !results || !input || !liveStatus) {
                throw new Error('Search must render its toolbar and results region.');
              }
              const bounds = (node: HTMLElement) => {
                const rect = node.getBoundingClientRect();
                return { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom, width: rect.width, height: rect.height };
              };
              return {
                viewportWidth: document.documentElement.clientWidth,
                viewportHeight: document.documentElement.clientHeight,
                documentWidth: document.documentElement.scrollWidth,
                position: getComputedStyle(element).position,
                background: getComputedStyle(element).backgroundColor,
                bodyOverflow: getComputedStyle(document.body).overflow,
                fieldFontSize: getComputedStyle(input).fontSize,
                searchAppearance: getComputedStyle(input).getPropertyValue('appearance'),
                customClearCount: field.querySelectorAll('.utility-search-clear').length,
                liveStatusPosition: getComputedStyle(liveStatus).position,
                liveStatusWidth: getComputedStyle(liveStatus).width,
                liveStatusHeight: getComputedStyle(liveStatus).height,
                liveStatusOverflow: getComputedStyle(liveStatus).overflow,
                resultOverflow: getComputedStyle(results).overflowY,
                resultBackground: getComputedStyle(results).backgroundColor,
                toolbar: bounds(toolbar),
                field: bounds(field),
                close: bounds(closeButton),
                results: bounds(results),
                classicCssLoaded: [...document.styleSheets].some(sheet => sheet.href?.endsWith('/tend.css'))
              };
            });
            assert.equal(populatedLayout.viewportWidth, viewportWidth);
            assert.equal(populatedLayout.documentWidth, viewportWidth,
              `Search must not cause horizontal overflow at ${viewportWidth}px / ${textSize}.`);
            assert.equal(populatedLayout.position, 'fixed');
            assert.equal(populatedLayout.background, 'rgb(247, 249, 247)',
              `Search must be an opaque surface at ${viewportWidth}px / ${textSize}.`);
            assert.equal(populatedLayout.bodyOverflow, 'hidden');
            assert.equal(populatedLayout.resultOverflow, 'auto');
            assert.equal(populatedLayout.resultBackground, 'rgb(255, 255, 255)');
            assert.equal(populatedLayout.searchAppearance, 'none');
            assert.equal(populatedLayout.customClearCount, 1);
            assert.equal(populatedLayout.liveStatusPosition, 'absolute');
            assert.equal(populatedLayout.liveStatusWidth, '1px');
            assert.equal(populatedLayout.liveStatusHeight, '1px');
            assert.equal(populatedLayout.liveStatusOverflow, 'hidden');
            assert.equal(populatedLayout.close.height >= 44, true);
            assert.ok(populatedLayout.close.left >= populatedLayout.field.right);
            assert.ok(populatedLayout.close.right <= viewportWidth);
            assert.ok(populatedLayout.results.top >= populatedLayout.toolbar.bottom);
            assert.ok(populatedLayout.results.bottom <= populatedLayout.viewportHeight);
            assert.equal(populatedLayout.classicCssLoaded, false);

            await input.fill('no-synthetic-search-match-9d321');
            await dialog.locator('.search-empty').waitFor();
            await input.fill('Avery');
            await dialog.getByRole('option').first().waitFor();
            await dialog.evaluate(element => {
              const results = element.querySelector<HTMLElement>('.utility-search-results');
              const group = results?.querySelector<HTMLElement>('.search-result-group');
              const first = group?.querySelector<HTMLButtonElement>('.search-result');
              if (!results || !group || !first) throw new Error('Search needs a synthetic result row.');
              for (let index = 0; index < 12; index += 1) {
                const row = first.cloneNode(true) as HTMLButtonElement;
                row.id = `synthetic-search-result-${index}`;
                const title = row.querySelector('strong');
                const metadata = row.querySelector('small');
                if (!title || !metadata) throw new Error('Synthetic search rows need title and metadata.');
                title.textContent = `Synthetic result ${index + 1}: a deliberately long result title that should wrap without overlapping its metadata or category label.`;
                metadata.textContent = 'Synthetic secondary metadata that remains distinct from the title and does not run into the category label.';
                group.append(row);
              }
            });
            const longResultsLayout = await dialog.locator('.utility-search-results').evaluate(results => {
              const rows = [...results.querySelectorAll<HTMLElement>('.search-result')];
              const last = rows[rows.length - 1];
              if (!last) throw new Error('Long search results must include rows.');
              results.scrollTop = results.scrollHeight;
              const bounds = last.getBoundingClientRect();
              const resultsBounds = results.getBoundingClientRect();
              return {
                scrollable: results.scrollHeight > results.clientHeight,
                lastRowVisible: bounds.bottom <= resultsBounds.bottom + 1,
                documentWidth: document.documentElement.scrollWidth,
                viewportWidth: document.documentElement.clientWidth
              };
            });
            assert.equal(longResultsLayout.scrollable, true,
              `Long Search results must scroll within the panel at ${viewportWidth}px / ${textSize}.`);
            assert.equal(longResultsLayout.lastRowVisible, true);
            assert.equal(longResultsLayout.documentWidth, longResultsLayout.viewportWidth);

            await close.click();
            await page.waitForFunction(() => document.activeElement?.getAttribute('aria-label') === 'Open search');
            assert.equal(await page.evaluate(() => document.body.classList.contains('mobile-search-open')), false);
          }
        }

        for (const textSize of ['small', 'medium', 'large'] as const) {
          await page.evaluate(size => {
            document.documentElement.dataset.mobileTextSize = size === 'small'
              ? 'normal'
              : size === 'medium' ? 'large' : 'larger';
            document.documentElement.dataset.mobileTextSizeLevel = size === 'large' ? 'larger' : size;
          }, textSize);
          await page.setViewportSize({ width: 375, height: 390 });
          await searchToggle.click();
          const dialog = page.getByRole('dialog', { name: 'Search Tend' });
          const input = dialog.getByRole('combobox', { name: 'Search Tend' });
          const close = dialog.getByRole('button', { name: 'Close search' });
          await input.focus();
          await page.keyboard.press('Tab');
          assert.equal(await page.evaluate(() => (document.activeElement as HTMLElement | null)?.getAttribute('aria-label')),
            'Close search', `Close must remain in the tab order in a keyboard-height viewport at ${textSize} text.`);
          await page.keyboard.press('Tab');
          assert.equal(await page.evaluate(() => (document.activeElement as HTMLElement | null)?.id), 'tendSearch');
          await input.fill('Avery');
          await dialog.getByRole('option').first().waitFor();
          await dialog.evaluate(element => {
            const results = element.querySelector<HTMLElement>('.utility-search-results');
            const group = results?.querySelector<HTMLElement>('.search-result-group');
            const first = group?.querySelector<HTMLButtonElement>('.search-result');
            if (!results || !group || !first) throw new Error('Search needs a synthetic result row.');
            for (let index = 0; index < 12; index += 1) {
              const row = first.cloneNode(true) as HTMLButtonElement;
              row.id = `keyboard-search-result-${index}`;
              const title = row.querySelector('strong');
              if (!title) throw new Error('Synthetic search rows need a title.');
              title.textContent = `Keyboard viewport result ${index + 1} with enough content to wrap onto multiple lines.`;
              group.append(row);
            }
          });

          const keyboardLayout = await dialog.evaluate(element => {
            const toolbar = element.querySelector<HTMLElement>('.utility-search-toolbar');
            const results = element.querySelector<HTMLElement>('.utility-search-results');
            const closeButton = element.querySelector<HTMLElement>('.utility-search-close');
            if (!toolbar || !results || !closeButton) throw new Error('Search controls must remain available.');
            const toolbarBounds = toolbar.getBoundingClientRect();
            const resultsBounds = results.getBoundingClientRect();
            const closeBounds = closeButton.getBoundingClientRect();
            return {
              viewportHeight: document.documentElement.clientHeight,
              dialogHeight: element.getBoundingClientRect().height,
              resultsHeight: results.clientHeight,
              resultsScrollable: results.scrollHeight > results.clientHeight,
              resultsTop: resultsBounds.top,
              resultsBottom: resultsBounds.bottom,
              toolbarBottom: toolbarBounds.bottom,
              closeBottom: closeBounds.bottom,
              bodyOverflow: getComputedStyle(document.body).overflow
            };
          });
          assert.equal(keyboardLayout.dialogHeight, 390);
          assert.ok(keyboardLayout.resultsHeight > 0);
          assert.ok(keyboardLayout.resultsTop >= keyboardLayout.toolbarBottom);
          assert.ok(keyboardLayout.resultsBottom <= keyboardLayout.viewportHeight);
          assert.ok(keyboardLayout.closeBottom <= keyboardLayout.viewportHeight);
          assert.equal(keyboardLayout.resultsScrollable, true,
            `Results must remain independently scrollable at keyboard height / ${textSize} text.`);
          assert.equal(keyboardLayout.bodyOverflow, 'hidden');
          await close.click();
          await page.waitForFunction(() => document.activeElement?.getAttribute('aria-label') === 'Open search');
        }
      }

      const profileContext = await browser.newContext({
        viewport: { width: 1280, height: 900 },
        hasTouch: true
      });
      const profilePage = await profileContext.newPage();
      const profileClassicCssRequests: string[] = [];
      await profilePage.route('**/*', route => {
        const origin = new URL(route.request().url()).origin;
        if (origin === baseUrl || origin === catalogUrl) return route.continue();
        return route.abort();
      });
      await profilePage.route('**/tend.css', async route => {
        profileClassicCssRequests.push(route.request().url());
        await route.abort();
      });
      await profilePage.goto(`${catalogUrl}/preview.html`);
      await profilePage.getByRole('heading', { name: 'One shared language. Room for what’s different.' }).waitFor();
      await profilePage.setViewportSize({ width: 1280, height: 900 });
      await profilePage.getByRole('button', { name: 'Open synthetic profile for Avery Brooks' }).click();
      const personProfile = profilePage.getByRole('main', { name: 'Avery Brooks' });
      const overallHealth = personProfile.getByRole('region', { name: 'Overall Health summary' });
      const notesDock = personProfile.locator('.person-profile__notes-dock-button');
      assert.equal(await notesDock.count(), 1);
      for (const tabName of ['Rhythms', 'Connections', 'Prayer']) {
        const tab = personProfile.getByRole('tab', { name: tabName });
        if (await tab.count()) {
          await tab.click();
          assert.equal(await personProfile.locator('.person-profile__notes-dock-button').count(), 1,
            `One person-level Notes dock should remain across ${tabName}.`);
        }
      }
      await personProfile.getByRole('tab', { name: 'Rhythms' }).click();
      assert.equal(await overallHealth.getByRole('button', {
        name: 'Show Overall Health component scores breakdown'
      }).count(), 1);
      const areaDisclosure = overallHealth.locator('.health-score-breakdown__measure-toggle');
      assert.equal(await areaDisclosure.getAttribute('aria-label'), 'Show Overall Health component scores breakdown');
      assert.equal(await areaDisclosure.getAttribute('aria-expanded'), 'false');
      for (const textSize of ['small', 'medium', 'large'] as const) {
        await profilePage.evaluate(size => {
          document.documentElement.dataset.mobileTextSize = size === 'small'
            ? 'normal'
            : size === 'medium' ? 'large' : 'larger';
          document.documentElement.dataset.mobileTextSizeLevel = size === 'large' ? 'larger' : size;
        }, textSize);
        for (const width of [320, 375, 390, 430]) {
          await profilePage.setViewportSize({ width, height: 844 });
          const collapsed = await overallHealth.evaluate(card => {
            const header = card.querySelector<HTMLElement>('.health-score-breakdown__header');
            const title = header?.querySelector<HTMLElement>('.health-score-breakdown__title');
            const score = header?.querySelector<HTMLElement>(':scope > span');
            const toggle = header?.querySelector<HTMLElement>('.health-score-breakdown__measure-toggle');
            const panel = card.querySelector<HTMLElement>('.person-health-component-disclosure');
            if (!header || !title || !score || !toggle || !panel) {
              throw new Error('Overall Health needs its title, score, disclosure, and collapsed panel.');
            }
            const titleBounds = title.getBoundingClientRect();
            const scoreBounds = score.getBoundingClientRect();
            const cardBounds = card.getBoundingClientRect();
            return {
              documentWidth: document.documentElement.scrollWidth,
              viewportWidth: document.documentElement.clientWidth,
              cardHeight: cardBounds.height,
              titleWidth: title.clientWidth,
              titleScrollWidth: title.scrollWidth,
              titleRight: titleBounds.right,
              scoreLeft: scoreBounds.left,
              toggleVisible: toggle.getBoundingClientRect().width > 0,
              panelHidden: panel.hidden,
              titleText: title.querySelector('h3')?.textContent?.trim()
                ?? title.textContent?.trim()
                ?? '',
              chevronBesideTitle: (() => {
                const heading = title.querySelector<HTMLElement>('h3');
                const chevron = title.querySelector<HTMLElement>('.health-score-breakdown__measure-toggle');
                if (!heading || !chevron) return false;
                const headingBounds = heading.getBoundingClientRect();
                const chevronBounds = chevron.getBoundingClientRect();
                return chevronBounds.left >= headingBounds.left
                  && chevronBounds.right <= headingBounds.right + 1
                  && chevronBounds.top < headingBounds.bottom
                  && chevronBounds.bottom > headingBounds.top;
              })()
            };
          });
          assert.equal(collapsed.documentWidth, width,
            `Person Overall Health must not overflow at ${width}px / ${textSize} text.`);
          assert.equal(collapsed.viewportWidth, width);
          assert.ok(collapsed.titleWidth > 0);
          assert.ok(collapsed.titleScrollWidth <= collapsed.titleWidth,
            `Overall Health heading must wrap without overflow at ${width}px / ${textSize} text.`);
          assert.equal(collapsed.titleText, 'Health');
          assert.equal(collapsed.chevronBesideTitle, true,
            `Health heading and chevron must stay together at ${width}px / ${textSize} text.`);
          assert.ok(collapsed.titleRight <= collapsed.scoreLeft + 1,
            `Overall Health heading and score must not overlap at ${width}px / ${textSize} text.`);
          assert.equal(collapsed.toggleVisible, true);
          assert.equal(collapsed.panelHidden, true,
            `Overall Health component scores must start collapsed at ${width}px / ${textSize} text.`);

          await areaDisclosure.click();
          assert.equal(await areaDisclosure.getAttribute('aria-expanded'), 'true');
          assert.equal(await areaDisclosure.getAttribute('aria-label'), 'Hide Overall Health component scores breakdown');
          const expanded = await overallHealth.evaluate(card => {
            const panel = card.querySelector<HTMLElement>('.person-health-component-disclosure');
            const group = panel?.querySelector<HTMLElement>('[aria-label="Health by area"]');
            const items = Array.from(panel?.querySelectorAll<HTMLElement>('.person-health-component-score') ?? []);
            if (!panel || !group || items.length !== 3) {
              throw new Error('Expanded Overall Health must show all three area score columns.');
            }
            const cardBounds = card.getBoundingClientRect();
            const groupBounds = group.getBoundingClientRect();
            const itemLayouts = items.map(item => {
              const badge = item.querySelector<HTMLElement>('.person-health-component-score__badge');
              const label = item.querySelector<HTMLElement>('.person-health-component-score__label');
              if (!badge || !label) throw new Error('An expanded Person Health item is missing its label or score.');
              const badgeBounds = badge.getBoundingClientRect();
              const labelBounds = label.getBoundingClientRect();
              const itemBounds = item.getBoundingClientRect();
              const labelStyle = getComputedStyle(label);
              const labelText = label.textContent?.trim() ?? '';
              const textRange = document.createRange();
              textRange.selectNodeContents(label);
              const textLineTops = new Set(
                [...textRange.getClientRects()].map(rect => Math.round(rect.top))
              );
              const stacked = getComputedStyle(group).gridTemplateColumns
                .trim()
                .split(/\s+/)
                .length === 1;
              const labelFits = label.clientWidth > 0
                && label.scrollWidth <= label.clientWidth + 1
                && labelStyle.whiteSpace === 'nowrap'
                && labelStyle.wordBreak === 'normal'
                && labelStyle.overflowWrap === 'normal'
                && textLineTops.size === 1
                && labelText.length > 0;
              return {
                text: labelText,
                stacked,
                labelWidth: label.clientWidth,
                labelScrollWidth: label.scrollWidth,
                whiteSpace: labelStyle.whiteSpace,
                wordBreak: labelStyle.wordBreak,
                overflowWrap: labelStyle.overflowWrap,
                textLineCount: textLineTops.size,
                fits: labelFits && (stacked
                  ? labelBounds.left >= itemBounds.left
                  && badgeBounds.right <= itemBounds.right + 1
                  && labelBounds.right < badgeBounds.left
                  && Math.abs(labelBounds.top + labelBounds.height / 2
                    - (badgeBounds.top + badgeBounds.height / 2)) <= 1
                  : labelBounds.top >= badgeBounds.bottom && labelBounds.bottom <= itemBounds.bottom + 1)
              };
            });
            const labelsFit = itemLayouts.every(item => item.fits);
            return {
              hidden: panel.hidden,
              cardHeight: cardBounds.height,
              groupFits: groupBounds.left >= cardBounds.left && groupBounds.right <= cardBounds.right,
              labelsFit,
              itemLayouts,
              connectionsText: items.find(item =>
                item.querySelector('.person-health-component-score__label')?.textContent?.trim() === 'Connections'
              )?.querySelector('.person-health-component-score__label')?.textContent?.trim(),
              documentWidth: document.documentElement.scrollWidth
            };
          });
          assert.equal(expanded.hidden, false);
          assert.ok(expanded.cardHeight > collapsed.cardHeight,
            `Expanding Overall Health must reveal its breakdown at ${width}px / ${textSize} text.`);
          assert.equal(expanded.groupFits, true);
          assert.equal(expanded.labelsFit, true,
            `Every Person Health label must fit without breaking at ${width}px / ${textSize}: ${JSON.stringify(expanded.itemLayouts)}`);
          assert.equal(expanded.connectionsText, 'Connections');
          assert.equal(expanded.documentWidth, width);

          await areaDisclosure.click();
          assert.equal(await areaDisclosure.getAttribute('aria-expanded'), 'false');
          assert.equal(await areaDisclosure.getAttribute('aria-label'), 'Show Overall Health component scores breakdown');
          const recollapsed = await overallHealth.evaluate(card => ({
            hidden: card.querySelector<HTMLElement>('.person-health-component-disclosure')?.hidden,
            cardHeight: card.getBoundingClientRect().height
          }));
          assert.equal(recollapsed.hidden, true);
          assert.ok(Math.abs(recollapsed.cardHeight - collapsed.cardHeight) <= 1,
            `Collapsed Overall Health should leave no reserved panel space at ${width}px / ${textSize} text.`);
        }
      }
      const personRhythmsPanel = personProfile.getByRole('tabpanel', { name: 'Rhythms' });
      assert.equal(await personProfile.getByRole('button', { name: /Show tended|Hide tended/ }).count(), 0);
      await personRhythmsPanel.evaluate(panel => {
        const item = document.createElement('div');
        item.className = 'tended-rhythm-done-row__item';
        const row = document.createElement('button');
        row.type = 'button';
        row.className = 'tended-rhythm-done-row';
        row.setAttribute('aria-expanded', 'false');
        row.setAttribute('aria-label', 'Synthetic long-titled Rhythm, Tended 10:15 am');
        const check = document.createElement('span');
        check.className = 'tended-rhythm-done-row__check';
        check.setAttribute('aria-hidden', 'true');
        check.textContent = '✓';
        const title = document.createElement('span');
        title.className = 'tended-rhythm-done-row__title';
        title.textContent = 'Avery and Morgan plan a thoughtful afternoon together beyond the usual routine with a deliberately long synthetic title for responsive wrapping';
        const time = document.createElement('time');
        time.className = 'tended-rhythm-done-row__time';
        time.dateTime = '2026-10-29T10:15:00';
        time.textContent = 'Tended 10:15 am';
        row.append(check, title, time);
        item.append(row);
        panel.append(item);
      });
      const syntheticTendedRow = personRhythmsPanel.locator('.tended-rhythm-done-row').last();
      for (const textSize of ['small', 'medium', 'large'] as const) {
        await profilePage.evaluate(size => {
          document.documentElement.dataset.mobileTextSize = size === 'small'
            ? 'normal'
            : size === 'medium' ? 'large' : 'larger';
          document.documentElement.dataset.mobileTextSizeLevel = size === 'large' ? 'larger' : size;
        }, textSize);
        for (const width of [375, 390, 430]) {
          await profilePage.setViewportSize({ width, height: 844 });
          const rowLayout = await syntheticTendedRow.evaluate(row => {
            const title = row.querySelector<HTMLElement>('.tended-rhythm-done-row__title');
            const time = row.querySelector<HTMLElement>('.tended-rhythm-done-row__time');
            const check = row.querySelector<HTMLElement>('.tended-rhythm-done-row__check');
            if (!title || !time || !check) throw new Error('Compact tended rows need their title, time, and check.');
            const rowBounds = row.getBoundingClientRect();
            const titleBounds = title.getBoundingClientRect();
            const timeBounds = time.getBoundingClientRect();
            const checkBounds = check.getBoundingClientRect();
            return {
              documentWidth: document.documentElement.scrollWidth,
              viewportWidth: document.documentElement.clientWidth,
              rowWidth: row.clientWidth,
              rowScrollWidth: row.scrollWidth,
              rowHeight: rowBounds.height,
              titleWidth: title.clientWidth,
              titleScrollWidth: title.scrollWidth,
              titleHeight: titleBounds.height,
              titleLineHeight: Number.parseFloat(getComputedStyle(title).lineHeight),
              titleRight: titleBounds.right,
              titleWhiteSpace: getComputedStyle(title).whiteSpace,
              timeLeft: timeBounds.left,
              timeRight: timeBounds.right,
              checkBottom: checkBounds.bottom,
              rowBottom: rowBounds.bottom
            };
          });
          assert.equal(rowLayout.documentWidth, width,
            `Person compact Rhythm rows must not create page overflow at ${width}px / ${textSize} text.`);
          assert.equal(rowLayout.viewportWidth, width);
          assert.ok(rowLayout.rowWidth > 0 && rowLayout.rowScrollWidth <= rowLayout.rowWidth + 1);
          assert.ok(rowLayout.titleWidth > 0 && rowLayout.titleScrollWidth <= rowLayout.titleWidth + 1,
            `Long compact-row titles must wrap without clipping at ${width}px / ${textSize} text.`);
          assert.ok(rowLayout.titleHeight > rowLayout.titleLineHeight,
            `Long compact-row titles should wrap onto multiple lines at ${width}px / ${textSize} text.`);
          assert.equal(rowLayout.titleWhiteSpace, 'normal');
          assert.ok(rowLayout.titleRight <= rowLayout.timeLeft,
            `Compact-row title and completion time must not overlap at ${width}px / ${textSize} text.`);
          assert.ok(rowLayout.timeRight <= width);
          assert.ok(rowLayout.checkBottom <= rowLayout.rowBottom);
        }
      }
      await personProfile.getByRole('tab', { name: 'Connections' }).click();
      await profilePage.setViewportSize({ width: 375, height: 844 });
      await personProfile.getByRole('button', { name: 'Add connection' }).click();
      const createConnectionDialog = profilePage.getByRole('dialog', { name: 'Log connection' });
      await createConnectionDialog.getByRole('button', { name: 'Save connection' }).click();
      await createConnectionDialog.waitFor({ state: 'detached' });
      await personProfile.getByRole('button', { name: 'Add connection' }).click();
      const describedConnectionDialog = profilePage.getByRole('dialog', { name: 'Log connection' });
      await describedConnectionDialog.getByRole('combobox', { name: 'Connection type: Text' }).click();
      await profilePage.getByRole('listbox', { name: 'Connection type' })
        .getByRole('option', { name: 'Time Together' }).click();
      await describedConnectionDialog.getByLabel('Time (optional)').fill('14:45');
      await describedConnectionDialog.getByLabel('Notes (optional)')
        .fill('Spent time together and talked about a meaningful family event during the long walk.');
      await describedConnectionDialog.getByRole('button', { name: 'Save connection' }).click();
      await describedConnectionDialog.waitFor({ state: 'detached' });
      const compactConnectionRow = personProfile.locator('.friendships-connection-row')
        .filter({ hasText: 'Text' }).last();
      await compactConnectionRow.waitFor();
      await profilePage.mouse.move(0, 0);
      let checkedKeyboardSelect = false;
      let checkedTouchSelect = false;
      for (const textSize of ['small', 'medium', 'large'] as const) {
        await profilePage.evaluate(size => {
          document.documentElement.dataset.mobileTextSize = size === 'small'
            ? 'normal'
            : size === 'medium' ? 'large' : 'larger';
          document.documentElement.dataset.mobileTextSizeLevel = size === 'large' ? 'larger' : size;
        }, textSize);
        for (const viewport of [
          { width: 375, height: 844 },
          { width: 390, height: 844 },
          { width: 430, height: 844 }
        ]) {
          await profilePage.setViewportSize(viewport);
          const rowLayout = await compactConnectionRow.evaluate(row => {
            const title = row.querySelector<HTMLElement>('.friendships-connection-row__title');
            const timestamp = row.querySelector<HTMLElement>('.friendships-connection-row__timestamp');
            const check = row.querySelector<HTMLElement>('.friendships-connection-row__check');
            const source = row.querySelector<HTMLElement>('.friendships-connection-row__source-type');
            if (!title || !timestamp || !check || !source) {
              throw new Error('Connection rows need a title, source, checkmark, and date.');
            }
            const rowBounds = row.getBoundingClientRect();
            const titleBounds = title.getBoundingClientRect();
            const timestampBounds = timestamp.getBoundingClientRect();
            const checkBounds = check.getBoundingClientRect();
            return {
              documentWidth: document.documentElement.scrollWidth,
              rowWidth: row.clientWidth,
              rowScrollWidth: row.scrollWidth,
              titleWidth: title.clientWidth,
              titleScrollWidth: title.scrollWidth,
              titleRight: titleBounds.right,
              timestampLeft: timestampBounds.left,
              timestampRight: timestampBounds.right,
              timestampRightInset: rowBounds.right - timestampBounds.right,
              timestampText: timestamp.textContent?.trim(),
              timestampCount: timestamp.querySelectorAll('time').length,
              timestampWhiteSpace: getComputedStyle(timestamp).whiteSpace,
              source: source.textContent?.trim(),
              checkLeftInset: checkBounds.left - rowBounds.left,
              checkWidth: checkBounds.width,
              checkClass: check.className,
              radius: getComputedStyle(row).borderRadius,
              gridColumns: getComputedStyle(row).gridTemplateColumns,
              background: getComputedStyle(row).backgroundColor
            };
          });
          assert.equal(rowLayout.documentWidth, viewport.width,
            `Connection rows must not create page overflow at ${viewport.width}px / ${textSize} text.`);
          assert.ok(rowLayout.rowWidth > 0 && rowLayout.rowScrollWidth <= rowLayout.rowWidth + 1);
          assert.ok(rowLayout.titleWidth > 0 && rowLayout.titleScrollWidth <= rowLayout.titleWidth + 1);
          assert.ok(rowLayout.titleRight <= rowLayout.timestampLeft,
            `Connection titles must shrink before the timestamp at ${viewport.width}px / ${textSize} text.`);
          assert.ok(rowLayout.timestampRight <= viewport.width);
          assert.ok(Math.abs(rowLayout.timestampRightInset - 15) <= 1,
            'The timestamp should align with the compact row’s shared 14px content inset.');
          assert.ok(Math.abs(rowLayout.checkLeftInset - 15) <= 1,
            'The checkmark should align with the compact row’s shared 14px content inset.');
          assert.equal(rowLayout.checkWidth, 24);
          assert.ok(rowLayout.checkClass.includes('--manual'));
          assert.equal(rowLayout.source, 'Manual');
          assert.equal(rowLayout.timestampCount, 1, 'A missing time should not be invented.');
          assert.equal(rowLayout.timestampText?.includes('10:15'), false);
          assert.equal(rowLayout.timestampWhiteSpace, 'nowrap');
          assert.equal(rowLayout.background, 'rgb(255, 255, 255)');
          assert.equal(rowLayout.radius, '14px');
          assert.equal(rowLayout.gridColumns.split(' ').length, 3);

          const describedRow = personProfile.getByRole('button', {
            name: /^Time Together, Manual connection,/
          });
          const describedLayout = await describedRow.evaluate(row => {
            const title = row.querySelector<HTMLElement>('.friendships-connection-row__title');
            const source = row.querySelector<HTMLElement>('.friendships-connection-row__source-type');
            const timestamp = row.querySelector<HTMLElement>('.friendships-connection-row__timestamp');
            if (!title || !source || !timestamp) {
              throw new Error('Described Connection needs its title, source, and timestamp.');
            }
            const titleBounds = title.getBoundingClientRect();
            const timestampBounds = timestamp.getBoundingClientRect();
            return {
              title: title.textContent?.trim(),
              titleWordBreak: getComputedStyle(title).wordBreak,
              titleOverflowWrap: getComputedStyle(title).overflowWrap,
              source: source.textContent?.trim(),
              timestampText: timestamp.textContent?.trim(),
              titleRight: titleBounds.right,
              timestampLeft: timestampBounds.left,
              notes: row.querySelector('.friendships-connection-row__notes')?.textContent,
              rowWidth: row.clientWidth,
              rowScrollWidth: row.scrollWidth
            };
          });
          assert.equal(describedLayout.title, 'Time Together');
          assert.equal(describedLayout.source, 'Manual');
          assert.equal(describedLayout.titleWordBreak, 'normal');
          assert.equal(describedLayout.titleOverflowWrap, 'anywhere');
          assert.ok(describedLayout.titleRight <= describedLayout.timestampLeft);
          assert.equal(describedLayout.notes, undefined);
          assert.equal(describedLayout.timestampText?.includes('2:45 PM'), false,
            'Compact Connection rows keep full timestamps in details, not the row.');
          assert.ok(describedLayout.rowScrollWidth <= describedLayout.rowWidth + 1);
          const addConnection = personProfile.getByRole('button', { name: 'Add connection' });
          const originalBodyStyles = await profilePage.evaluate(() => ({
            overflow: document.body.style.overflow,
            position: document.body.style.position,
            top: document.body.style.top
          }));
          await addConnection.click();
          const connectionDialog = profilePage.getByRole('dialog', { name: 'Log connection' });
          const typeSelect = connectionDialog.getByRole('combobox', { name: 'Connection type: Text' });
          const pointerFocus = await typeSelect.evaluate(trigger => ({
            active: document.activeElement === trigger,
            focusVisible: trigger.matches(':focus-visible'),
            outlineStyle: getComputedStyle(trigger).outlineStyle,
            borderColor: getComputedStyle(trigger).borderTopColor,
            boxShadow: getComputedStyle(trigger).boxShadow
          }));
          assert.equal(pointerFocus.active, true, 'The Connection type control should remain the dialog initial focus target.');
          assert.equal(pointerFocus.focusVisible, false,
            'Opening Log connection by pointer should not classify its initial focus as keyboard focus.');
          assert.equal(pointerFocus.outlineStyle, 'none');
          assert.equal(pointerFocus.boxShadow, 'none',
            'Pointer focus should retain the normal Connection type border without an outer shadow.');
          const connectionGeometry = await connectionDialog.evaluate(dialog => {
            const form = dialog.querySelector<HTMLElement>('.friendships-connection-form');
            const actions = dialog.querySelector<HTMLElement>('.friendships-connection-form button[type="submit"]');
            if (!form || !actions) throw new Error('The manual connection editor needs a scrollable form and save action.');
            form.scrollTop = form.scrollHeight;
            const formBounds = form.getBoundingClientRect();
            const actionsBounds = actions.getBoundingClientRect();
            const dialogBounds = dialog.getBoundingClientRect();
            return {
              width: dialogBounds.width,
              height: dialogBounds.height,
              top: dialogBounds.top,
              formOverflowY: getComputedStyle(form).overflowY,
              formClientHeight: form.clientHeight,
              formScrollHeight: form.scrollHeight,
              actionTop: actionsBounds.top,
              actionBottom: actionsBounds.bottom,
              formBottom: formBounds.bottom,
              documentWidth: document.documentElement.scrollWidth,
              viewportWidth: document.documentElement.clientWidth,
              bodyOverflow: document.body.style.overflow
            };
          });
          assert.equal(connectionGeometry.width, viewport.width);
          assert.equal(connectionGeometry.height, viewport.height);
          assert.equal(connectionGeometry.top, 0);
          assert.equal(connectionGeometry.formOverflowY, 'auto');
          assert.ok(connectionGeometry.formClientHeight > 0);
          assert.ok(connectionGeometry.actionTop >= 0);
          assert.ok(connectionGeometry.actionBottom <= connectionGeometry.formBottom + 1);
          assert.equal(connectionGeometry.documentWidth, viewport.width);
          assert.equal(connectionGeometry.viewportWidth, viewport.width);
          assert.equal(connectionGeometry.bodyOverflow, 'hidden');
          assert.equal(await connectionDialog.getByRole('button', { name: 'Close connection editor' }).isVisible(), true);
          assert.equal(await connectionDialog.getByRole('button', { name: 'Cancel' }).isVisible(), true);

          if (!checkedKeyboardSelect) {
            await profilePage.keyboard.press('Escape');
            await connectionDialog.waitFor({ state: 'detached' });
            await profilePage.waitForFunction(() => document.activeElement?.getAttribute('aria-label') === 'Add connection'
              || document.activeElement?.textContent?.trim() === 'Add connection');
            await profilePage.keyboard.press('Enter');
            await connectionDialog.waitFor();
            const keyboardFocus = await typeSelect.evaluate(trigger => ({
              active: document.activeElement === trigger,
              focusVisible: trigger.matches(':focus-visible'),
              outlineStyle: getComputedStyle(trigger).outlineStyle,
              borderColor: getComputedStyle(trigger).borderTopColor,
              boxShadow: getComputedStyle(trigger).boxShadow
            }));
            assert.equal(keyboardFocus.active, true);
            assert.equal(keyboardFocus.focusVisible, true,
              'Keyboard opening should retain visible focus on the Connection type control.');
            assert.equal(keyboardFocus.outlineStyle, 'none',
              'Keyboard focus should not use the clipped outer outline.');
            assert.notEqual(keyboardFocus.borderColor, pointerFocus.borderColor,
              'Keyboard focus styling should use the existing field border.');
            assert.ok(keyboardFocus.boxShadow.includes('inset'),
              'Keyboard focus should use a subtle inset indicator that cannot be clipped.');
            await typeSelect.press('Enter');
            await profilePage.keyboard.press('ArrowDown');
            await profilePage.keyboard.press('Enter');
            assert.equal(await connectionDialog.getByRole('combobox', { name: 'Connection type: Call' }).isVisible(), true);
            checkedKeyboardSelect = true;
          }

          await connectionDialog.getByRole('button', { name: 'Close connection editor' }).click();
          await profilePage.waitForFunction(() =>
            document.activeElement?.getAttribute('aria-label') === 'Add connection'
            || document.activeElement?.textContent?.trim() === 'Add connection');
          if (!checkedTouchSelect) {
            const bounds = await addConnection.boundingBox();
            if (!bounds) throw new Error('The Connection type opener must remain visible for touch verification.');
            await profilePage.touchscreen.tap(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
            await connectionDialog.waitFor();
            const touchFocus = await typeSelect.evaluate(trigger => ({
              active: document.activeElement === trigger,
              focusVisible: trigger.matches(':focus-visible'),
              outlineStyle: getComputedStyle(trigger).outlineStyle,
              boxShadow: getComputedStyle(trigger).boxShadow
            }));
            assert.equal(touchFocus.active, true);
            assert.equal(touchFocus.focusVisible, false,
              'Opening Log connection by touch should not show a keyboard focus ring.');
            assert.equal(touchFocus.outlineStyle, 'none');
            assert.equal(touchFocus.boxShadow, 'none');
            await connectionDialog.getByRole('button', { name: 'Close connection editor' }).click();
            await profilePage.waitForFunction(() =>
              document.activeElement?.getAttribute('aria-label') === 'Add connection'
              || document.activeElement?.textContent?.trim() === 'Add connection');
            checkedTouchSelect = true;
          }
          assert.deepEqual(await profilePage.evaluate(() => ({
            overflow: document.body.style.overflow,
            position: document.body.style.position,
            top: document.body.style.top
          })), originalBodyStyles);
        }
      }

      await profilePage.setViewportSize({ width: 375, height: 844 });
      const detailsRow = compactConnectionRow;
      await detailsRow.focus();
      await profilePage.keyboard.press('Tab');
      await profilePage.keyboard.press('Shift+Tab');
      const connectionKeyboardFocus = await detailsRow.evaluate(element => ({
        visible: element.matches(':focus-visible'),
        outlineStyle: getComputedStyle(element).outlineStyle,
        outlineWidth: getComputedStyle(element).outlineWidth
      }));
      assert.equal(connectionKeyboardFocus.visible, true);
      assert.equal(connectionKeyboardFocus.outlineStyle, 'solid');
      assert.equal(connectionKeyboardFocus.outlineWidth, '3px');
      await profilePage.keyboard.press('Enter');
      const connectionDetails = profilePage.getByRole('dialog', { name: 'Connection details' });
      assert.equal(await connectionDetails.getByRole('button', { name: 'Close connection editor' }).isVisible(), true);
      assert.equal(await connectionDetails.getByText('0 / 4,000 characters').isVisible(), true);
      await connectionDetails.getByRole('button', { name: 'Close connection editor' }).click();
      await profilePage.waitForFunction(() => document.activeElement?.classList.contains('friendships-connection-row'));

      await profilePage.setViewportSize({ width: 430, height: 390 });
      await personProfile.getByRole('button', { name: 'Add connection' }).click();
      const landscapeConnectionDialog = profilePage.getByRole('dialog', { name: 'Log connection' });
      const landscapeForm = landscapeConnectionDialog.locator('.friendships-connection-form');
      const landscapeScroll = await landscapeForm.evaluate(form => ({
        clientHeight: form.clientHeight,
        scrollHeight: form.scrollHeight,
        overflowY: getComputedStyle(form).overflowY
      }));
      assert.equal(landscapeScroll.overflowY, 'auto');
      assert.ok(landscapeScroll.scrollHeight > landscapeScroll.clientHeight,
        'The connection editor must scroll in a short landscape viewport.');
      await landscapeForm.evaluate(form => { form.scrollTop = form.scrollHeight; });
      assert.equal(await landscapeConnectionDialog.getByRole('button', { name: 'Save connection' }).isVisible(), true);
      assert.equal(await landscapeConnectionDialog.getByRole('button', { name: 'Cancel' }).isVisible(), true);
      await landscapeConnectionDialog.getByRole('button', { name: 'Cancel' }).click();
      await profilePage.waitForFunction(() =>
        document.activeElement?.getAttribute('aria-label') === 'Add connection'
        || document.activeElement?.textContent?.trim() === 'Add connection');
      assert.deepEqual(profileClassicCssRequests, [], 'Person profile React pages must not request tend.css.');
      await profileContext.close();

      const drawerFixture = createSamplePreviewData();
      const drawerToday = localDateString(new Date());
      const longNotePersonId = 'browser-note-person-long-name';
      drawerFixture.people = [
        ...drawerFixture.people,
        { id: longNotePersonId, displayName: 'Alexandria Longsurname-Person-With-A-Very-Long-Name' }
      ];
      drawerFixture.personNotes = Array.from({ length: 8 }, (_, index) => ({
        id: `browser-drawer-note-${index + 1}`,
        personId: 'sample-person-avery',
        ...(index === 0 ? { sharedWith: ['sample-person-morgan', longNotePersonId] } : {}),
        content: `Synthetic drawer scroll note ${index + 1}. `.repeat(24),
        createdAt: `${drawerToday}T12:00:00.000Z`,
        updatedAt: `${drawerToday}T12:00:00.000Z`
      }));
      const drawerContext = await browser.newContext({
        viewport: { width: 375, height: 844 },
        hasTouch: true
      });
      const drawerAccountId = 'c0000000-0000-4000-8000-000000000003';
      const drawerStorageKey = `${PREVIEW_ACCOUNT_STORAGE_PREFIX}:${drawerAccountId}`;
      await drawerContext.addInitScript(
        ({ key, value, userId }) => {
          const session = { user: { id: userId, email: 'notes-drawer-test@example.test' } };
          window.localStorage.setItem(key, value);
          Object.assign(window, {
            supabase: {
              createClient: () => ({
                auth: {
                  onAuthStateChange(callback: (event: string, value: typeof session) => void) {
                    callback('INITIAL_SESSION', session);
                    return { data: { subscription: { unsubscribe() {} } } };
                  },
                  async signInWithPassword() { return { error: null, data: { session } }; },
                  async resetPasswordForEmail() { return { error: null }; },
                  async updateUser() { return { error: null }; },
                  async signOut() { return { error: null }; }
                }
              })
            }
          });
        },
        {
          key: drawerStorageKey,
          value: JSON.stringify(createPreviewEnvelope(drawerFixture)),
          userId: drawerAccountId
        }
      );
      const drawerPage = await drawerContext.newPage();
      drawerPage.setDefaultTimeout(5_000);
      await drawerPage.route('**/*', route => {
        const origin = new URL(route.request().url()).origin;
        if (origin === baseUrl) return route.continue();
        return route.abort();
      });
      await drawerPage.goto(`${baseUrl}/app-preview.html?identity=dashboard`);
      await drawerPage.getByRole('navigation', { name: 'Tools and navigation' })
        .getByRole('button', { name: 'People' }).click();
      await drawerPage.getByRole('button', { name: 'Open profile for Avery Brooks' }).click();
      const drawerProfile = drawerPage.getByRole('main', { name: 'Avery Brooks' });
      const drawerDock = drawerProfile.getByRole('button', { name: 'Notes (8)' });
      await drawerDock.click();
      const notesDrawer = drawerPage.getByRole('dialog', { name: 'Notes' });
      await notesDrawer.waitFor({ state: 'visible' });
      await notesDrawer.evaluate(async dialog => {
        await Promise.all(dialog.getAnimations().map(animation => animation.finished));
      });
      assert.equal(await notesDrawer.evaluate(dialog => dialog.matches(':modal')), true,
        'The Notes drawer must remain a native modal so the page behind it is inert.');
      await drawerPage.keyboard.press('Tab');
      assert.equal(await notesDrawer.evaluate(dialog => dialog.contains(document.activeElement)), true,
        'Keyboard focus should remain inside the Notes modal.');
      assert.equal(await drawerPage.evaluate(() => {
        const dock = document.querySelector<HTMLButtonElement>('.person-profile__notes-dock-button');
        dock?.focus();
        return document.activeElement === dock;
      }), false, 'The modal must prevent programmatic focus from escaping to the page.');
      await notesDrawer.evaluate(dialog => {
        dialog.querySelector<HTMLButtonElement>('.person-notes-drawer__close')?.focus();
      });
      assert.equal(await notesDrawer.getByRole('button', { name: /Open note updated/ }).count(), 8);
      const notesScrollRegion = notesDrawer.locator('.person-notes-drawer__scroll-region');
      const notesScrollMetrics = await notesScrollRegion.evaluate(region => ({
        clientHeight: region.clientHeight,
        scrollHeight: region.scrollHeight,
        overflowY: getComputedStyle(region).overflowY
      }));
      assert.equal(notesScrollMetrics.overflowY, 'auto');
      assert.ok(notesScrollMetrics.scrollHeight > notesScrollMetrics.clientHeight,
        'The Notes list should scroll independently when it contains many notes.');
      const pencil = notesDrawer.getByRole('button', { name: /Edit note updated/ }).first();
      const pencilBounds = await pencil.boundingBox();
      assert.equal(pencilBounds?.width, 44);
      assert.equal(pencilBounds?.height, 44);
      await pencil.focus();
      await drawerPage.keyboard.press('Tab');
      await drawerPage.keyboard.press('Shift+Tab');
      const pencilFocus = await pencil.evaluate(button => ({
        visible: button.matches(':focus-visible'),
        outlineStyle: getComputedStyle(button).outlineStyle,
        outlineWidth: getComputedStyle(button).outlineWidth
      }));
      assert.deepEqual(pencilFocus, {
        visible: true,
        outlineStyle: 'solid',
        outlineWidth: '3px'
      });
      const scrollBounds = await notesScrollRegion.boundingBox();
      if (!scrollBounds) throw new Error('The Notes list needs a visible scroll region.');
      await drawerPage.mouse.move(scrollBounds.x + scrollBounds.width / 2, scrollBounds.y + scrollBounds.height / 2);
      await drawerPage.mouse.wheel(0, 240);
      await drawerPage.waitForFunction(() => {
        const region = document.querySelector<HTMLElement>('.person-notes-drawer__scroll-region');
        return region !== null && region.scrollTop > 0;
      });
      assert.equal(await notesDrawer.isVisible(), true,
        'Scrolling note rows must not dismiss the drawer.');
      await notesDrawer.getByRole('button', { name: /Add note/ }).click();
      const noteEditor = drawerPage.getByRole('dialog', { name: 'Add note for Avery Brooks' });
      await noteEditor.waitFor({ state: 'visible' });
      await noteEditor.getByRole('button', { name: 'Cancel' }).click();
      await notesDrawer.waitFor({ state: 'visible' });
      await notesDrawer.evaluate(async dialog => {
        await Promise.all(dialog.getAnimations().map(animation => animation.finished));
      });
      await notesDrawer.getByRole('button', { name: 'Collapse notes drawer' }).click();
      await notesDrawer.waitFor({ state: 'hidden' });
      await drawerDock.click();
      await notesDrawer.waitFor({ state: 'visible' });
      await notesDrawer.evaluate(async dialog => {
        await Promise.all(dialog.getAnimations().map(animation => animation.finished));
      });
      const dragBounds = await notesDrawer.locator('.person-notes-drawer__drag-region').boundingBox();
      if (!dragBounds) throw new Error('The Notes drawer needs a visible handle/header drag region.');
      await drawerPage.mouse.move(dragBounds.x + dragBounds.width / 2, dragBounds.y + 8);
      await drawerPage.mouse.down();
      await drawerPage.mouse.move(dragBounds.x + dragBounds.width / 2, dragBounds.y + 100, { steps: 4 });
      await drawerPage.mouse.up();
      await notesDrawer.waitFor({ state: 'hidden' });
      for (const safeAreaBottom of ['0px', '24px'] as const) {
        await drawerPage.evaluate(value => {
          document.documentElement.style.setProperty('--tend-mobile-safe-area-bottom', value);
        }, safeAreaBottom);
        for (const tabName of ['Rhythms', 'Connections', 'Prayer'] as const) {
          await drawerProfile.getByRole('tab', { name: tabName }).click();
          for (const textSize of ['small', 'medium', 'large'] as const) {
            await drawerPage.evaluate(size => {
              document.documentElement.dataset.mobileTextSize = size === 'small'
                ? 'normal'
                : size === 'medium' ? 'large' : 'larger';
              document.documentElement.dataset.mobileTextSizeLevel = size === 'large' ? 'larger' : size;
            }, textSize);
            for (const width of [375, 390, 430]) {
              await drawerPage.setViewportSize({ width, height: 844 });
              const dockLayout = await drawerDock.evaluate(button => {
                const dock = button.getBoundingClientRect();
                const navigationElement = document.querySelector<HTMLElement>('.sticky-nav');
                const navigation = navigationElement?.getBoundingClientRect();
                const dockStyle = getComputedStyle(button);
                return {
                  documentWidth: document.documentElement.scrollWidth,
                  viewportWidth: document.documentElement.clientWidth,
                  dockLeft: dock.left,
                  dockRight: dock.right,
                  dockBottom: dock.bottom,
                  dockBackground: dockStyle.backgroundColor,
                  dockLabel: button.querySelector('.person-profile__notes-dock-label span')?.textContent?.trim() ?? null,
                  dockColor: dockStyle.color,
                  dockTopRadius: dockStyle.borderTopLeftRadius,
                  dockBottomBorderWidth: dockStyle.borderBottomWidth,
                  dockBorderColor: dockStyle.borderTopColor,
                  navigationTop: navigation?.top ?? null,
                  navigationBorderColor: navigationElement
                    ? getComputedStyle(navigationElement).borderTopColor
                    : null,
                  pageBackground: getComputedStyle(document.body).backgroundColor,
                  buttonVisible: dock.width > 0 && dock.height > 0
                };
              });
              assert.equal(dockLayout.documentWidth, width,
                `The Notes dock must not cause horizontal overflow at ${width}px / ${textSize} text.`);
              assert.equal(dockLayout.viewportWidth, width);
              assert.equal(dockLayout.buttonVisible, true);
              assert.equal(dockLayout.dockLabel, 'Notes');
              assert.equal(dockLayout.dockColor, 'rgb(94, 107, 99)');
              assert.notEqual(dockLayout.navigationTop, null);
              assert.equal(dockLayout.dockLeft, 0,
                `The mobile Notes dock must be edge-to-edge at ${width}px / ${textSize} text.`);
              assert.equal(dockLayout.dockRight, width);
              assert.ok(Math.abs(dockLayout.dockBottom - dockLayout.navigationTop!) <= 0.5,
                `The Notes dock must meet navigation with no gap at ${width}px / ${textSize} text (dock bottom ${dockLayout.dockBottom}, nav top ${dockLayout.navigationTop}).`);
              assert.equal(dockLayout.dockBackground, dockLayout.pageBackground);
              assert.equal(dockLayout.dockTopRadius, '16px');
              assert.equal(dockLayout.dockBottomBorderWidth, '0px');
              assert.equal(dockLayout.dockBorderColor, dockLayout.navigationBorderColor);
              await drawerDock.click();
              await notesDrawer.waitFor({ state: 'visible' });
              await notesDrawer.evaluate(async dialog => {
                await Promise.all(dialog.getAnimations().map(animation => animation.finished));
              });
              const drawerLayout = await notesDrawer.locator('.person-notes-drawer__surface').evaluate(surface => {
                const bounds = surface.getBoundingClientRect();
                const navigation = document.querySelector<HTMLElement>('.sticky-nav')?.getBoundingClientRect();
                const header = surface.querySelector<HTMLElement>('.person-notes-drawer__header');
                const scrollRegion = surface.querySelector<HTMLElement>('.person-notes-drawer__scroll-region');
                const note = surface.querySelector<HTMLElement>('.person-notes-row');
                return {
                  top: bounds.top,
                  bottom: bounds.bottom,
                  navigationTop: navigation?.top ?? null,
                  surfaceBackground: getComputedStyle(surface).backgroundColor,
                  headerBackground: header ? getComputedStyle(header).backgroundColor : null,
                  bodyBackground: scrollRegion ? getComputedStyle(scrollRegion).backgroundColor : null,
                  pageBackground: getComputedStyle(document.body).backgroundColor,
                  backdropBackground: getComputedStyle(surface.closest('dialog')!, '::backdrop').backgroundColor,
                  sheetShadow: getComputedStyle(surface).boxShadow,
                  headerTitleColor: header
                    ? getComputedStyle(header.querySelector('h2')!).color
                    : null,
                  headerTitleWeight: header
                    ? getComputedStyle(header.querySelector('h2')!).fontWeight
                    : null,
                  closeControlWidth: header
                    ? header.querySelector<HTMLElement>('.person-notes-drawer__close')?.getBoundingClientRect().width
                    : null,
                  noteBackground: note ? getComputedStyle(note).backgroundColor : null,
                  noteBorderColor: note ? getComputedStyle(note).borderTopColor : null,
                  noteRadius: note ? getComputedStyle(note).borderRadius : null,
                  notePadding: note ? getComputedStyle(note).padding : null,
                  noteShadow: note ? getComputedStyle(note).boxShadow : null,
                  noteBadgeNames: note
                    ? Array.from(note.querySelectorAll<HTMLElement>('.person-notes-row__people [role="img"]'))
                        .map(badge => badge.getAttribute('aria-label'))
                    : [],
                  noteDateBackground: note
                    ? getComputedStyle(note.querySelector('.person-notes-row__date')!).backgroundColor
                    : null
                };
              });
              assert.ok(drawerLayout.top >= 0);
              assert.notEqual(drawerLayout.navigationTop, null);
              assert.ok(Math.abs(drawerLayout.bottom - drawerLayout.navigationTop!) <= 0.5,
                `The Notes drawer must meet navigation without covering it at ${width}px / ${textSize} text.`);
              assert.equal(drawerLayout.surfaceBackground, drawerLayout.pageBackground);
              assert.equal(drawerLayout.headerBackground, drawerLayout.pageBackground);
              assert.equal(drawerLayout.bodyBackground, drawerLayout.pageBackground);
              assert.equal(drawerLayout.backdropBackground, 'rgba(247, 249, 247, 0.45)');
              assert.equal((drawerLayout.sheetShadow?.match(/rgba\(/g) ?? []).length, 1,
                'The sheet should have one soft upward shadow rather than stacked shadows.');
              assert.equal(drawerLayout.headerTitleColor, 'rgb(32, 39, 35)');
              assert.equal(drawerLayout.headerTitleWeight, '600');
              assert.equal(drawerLayout.closeControlWidth, 44);
              assert.equal(drawerLayout.noteBackground, 'rgb(255, 255, 255)');
              assert.equal(drawerLayout.noteBorderColor, 'rgb(220, 228, 222)');
              assert.equal(drawerLayout.noteRadius, '15px');
              assert.equal(drawerLayout.notePadding, '11px 14px');
              assert.equal(drawerLayout.noteShadow, 'none');
              assert.equal(drawerLayout.noteDateBackground, 'rgba(0, 0, 0, 0)');
              if (width === 375 && textSize === 'small' && safeAreaBottom === '0px') {
                assert.deepEqual(drawerLayout.noteBadgeNames, [
                  'Morgan Reed',
                  'Alexandria Longsurname-Person-With-A-Very-Long-Name'
                ]);
              }
              await notesDrawer.getByRole('button', { name: 'Close notes' }).click();
              await notesDrawer.waitFor({ state: 'hidden' });
            }
          }
        }
      }
      const lastPanelVisibility = await drawerProfile.locator('[role="tabpanel"]:not([hidden])')
        .evaluate(panel => {
          window.scrollTo(0, document.documentElement.scrollHeight);
          const panelBottom = panel.getBoundingClientRect().bottom;
          const dockTop = document.querySelector<HTMLElement>('.person-profile__notes-dock-button')
            ?.getBoundingClientRect().top;
          return { panelBottom, dockTop };
        });
      assert.notEqual(lastPanelVisibility.dockTop, undefined);
      assert.ok(lastPanelVisibility.panelBottom <= lastPanelVisibility.dockTop!,
        'The last person-page panel must remain reachable above the fixed Notes dock.');
      await drawerPage.evaluate(() => window.scrollTo(0, 0));
      await drawerPage.evaluate(() => {
        document.documentElement.style.removeProperty('--tend-mobile-safe-area-bottom');
        delete document.documentElement.dataset.mobileTextSize;
        delete document.documentElement.dataset.mobileTextSizeLevel;
      });
      await drawerPage.setViewportSize({ width: 1280, height: 900 });
      const desktopDockLayout = await drawerDock.evaluate(button => {
        const dock = button.getBoundingClientRect();
        const content = button.closest('.person-profile__content')?.getBoundingClientRect();
        return {
          left: dock.left,
          right: dock.right,
          contentLeft: content?.left ?? null,
          contentRight: content?.right ?? null
        };
      });
      assert.notEqual(desktopDockLayout.contentLeft, null);
      assert.notEqual(desktopDockLayout.contentRight, null);
      assert.ok(Math.abs(desktopDockLayout.left - desktopDockLayout.contentLeft!) <= 1);
      assert.ok(Math.abs(desktopDockLayout.right - desktopDockLayout.contentRight!) <= 1,
        'The desktop Notes dock should align to the person-page content width.');
      await drawerDock.click();
      await notesDrawer.waitFor({ state: 'visible' });
      await notesDrawer.evaluate(async dialog => {
        await Promise.all(dialog.getAnimations().map(animation => animation.finished));
      });
      const desktopDrawerLayout = await notesDrawer.locator('.person-notes-drawer__surface').evaluate(surface => {
        const bounds = surface.getBoundingClientRect();
        const navigation = document.querySelector<HTMLElement>('.sticky-nav')?.getBoundingClientRect();
        return { top: bounds.top, bottom: bounds.bottom, navigationBottom: navigation?.bottom ?? null };
      });
      assert.ok(desktopDrawerLayout.top >= 0);
      assert.ok(desktopDrawerLayout.bottom <= 900);
      assert.notEqual(desktopDrawerLayout.navigationBottom, null);
      assert.ok(desktopDrawerLayout.top >= desktopDrawerLayout.navigationBottom!);
      await notesDrawer.getByRole('button', { name: 'Close notes' }).click();
      await notesDrawer.waitFor({ state: 'hidden' });
      await drawerContext.close();

      const prayerFixture = createSamplePreviewData();
      prayerFixture.peopleGroups = prayerFixture.peopleGroups.map(group => ({
        ...group,
        memberIds: group.id === 'friends' ? [] : group.memberIds
      }));
      const prayerToday = localDateString(new Date());
      const prayerNow = new Date().toISOString();
      const prayerCreatedAt = new Date(Date.parse(prayerNow) - 60 * 86_400_000).toISOString();
      const prayerTitle = 'Avery and Morgan are holding a thoughtful synthetic prayer request for a meaningful season';
      const prayerDetails = Array.from({ length: 20 }, (_, index) =>
        `Synthetic prayer context ${index + 1} explains the request with enough detail to test responsive wrapping, dialog scrolling, and preservation of the complete text.`
      ).join(' ');
      prayerFixture.savedRhythms = [{
        id: 'sample-pray-together',
        title: 'Pray together',
        description: 'A synthetic saved Rhythm for the authenticated profile layout.',
        cadence: 'Daily',
        timeLabel: 'Morning',
        personIds: ['sample-person-avery'],
        categoryIds: ['faith']
      }];
      prayerFixture.prayerRequests = [{
        id: 'browser-prayer-request',
        personId: 'sample-person-avery',
        sharedWith: ['sample-person-morgan'],
        title: prayerTitle,
        details: prayerDetails,
        status: 'active',
        createdAt: prayerCreatedAt,
        updatedAt: prayerNow,
        prayerLogs: [
          { id: 'browser-prayer-today', prayedAt: prayerNow },
          { id: 'browser-prayer-older', prayedAt: new Date(Date.parse(prayerNow) - 45 * 86_400_000).toISOString() },
          { id: 'browser-prayer-undated' }
        ],
        schedule: {
          frequency: 'custom',
          unit: 'weeks',
          interval: 2,
          weekdays: [1, 3, 5],
          startDate: '2026-01-05',
          endDate: '2026-12-31'
        },
        timeOfDay: 'anytime'
      }];
      const prayerEnvelope = createPreviewEnvelope(prayerFixture);
      const prayerValidation = parsePreviewBackup(JSON.stringify(prayerEnvelope), prayerToday);
      if (!prayerValidation.valid) {
        throw new Error(`Synthetic Prayer card fixture is invalid: ${prayerValidation.message}`);
      }
      const prayerStorageKey = `${PREVIEW_ACCOUNT_STORAGE_PREFIX}:c0000000-0000-4000-8000-000000000004`;
      const prayerContext = await browser.newContext({ viewport: { width: 375, height: 844 } });
      await prayerContext.addInitScript(({ key, value }) => {
        const session = {
          user: {
            id: 'c0000000-0000-4000-8000-000000000004',
            email: 'browser-test@example.test'
          }
        };
        Object.assign(window, {
          supabase: {
            createClient: () => ({
              auth: {
                onAuthStateChange(callback: (event: string, value: typeof session) => void) {
                  callback('INITIAL_SESSION', session);
                  return { data: { subscription: { unsubscribe() {} } } };
                },
                async signInWithPassword() { return { error: null, data: { session } }; },
                async resetPasswordForEmail() { return { error: null }; },
                async updateUser() { return { error: null }; },
                async signOut() { return { error: null }; }
              }
            })
          }
        });
        window.localStorage.setItem(key, value);
      }, {
        key: prayerStorageKey,
        value: JSON.stringify(prayerEnvelope)
      });
      const prayerPage = await prayerContext.newPage();
      const prayerClassicRequests: string[] = [];
      await prayerPage.route('**/tend.css', async route => {
        prayerClassicRequests.push(route.request().url());
        await route.abort();
      });
      await prayerPage.route('https://cdn.jsdelivr.net/**', route => route.abort());
      await prayerPage.route('https://fonts.googleapis.com/**', route => route.abort());
      await prayerPage.route('https://fonts.gstatic.com/**', route => route.abort());
      await prayerPage.goto(`${baseUrl}/app-preview.html?identity=dashboard`);
      const prayerNavigation = prayerPage.getByRole('navigation', { name: 'Tools and navigation' });
      await prayerNavigation.waitFor();
      const todayPrayer = prayerPage.getByRole('region', { name: 'Pray' });
      await prayerPage.getByRole('button', { name: 'Pray for 1 request' }).waitFor();
      assert.equal(await todayPrayer.locator('.prayer-entry-count').textContent(), '1');
      assert.equal(await todayPrayer.locator('.prayer-entry-empty').count(), 0);

      for (const textSize of ['small', 'medium', 'large'] as const) {
        await setPreviewTextSize(prayerPage, textSize);
        for (const viewportWidth of [375, 390, 430] as const) {
          await prayerPage.setViewportSize({ width: viewportWidth, height: 844 });
          await todayPrayer.getByRole('button', { name: 'Customize' }).click();
          const selection = prayerPage.getByRole('dialog', { name: 'Prayer selection' });
          await selection.waitFor({ state: 'visible' });
          await prayerPage.mouse.move(0, 0);
          const layout = await selection.evaluate(dialog => {
            const body = dialog.querySelector<HTMLElement>('[data-prayer-selection-body]');
            const picker = dialog.querySelector<HTMLElement>('.rhythm-association-picker');
            const groups = dialog.querySelector<HTMLElement>('.rhythm-association-picker__groups');
            const peopleGrid = dialog.querySelector<HTMLElement>('.rhythm-association-picker__option-grid');
            const person = dialog.querySelector<HTMLElement>('.rhythm-association-picker__option');
            const timeframe = dialog.querySelector<HTMLElement>('.prayer-timeframe-picker__trigger');
            if (!body || !picker || !groups || !peopleGrid || !person || !timeframe) {
              throw new Error('Today Prayer must render its shared People picker and styled timeframe controls.');
            }
            const rect = dialog.getBoundingClientRect();
            return {
              viewportWidth: document.documentElement.clientWidth,
              documentWidth: document.documentElement.scrollWidth,
              dialog: { left: rect.left, right: rect.right, width: rect.width },
              bodyOverflow: getComputedStyle(body).overflowY,
              pickerDisplay: getComputedStyle(picker).display,
              groupsDisplay: getComputedStyle(groups).display,
              peopleGridDisplay: getComputedStyle(peopleGrid).display,
              peopleGridColumns: getComputedStyle(peopleGrid).gridTemplateColumns,
              personBorderStyle: getComputedStyle(person).borderTopStyle,
              timeframeBorderStyle: getComputedStyle(timeframe).borderTopStyle,
              pickerScrollWidth: picker.scrollWidth,
              pickerClientWidth: picker.clientWidth,
              selectedPeople: dialog.querySelectorAll(
                '.rhythm-association-picker__option[aria-pressed="true"]'
              ).length,
              selectedRow: (() => {
                const row = dialog.querySelector<HTMLElement>(
                  '.rhythm-association-picker__option[aria-pressed="true"]'
                );
                const badge = row?.querySelector<HTMLElement>('.person-badge-visual');
                const avatar = row?.querySelector<HTMLElement>('.person-badge-avatar');
                const indicator = row?.querySelector<HTMLElement>('.rhythm-association-picker__selection-indicator');
                if (!row || !badge || !avatar || !indicator) {
                  throw new Error('Prayer-selected people need themed badges and a selection indicator.');
                }
                return {
                  border: getComputedStyle(row).borderTopColor,
                  background: getComputedStyle(row).backgroundColor,
                  color: getComputedStyle(row).color,
                  badgeClass: badge.className,
                  badgeColor: getComputedStyle(badge).color,
                  avatarBackground: getComputedStyle(avatar).backgroundColor,
                  indicatorColor: getComputedStyle(indicator).color,
                  indicatorBackground: getComputedStyle(indicator).backgroundColor
                };
              })(),
              selectedGroup: (() => {
                const group = dialog.querySelector<HTMLElement>(
                  '.rhythm-association-picker__group[data-selected="true"] .rhythm-association-picker__group-badge'
                );
                if (!group) throw new Error('The saved selected Prayer category is missing.');
                return {
                  border: getComputedStyle(group).borderTopColor,
                  background: getComputedStyle(group).backgroundColor,
                  color: getComputedStyle(group).color,
                  indicator: getComputedStyle(group, '::after').content
                };
              })(),
              disabledGroup: (() => {
                const group = dialog.querySelector<HTMLElement>(
                  '.rhythm-association-picker__group:disabled .rhythm-association-picker__group-badge'
                );
                if (!group) throw new Error('The empty Prayer category should remain disabled.');
                return {
                  background: getComputedStyle(group).backgroundColor,
                  color: getComputedStyle(group).color
                };
              })(),
              primaryAction: (() => {
                const button = dialog.querySelector<HTMLElement>('[data-prayer-selection-start]');
                if (!button) throw new Error('The Prayer primary action is missing.');
                const bounds = button.getBoundingClientRect();
                return {
                  background: getComputedStyle(button).backgroundColor,
                  color: getComputedStyle(button).color,
                  bounds: { left: bounds.left, top: bounds.top, width: bounds.width, height: bounds.height }
                };
              })(),
              prayerFooter: (() => {
                const actions = dialog.querySelector<HTMLElement>('.rhythm-association-picker__actions');
                const cancel = dialog.querySelector<HTMLElement>('.prayer-selection-cancel');
                const pray = dialog.querySelector<HTMLElement>('.prayer-selection-pray');
                const count = dialog.querySelector<HTMLElement>('.rhythm-association-picker__status');
                    const countBadge = count?.querySelector<HTMLElement>('.prayer-selection-count');
                    if (!actions || !cancel || !pray || !count || !countBadge) {
                  throw new Error('The Prayer footer needs a count line and Cancel/Pray actions.');
                }
                const cancelBounds = cancel.getBoundingClientRect();
                const prayBounds = pray.getBoundingClientRect();
                const countBounds = count.getBoundingClientRect();
                return {
                  actionCount: actions.querySelectorAll('button').length,
                  countBackground: getComputedStyle(countBadge).backgroundColor,
                  countBorder: getComputedStyle(countBadge).borderTopColor,
                  countColor: getComputedStyle(countBadge).color,
                  cancel: {
                    left: cancelBounds.left,
                    top: cancelBounds.top,
                    width: cancelBounds.width,
                    height: cancelBounds.height
                  },
                  pray: {
                    left: prayBounds.left,
                    top: prayBounds.top,
                    width: prayBounds.width,
                    height: prayBounds.height
                  },
                  count: { top: countBounds.top, bottom: countBounds.bottom }
                };
              })(),
              secondaryAction: (() => {
                const button = dialog.querySelector<HTMLElement>('[data-prayer-selection-people="all"]');
                if (!button) throw new Error('The Prayer secondary action is missing.');
                return {
                  border: getComputedStyle(button).borderTopColor,
                  color: getComputedStyle(button).color,
                  background: getComputedStyle(button).backgroundColor
                };
              })()
            };
          });
          const label = `Today Prayer picker at ${viewportWidth}px / ${textSize} text`;
          const peopleGridTracks = layout.peopleGridColumns.trim().split(/\s+/).length;
          assert.equal(layout.viewportWidth, viewportWidth, `${label} viewport`);
          assert.equal(layout.documentWidth, viewportWidth, `${label} must not create horizontal page scrolling`);
          assert.ok(layout.dialog.left >= -1 && layout.dialog.right <= viewportWidth + 1,
            `${label} dialog must fit the viewport`);
          assert.equal(layout.bodyOverflow, 'auto', `${label} body must remain scrollable`);
          assert.equal(layout.pickerDisplay, 'grid', `${label} must use the shared picker layout`);
          assert.equal(layout.groupsDisplay, 'flex', `${label} category controls must be styled`);
          assert.equal(layout.peopleGridDisplay, 'grid', `${label} people options must be styled`);
          assert.ok(peopleGridTracks >= 1 && peopleGridTracks <= 2,
            `${label} uses the shared one- or two-column responsive grid`);
          if (viewportWidth <= 380) {
            assert.equal(peopleGridTracks, 1, `${label} uses one column below the narrow-screen breakpoint`);
          }
          assert.equal(layout.personBorderStyle, 'solid', `${label} people options need visible boundaries`);
          assert.equal(layout.timeframeBorderStyle, 'solid', `${label} timeframe control needs a visible boundary`);
          assert.ok(layout.pickerScrollWidth <= layout.pickerClientWidth + 1,
            `${label} picker must not overflow horizontally`);
          assert.ok(layout.selectedPeople > 0, `${label} must show saved account people, not a fallback list`);
          assert.equal(layout.selectedRow.border, 'rgb(210, 197, 223)', `${label} selected row border`);
          assert.equal(layout.selectedRow.background, 'rgb(240, 234, 245)', `${label} selected row background`);
          assert.equal(layout.selectedRow.color, 'rgb(112, 90, 141)', `${label} selected row text`);
          assert.match(layout.selectedRow.badgeClass, /person-badge-visual--prayer/);
          assert.equal(layout.selectedRow.badgeColor, 'rgb(112, 90, 141)', `${label} avatar badge theme`);
          assert.equal(layout.selectedRow.avatarBackground, 'rgb(240, 234, 245)', `${label} selected initials surface`);
          assert.equal(layout.selectedRow.indicatorColor, 'rgb(112, 90, 141)', `${label} selection indicator`);
          assert.equal(layout.selectedRow.indicatorBackground, 'rgb(220, 206, 232)', `${label} indicator background`);
          assert.equal(layout.selectedGroup.border, 'rgb(210, 197, 223)', `${label} selected category border`);
          assert.equal(layout.selectedGroup.background, 'rgb(240, 234, 245)', `${label} selected category surface`);
          assert.equal(layout.selectedGroup.color, 'rgb(112, 90, 141)', `${label} selected category text`);
          assert.equal(layout.selectedGroup.indicator, 'none', `${label} group chip keeps the shared Rhythm appearance`);
          assert.equal(layout.disabledGroup.background, 'rgb(250, 248, 252)', `${label} disabled category surface`);
          assert.equal(layout.disabledGroup.color, 'rgb(143, 125, 161)', `${label} disabled category text`);
          assert.equal(layout.primaryAction.background, 'rgb(128, 98, 154)', `${label} primary action surface`);
          assert.equal(layout.primaryAction.color, 'rgb(255, 255, 255)', `${label} primary action text`);
          assert.equal(layout.secondaryAction.border, 'rgb(210, 197, 223)', `${label} secondary action border`);
          assert.equal(layout.secondaryAction.color, 'rgb(112, 90, 141)', `${label} secondary action text`);
          assert.equal(layout.prayerFooter.actionCount, 2, `${label} footer contains only Cancel and Pray`);
          assert.equal(layout.prayerFooter.countBackground, 'rgb(240, 234, 245)', `${label} request count has a purple surface`);
          assert.equal(layout.prayerFooter.countBorder, 'rgb(210, 197, 223)', `${label} request count has a purple border`);
          assert.equal(layout.prayerFooter.countColor, 'rgb(112, 90, 141)', `${label} request count uses purple text`);
          assert.equal(layout.prayerFooter.cancel.top, layout.prayerFooter.pray.top, `${label} footer buttons share a row`);
          assert.equal(layout.prayerFooter.cancel.height, layout.prayerFooter.pray.height, `${label} footer button heights match`);
          assert.equal(layout.prayerFooter.cancel.left < layout.prayerFooter.pray.left, true,
            `${label} Cancel appears to the left of Pray`);
          assert.ok(layout.prayerFooter.count.bottom <= layout.prayerFooter.cancel.top,
            `${label} request count has its own line above the actions`);
          assert.ok(Math.abs(layout.prayerFooter.cancel.width - layout.prayerFooter.pray.width) <= 1,
            `${label} footer buttons use matching widths`);

          await selection.getByRole('button', { name: /Change timeframe/ }).click();
          const timeframeDialog = prayerPage.getByRole('dialog', { name: 'Prayer timeframe' });
          const timeframeFooter = await timeframeDialog.evaluate(dialog => {
            const footer = dialog.querySelector<HTMLElement>('.prayer-selection-footer');
            const count = dialog.querySelector<HTMLElement>('.prayer-selection-count');
            const actions = footer?.querySelector<HTMLElement>('.prayer-selection-footer-actions');
            const cancel = actions?.querySelector<HTMLElement>('.prayer-selection-cancel');
            const pray = actions?.querySelector<HTMLElement>('.prayer-selection-pray');
            if (!footer || !count || !actions || !cancel || !pray) {
              throw new Error('The timeframe view needs a request count and Cancel/Pray actions.');
            }
            const countBounds = count.getBoundingClientRect();
            const footerBounds = footer.getBoundingClientRect();
            const cancelBounds = cancel.getBoundingClientRect();
            const prayBounds = pray.getBoundingClientRect();
            return {
              labels: [...actions.querySelectorAll('button')].map(button => button.textContent?.trim()),
              cancel: {
                left: cancelBounds.left,
                top: cancelBounds.top,
                width: cancelBounds.width,
                height: cancelBounds.height
              },
              pray: {
                left: prayBounds.left,
                top: prayBounds.top,
                width: prayBounds.width,
                height: prayBounds.height
              },
              count: { top: countBounds.top, bottom: countBounds.bottom },
              footerTop: footerBounds.top
            };
          });
          assert.deepEqual(timeframeFooter.labels, ['Cancel', 'Pray'],
            `${label} timeframe footer has no Done or Start prayer actions`);
          assert.equal(timeframeFooter.cancel.top, timeframeFooter.pray.top,
            `${label} timeframe footer buttons share a row`);
          assert.equal(timeframeFooter.cancel.height, timeframeFooter.pray.height,
            `${label} timeframe footer button heights match`);
          assert.ok(timeframeFooter.cancel.left < timeframeFooter.pray.left,
            `${label} timeframe Cancel appears to the left of Pray`);
          assert.ok(timeframeFooter.count.bottom <= timeframeFooter.footerTop,
            `${label} timeframe request count sits above the footer divider`);
          assert.ok(Math.abs(timeframeFooter.cancel.width - timeframeFooter.pray.width) <= 1,
            `${label} timeframe footer buttons use matching widths`);
          await timeframeDialog.getByRole('button', { name: 'Back' }).click();

          const avery = selection.getByRole('button', { name: 'Avery Brooks' });
          assert.equal(await avery.getAttribute('aria-pressed'), 'true');
          await avery.hover();
          assert.equal(await avery.evaluate(element => getComputedStyle(element).backgroundColor),
            'rgb(230, 220, 238)', `${label} selected hover background`);
          const emptyGroup = selection.getByRole('button', { name: 'Select Friends people' });
          assert.equal(await emptyGroup.isDisabled(), true, `${label} empty group remains disabled`);
          const prayButton = selection.getByRole('button', { name: 'Pray', exact: true });
          await selection.locator('[data-prayer-selection-people="clear"]').click();
          assert.equal(await prayButton.isDisabled(), true, `${label} Pray disables without eligible requests`);
          assert.ok(await selection.getByText(/Choose different people or a different timeframe/).isVisible());
          await prayerPage.waitForFunction(() => {
            const button = document.querySelector<HTMLElement>('[data-prayer-selection-start]');
            return button !== null
              && getComputedStyle(button).backgroundColor === 'rgb(250, 248, 252)';
          }, undefined, { timeout: 1000 });
          assert.equal(await prayButton.evaluate(element => getComputedStyle(element).backgroundColor),
            'rgb(250, 248, 252)', `${label} disabled Pray uses the accessible neutral treatment`);
          await selection.locator('[data-prayer-selection-people="all"]').click();
          assert.equal(await prayButton.isDisabled(), false, `${label} selecting eligible people re-enables Pray`);
          await avery.click();
          assert.equal(await avery.getAttribute('aria-pressed'), 'false');
          await prayerPage.mouse.move(0, 0);
          await prayerPage.waitForFunction(() => {
            const row = document.querySelector<HTMLElement>(
              '.rhythm-association-picker__option[aria-pressed="false"]'
            );
            return row !== null
              && getComputedStyle(row).borderTopColor === 'rgb(220, 228, 222)';
          }, undefined, { timeout: 1000 });
          const unselectedStyle = await avery.evaluate(element => ({
            border: getComputedStyle(element).borderTopColor,
            background: getComputedStyle(element).backgroundColor,
            color: getComputedStyle(element).color,
            avatarBackground: getComputedStyle(element.querySelector('.person-badge-avatar')!).backgroundColor
          }));
          assert.equal(unselectedStyle.border, 'rgb(220, 228, 222)', `${label} unselected row border stays neutral`);
          assert.equal(unselectedStyle.background, 'rgb(255, 255, 255)', `${label} unselected row stays neutral`);
          assert.equal(unselectedStyle.color, 'rgb(32, 39, 35)', `${label} unselected text stays readable`);
          assert.equal(unselectedStyle.avatarBackground, 'rgb(240, 234, 245)',
            `${label} unselected avatar initials keep the Prayer purple treatment`);
          await avery.click();
          await selection.locator('.rhythm-association-picker__group').first().focus();
          await prayerPage.keyboard.press('Tab');
          const focusedGroup = selection.locator('.rhythm-association-picker__group:focus-visible');
          await focusedGroup.waitFor();
          assert.equal(await focusedGroup.evaluate(element => getComputedStyle(element).outlineColor),
            'rgb(112, 90, 141)', `${label} keyboard focus uses the accessible Prayer purple`);
          const cancel = selection.getByRole('button', { name: 'Cancel' });
          await cancel.hover();
          await prayerPage.waitForFunction(() => {
            const button = document.querySelector<HTMLElement>('.prayer-selection-cancel');
            return button !== null
              && getComputedStyle(button).backgroundColor === 'rgb(240, 234, 245)';
          }, undefined, { timeout: 1000 });
          assert.equal(await cancel.evaluate(element => getComputedStyle(element).backgroundColor),
            'rgb(240, 234, 245)', `${label} Cancel hover uses the Prayer purple surface`);
          await selection.getByRole('button', { name: /Change timeframe/ }).click();
          await prayerPage.getByRole('dialog', { name: 'Prayer timeframe' })
            .locator('[data-prayer-time-option="allday"]').click();
          assert.ok(await selection.getByRole('button', { name: /currently All Day/ }).isVisible());
          await selection.getByRole('button', { name: 'Close prayer selection' }).click();
        }
      }

      await prayerPage.setViewportSize({ width: 375, height: 520 });
      await todayPrayer.getByRole('button', { name: 'Customize' }).click();
      const shortPrayerSelection = prayerPage.getByRole('dialog', { name: 'Prayer selection' });
      const prayerScroll = shortPrayerSelection.locator('[data-prayer-selection-body]');
      const shortLayout = await prayerScroll.evaluate(body => ({
        clientHeight: body.clientHeight,
        scrollHeight: body.scrollHeight,
        overflowY: getComputedStyle(body).overflowY
      }));
      assert.equal(shortLayout.overflowY, 'auto');
      assert.ok(shortLayout.scrollHeight > shortLayout.clientHeight,
        'The Prayer picker must scroll within a short mobile viewport.');
      await prayerScroll.evaluate(body => { body.scrollTop = body.scrollHeight; });
      assert.equal(await shortPrayerSelection.getByRole('button', { name: 'Pray', exact: true }).isVisible(), true);
      await shortPrayerSelection.getByRole('button', { name: 'Close prayer selection' }).click();

      await prayerNavigation.getByRole('button', { name: 'People' }).click();
      await prayerPage.getByRole('button', { name: 'Open profile for Avery Brooks' }).click();
      const prayerProfile = prayerPage.getByRole('main', { name: 'Avery Brooks' });
      await prayerProfile.getByRole('tab', { name: 'Prayer' }).click();
      const prayerCard = prayerProfile.getByRole('article', { name: prayerTitle });
      await prayerCard.waitFor({ state: 'visible' });

      for (const textSize of ['small', 'medium', 'large'] as const) {
        await setPreviewTextSize(prayerPage, textSize);
        for (const viewportWidth of [375, 390, 430] as const) {
          await prayerPage.setViewportSize({ width: viewportWidth, height: 844 });
          const layout = await prayerCard.evaluate(card => {
            const title = card.querySelector<HTMLElement>('.person-prayer-card__title');
            const details = card.querySelector<HTMLElement>('.person-prayer-card__details');
            const actions = card.querySelector<HTMLElement>('.person-prayer-card__actions-trigger');
            const history = card.querySelector<HTMLElement>('.person-prayer-card__history');
            const actionsRow = card.querySelector<HTMLElement>('.person-prayer-card__actions');
            const countBadge = card.querySelector<HTMLElement>('.person-prayer-card__prayer-count');
            const footer = card.querySelector<HTMLElement>('.person-prayer-card__footer');
            const historyIcon = history?.querySelector<SVGElement>('svg');
            const footerContent = footer?.querySelector<HTMLElement>('.rhythm-metadata-footer');
            const scheduleMetadata = footerContent?.querySelector<HTMLElement>('.rhythm-metadata-schedule-group');
            const lastPrayed = footerContent?.querySelector<HTMLElement>('.person-prayer-card__last-prayed');
            if (!title || !details || !actions || !history || !actionsRow || !countBadge || !footer
              || !historyIcon || !footerContent || !scheduleMetadata || !lastPrayed) {
              throw new Error('Prayer cards need the request title, details, Actions, history, and footer.');
            }
            const bounds = (element: Element) => {
              const rect = element.getBoundingClientRect();
              return { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom, width: rect.width };
            };
            const cardStyle = getComputedStyle(card);
            const actionStyle = getComputedStyle(actions);
            const detailsStyle = getComputedStyle(details);
            return {
              viewportWidth: document.documentElement.clientWidth,
              documentWidth: document.documentElement.scrollWidth,
              card: bounds(card),
              cardScrollWidth: card.scrollWidth,
              background: cardStyle.backgroundColor,
              borderColor: cardStyle.borderTopColor,
              title: { ...bounds(title), scrollWidth: title.scrollWidth, clientWidth: title.clientWidth },
              details: { ...bounds(details), scrollWidth: details.scrollWidth, clientWidth: details.clientWidth },
              detailsWhiteSpace: detailsStyle.whiteSpace,
              actions: bounds(actions),
              history: bounds(history),
              historyIcon: bounds(historyIcon),
              actionsRow: bounds(actionsRow),
              countBadge: bounds(countBadge),
              footer: bounds(footer),
              footerContent: bounds(footerContent),
              scheduleMetadata: bounds(scheduleMetadata),
              scheduleTextWidth: scheduleMetadata.scrollWidth,
              scheduleTextClientWidth: scheduleMetadata.clientWidth,
              lastPrayed: bounds(lastPrayed),
              historyColor: getComputedStyle(history).color,
              historyFill: getComputedStyle(history.querySelector('svg')!).fill,
              actionForeground: actionStyle.color,
              actionBackground: actionStyle.backgroundColor,
              actionFontFamily: actionStyle.fontFamily,
              actionFontSize: actionStyle.fontSize,
              actionFontWeight: actionStyle.fontWeight,
              actionLineHeight: actionStyle.lineHeight,
              actionPadding: actionStyle.padding,
              footerPadding: getComputedStyle(footer).padding,
              headingGap: getComputedStyle(card.querySelector('.person-prayer-card__heading-main')!).rowGap
            };
          });
          const rhythmLayout = await prayerPage.evaluate(() => {
            const rhythm = document.querySelector<HTMLElement>('.today-rhythm-details-dialog--inline');
            const rhythmPanel = rhythm?.closest<HTMLElement>('[role="tabpanel"]');
            if (!rhythm || !rhythmPanel) throw new Error('The active person profile needs a shared Rhythm card.');
            const wasHidden = rhythmPanel.hidden;
            rhythmPanel.hidden = false;
            try {
              const title = rhythm.querySelector<HTMLElement>('.today-rhythm-details__title-group h3');
              const description = rhythm.querySelector<HTMLElement>('.today-rhythm-details__description');
              const history = rhythm.querySelector<HTMLElement>('.today-rhythm-details__history-button');
              const historyIcon = history?.querySelector<SVGElement>('svg');
              const actions = rhythm.querySelector<HTMLElement>('.today-rhythm-details__actions--inline');
              const tend = actions?.querySelector<HTMLElement>('.rhythm-card__tend');
              const footer = rhythm.querySelector<HTMLElement>('.today-rhythm-details__footer');
              const footerContent = footer?.querySelector<HTMLElement>('.rhythm-metadata-footer');
              if (!title || !description || !history || !historyIcon || !actions || !tend || !footer || !footerContent) {
                throw new Error('The shared Rhythm card needs its header, Tend action, and footer.');
              }
              const bounds = (element: Element) => {
                const rect = element.getBoundingClientRect();
                return { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom, width: rect.width };
              };
              const tendStyle = getComputedStyle(tend);
              return {
                viewportWidth: document.documentElement.clientWidth,
                documentWidth: document.documentElement.scrollWidth,
                card: bounds(rhythm),
                title: bounds(title),
                description: bounds(description),
                history: bounds(history),
                historyIcon: bounds(historyIcon),
                tend: bounds(tend),
                footer: bounds(footer),
                footerContent: bounds(footerContent),
                tendFontFamily: tendStyle.fontFamily,
                tendFontSize: tendStyle.fontSize,
                tendFontWeight: tendStyle.fontWeight,
                tendLineHeight: tendStyle.lineHeight,
                tendPadding: tendStyle.padding,
                footerPadding: getComputedStyle(footer).padding,
                headingGap: getComputedStyle(rhythm.querySelector('.today-rhythm-details__title-group')!).rowGap
              };
            } finally {
              rhythmPanel.hidden = wasHidden;
            }
          });
          const label = `Prayer card at ${viewportWidth}px / ${textSize} text`;
          assert.equal(layout.viewportWidth, viewportWidth, `${label} viewport`);
          assert.equal(layout.documentWidth, viewportWidth, `${label} must not create page overflow`);
          assert.ok(layout.card.left >= 0 && layout.card.right <= viewportWidth);
          assert.ok(layout.cardScrollWidth <= layout.card.width + 1, `${label} card should not overflow internally`);
          assert.ok(layout.title.clientWidth > 0 && layout.title.scrollWidth <= layout.title.clientWidth + 1,
            `${label} title must wrap rather than clip`);
          assert.ok(layout.details.clientWidth > 0 && layout.details.scrollWidth <= layout.details.clientWidth + 1,
            `${label} details must wrap rather than clip`);
          assert.equal(layout.detailsWhiteSpace, 'pre-wrap');
          assert.ok(layout.title.right <= layout.history.left + 1,
            `${label} title and history icon must not overlap`);
          assert.ok(Math.abs((layout.title.left - layout.card.left)
            - (rhythmLayout.title.left - rhythmLayout.card.left)) <= 1,
          `${label} Prayer title uses the Rhythm card's left content inset`);
          assert.ok(layout.history.width >= 44 && layout.history.bottom - layout.history.top >= 44,
            `${label} history icon must retain a comfortable touch target`);
          assert.ok(Math.abs((layout.history.right - layout.card.right)
            - (rhythmLayout.history.right - rhythmLayout.card.right)) <= 1,
          `${label} Prayer history touch target matches the Rhythm header's right inset`);
          assert.ok(Math.abs((layout.history.top - layout.card.top)
            - (rhythmLayout.history.top - rhythmLayout.card.top)) <= 1,
          `${label} Prayer history touch target matches the Rhythm header's top inset`);
          assert.ok(Math.abs((layout.historyIcon.right - layout.card.right)
            - (rhythmLayout.historyIcon.right - rhythmLayout.card.right)) <= 1,
          `${label} visible Prayer chart glyph aligns with the Rhythm header glyph`);
          assert.ok(Math.abs((layout.historyIcon.top - layout.card.top)
            - (rhythmLayout.historyIcon.top - rhythmLayout.card.top)) <= 1,
          `${label} visible Prayer chart glyph top inset: Prayer ${layout.historyIcon.top - layout.card.top}px, Rhythm ${rhythmLayout.historyIcon.top - rhythmLayout.card.top}px`);
          assert.equal(layout.historyColor, 'rgb(128, 98, 154)', `${label} chart icon uses Prayer purple`);
          assert.equal(layout.historyFill, 'rgb(128, 98, 154)', `${label} chart glyph is solid Prayer purple`);
          assert.ok(Math.abs(layout.actions.right - layout.actionsRow.right) <= 1,
            `${label} Actions must be right-aligned in their own row`);
          assert.ok(layout.countBadge.left >= layout.actionsRow.left
            && layout.countBadge.right + 8 <= layout.actions.left,
          `${label} count badge stays left of Actions without overlap`);
          assert.ok(Math.abs(layout.actions.right - rhythmLayout.tend.right) <= 1,
            `${label} Actions matches the Rhythm Tend button's right content inset`);
          assert.equal(layout.actions.bottom - layout.actions.top, rhythmLayout.tend.bottom - rhythmLayout.tend.top,
            `${label} Actions matches the Rhythm Tend control height`);
          assert.equal(layout.actionFontFamily, rhythmLayout.tendFontFamily,
            `${label} Actions uses the Rhythm Tend font family`);
          assert.equal(layout.actionFontSize, rhythmLayout.tendFontSize,
            `${label} Actions uses the Rhythm Tend font size`);
          assert.equal(layout.actionFontWeight, rhythmLayout.tendFontWeight,
            `${label} Actions uses the Rhythm Tend font weight`);
          assert.equal(layout.actionLineHeight, rhythmLayout.tendLineHeight,
            `${label} Actions uses the Rhythm Tend line height`);
          assert.equal(layout.actionPadding, rhythmLayout.tendPadding,
            `${label} Actions uses the Rhythm Tend padding`);
          assert.ok(layout.actions.bottom <= layout.footer.top + 1,
            `${label} Actions must sit above the footer divider`);
          assert.ok(Math.abs((layout.footer.top - layout.actions.bottom)
            - (rhythmLayout.footer.top - rhythmLayout.tend.bottom)) <= 1,
          `${label} Actions-to-divider gap matches the Rhythm Tend-to-divider spacing`);
          assert.ok(layout.footer.left >= layout.card.left && layout.footer.right <= layout.card.right,
            `${label} footer divider must remain within the card`);
          assert.ok(Math.abs((layout.footer.left - layout.card.left)
            - (rhythmLayout.footer.left - rhythmLayout.card.left)) <= 1,
          `${label} Prayer divider uses the Rhythm card's horizontal inset`);
          assert.ok(Math.abs((layout.footer.right - layout.card.right)
            - (rhythmLayout.footer.right - rhythmLayout.card.right)) <= 1,
          `${label} Prayer divider spans the same width as the Rhythm divider`);
          assert.equal(layout.footerPadding, rhythmLayout.footerPadding,
            `${label} Prayer footer uses the Rhythm card's padding`);
          assert.ok(Math.abs((layout.footerContent.left - layout.card.left)
            - (rhythmLayout.footerContent.left - rhythmLayout.card.left)) <= 1,
          `${label} Prayer footer contents use the Rhythm metadata inset`);
          assert.ok(Math.abs((layout.footerContent.right - layout.card.right)
            - (rhythmLayout.footerContent.right - rhythmLayout.card.right)) <= 1,
          `${label} Prayer footer contents use the Rhythm metadata right inset`);
          assert.ok(layout.scheduleMetadata.width > 0 && layout.scheduleTextWidth <= layout.scheduleTextClientWidth + 1,
            `${label} long schedule metadata wraps within its footer group`);
          const scheduleAndDateShareRow = layout.scheduleMetadata.top < layout.lastPrayed.bottom
            && layout.lastPrayed.top < layout.scheduleMetadata.bottom;
          if (scheduleAndDateShareRow) {
            assert.ok(layout.scheduleMetadata.right <= layout.lastPrayed.left
              || layout.lastPrayed.right <= layout.scheduleMetadata.left,
            `${label} schedule metadata and last-prayed date do not overlap`);
          }
          assert.equal(layout.headingGap, rhythmLayout.headingGap,
            `${label} Prayer title/description spacing uses the Rhythm heading token`);
          assert.equal(rhythmLayout.viewportWidth, viewportWidth, `${label} Rhythm comparison viewport`);
          assert.equal(rhythmLayout.documentWidth, viewportWidth, `${label} Rhythm comparison must not overflow`);
          assert.ok(layout.history.left >= layout.card.left && layout.history.right <= layout.card.right);
          const actionContrast = contrastRatio(layout.actionForeground, layout.actionBackground);
          assert.ok(actionContrast >= 4.5,
            `${label} Actions text must retain accessible contrast (${layout.actionForeground} on ${layout.actionBackground}, ${actionContrast.toFixed(2)}:1).`);
          assert.notEqual(layout.background, 'rgba(0, 0, 0, 0)',
            `${label} should retain the Prayer surface treatment`);
          assert.notEqual(layout.borderColor, 'rgba(0, 0, 0, 0)',
            `${label} should retain the Prayer border`);

          await prayerCard.getByRole('button', { name: `View prayer history for ${prayerTitle}` }).hover();
          const historyHover = await prayerCard.locator('.person-prayer-card__history').evaluate(button => ({
            background: getComputedStyle(button).backgroundColor,
            color: getComputedStyle(button).color
          }));
          assert.equal(historyHover.background, 'rgba(0, 0, 0, 0)',
            `${label} chart control stays transparent on hover`);
          assert.equal(historyHover.color, 'rgb(128, 98, 154)',
            `${label} chart control retains Prayer purple on hover`);
          const chartControl = prayerCard.locator('.person-prayer-card__history');
          await chartControl.focus();
          await prayerPage.keyboard.press('Tab');
          await prayerPage.keyboard.press('Shift+Tab');
          const historyFocus = await chartControl.evaluate(button => ({
            style: getComputedStyle(button).outlineStyle,
            width: getComputedStyle(button).outlineWidth,
            color: getComputedStyle(button).outlineColor
          }));
          assert.equal(historyFocus.style, 'solid', `${label} chart control retains visible keyboard focus`);
          assert.equal(historyFocus.width, '3px');
          assert.equal(historyFocus.color, 'rgb(112, 90, 141)');

          const longContent = await prayerCard.evaluate(card => {
            const title = card.querySelector<HTMLElement>('.person-prayer-card__title');
            const details = card.querySelector<HTMLElement>('.person-prayer-card__details');
            const history = card.querySelector<HTMLElement>('.person-prayer-card__history');
            if (!title || !details || !history) throw new Error('Prayer cards need title, details, and history controls.');
            const savedTitle = title.textContent;
            const savedDetails = details.textContent;
            try {
              title.textContent = 'A very long prayer request title that must wrap without colliding with its history control';
              details.textContent = 'A longer synthetic description checks responsive wrapping, enlarged text, and card width without changing any saved request.';
              const titleBounds = title.getBoundingClientRect();
              const historyBounds = history.getBoundingClientRect();
              return {
                viewportWidth: document.documentElement.clientWidth,
                documentWidth: document.documentElement.scrollWidth,
                cardWidth: card.getBoundingClientRect().width,
                cardScrollWidth: card.scrollWidth,
                titleWidth: title.clientWidth,
                titleScrollWidth: title.scrollWidth,
                titleRight: titleBounds.right,
                detailsWidth: details.clientWidth,
                detailsScrollWidth: details.scrollWidth,
                historyLeft: historyBounds.left
              };
            } finally {
              title.textContent = savedTitle;
              details.textContent = savedDetails;
            }
          });
          assert.equal(longContent.documentWidth, viewportWidth,
            `${label} long content must not create page overflow`);
          assert.ok(longContent.cardScrollWidth <= longContent.cardWidth + 1,
            `${label} long content must not overflow the Prayer card`);
          assert.ok(longContent.titleWidth > 0 && longContent.titleScrollWidth <= longContent.titleWidth + 1,
            `${label} long title wraps instead of clipping`);
          assert.ok(longContent.detailsWidth > 0 && longContent.detailsScrollWidth <= longContent.detailsWidth + 1,
            `${label} long description wraps instead of clipping`);
          assert.ok(longContent.titleRight <= longContent.historyLeft + 1,
            `${label} long title does not collide with the chart control`);
        }
      }

      await setPreviewTextSize(prayerPage, 'medium');
      await prayerPage.setViewportSize({ width: 1024, height: 844 });
      const sideBySideLayout = await prayerPage.evaluate(() => {
        const content = document.querySelector<HTMLElement>('.person-profile__content');
        const rhythm = document.querySelector<HTMLElement>('.today-rhythm-details-dialog--inline');
        const prayer = document.querySelector<HTMLElement>('.person-prayer-card');
        const rhythmPanel = rhythm?.closest<HTMLElement>('[role="tabpanel"]');
        const prayerPanel = prayer?.closest<HTMLElement>('[role="tabpanel"]');
        if (!content || !rhythm || !prayer || !rhythmPanel || !prayerPanel) {
          throw new Error('Side-by-side comparison requires the real Rhythm and Prayer profile panels.');
        }
        const originalContentStyle = content.getAttribute('style');
        const originalRhythmStyle = rhythmPanel.getAttribute('style');
        const originalPrayerStyle = prayerPanel.getAttribute('style');
        const rhythmWasHidden = rhythmPanel.hidden;
        const prayerWasHidden = prayerPanel.hidden;
        try {
          content.style.display = 'grid';
          content.style.gridTemplateColumns = 'repeat(2, minmax(0, 1fr))';
          content.style.alignItems = 'start';
          content.style.gap = '16px';
          rhythmPanel.hidden = false;
          prayerPanel.hidden = false;
          rhythmPanel.style.gridColumn = '1';
          rhythmPanel.style.gridRow = '1';
          prayerPanel.style.gridColumn = '2';
          prayerPanel.style.gridRow = '1';
          const rhythmBounds = rhythm.getBoundingClientRect();
          const prayerBounds = prayer.getBoundingClientRect();
          return {
            viewportWidth: document.documentElement.clientWidth,
            documentWidth: document.documentElement.scrollWidth,
            rhythm: { left: rhythmBounds.left, right: rhythmBounds.right, width: rhythmBounds.width },
            prayer: { left: prayerBounds.left, right: prayerBounds.right, width: prayerBounds.width }
          };
        } finally {
          if (originalContentStyle === null) content.removeAttribute('style');
          else content.setAttribute('style', originalContentStyle);
          if (originalRhythmStyle === null) rhythmPanel.removeAttribute('style');
          else rhythmPanel.setAttribute('style', originalRhythmStyle);
          if (originalPrayerStyle === null) prayerPanel.removeAttribute('style');
          else prayerPanel.setAttribute('style', originalPrayerStyle);
          rhythmPanel.hidden = rhythmWasHidden;
          prayerPanel.hidden = prayerWasHidden;
        }
      });
      assert.equal(sideBySideLayout.viewportWidth, 1024);
      assert.ok(sideBySideLayout.documentWidth <= 1024, 'Side-by-side cards must not overflow the page.');
      assert.ok(sideBySideLayout.rhythm.right < sideBySideLayout.prayer.left,
        'The shared Rhythm and Prayer cards render side by side for direct comparison.');
      assert.ok(sideBySideLayout.rhythm.width > 0 && sideBySideLayout.prayer.width > 0);

      await prayerPage.setViewportSize({ width: 375, height: 650 });
      const prayerActions = prayerCard.getByRole('button', { name: `Actions for ${prayerTitle}` });
      await prayerActions.click();
      const prayerMenu = prayerPage.getByRole('menu', { name: `Actions for ${prayerTitle}` });
      const menuBounds = await prayerMenu.evaluate(menu => {
        const rect = menu.getBoundingClientRect();
        return {
          parentIsBody: menu.parentElement === document.body,
          left: rect.left,
          right: rect.right,
          bottom: rect.bottom,
          viewportWidth: document.documentElement.clientWidth
        };
      });
      assert.equal(menuBounds.parentIsBody, true, 'Prayer Actions must portal outside clipping cards and scroll containers.');
      assert.ok(menuBounds.left >= 0 && menuBounds.right <= menuBounds.viewportWidth);
      assert.ok(menuBounds.bottom <= 650);
      await prayerActions.click();
      await prayerMenu.waitFor({ state: 'detached' });

      await prayerActions.click();
      await prayerMenu.waitFor({ state: 'visible' });
      assert.equal(await prayerMenu.getByRole('menuitem', { name: 'Details/Edit' }).count(), 0,
        'Prayer Actions no longer exposes Details/Edit.');
      await prayerActions.click();
      const requestHistoryTrigger = prayerCard.getByRole('button', {
        name: `View prayer history for ${prayerTitle}`
      });
      await requestHistoryTrigger.click();
      const requestHistory = prayerPage.getByRole('dialog', { name: 'Prayer history' });
      await requestHistory.getByRole('button', { name: `Edit prayer request ${prayerTitle}` }).click();
      let prayerEditor = prayerPage.getByRole('dialog', { name: 'Prayer request details' });
      assert.equal(await prayerEditor.evaluate(dialog => dialog.classList.contains('dialog--phone-fullscreen')), true);
      const deleteAction = prayerEditor.locator('.person-prayer-form__delete');
      assert.equal(await deleteAction.isVisible(), true);
      assert.equal(await deleteAction.evaluate(element => getComputedStyle(element).borderTopStyle), 'solid');
      await prayerEditor.getByRole('button', { name: 'Cancel' }).click();
      await requestHistory.waitFor({ state: 'visible' });
      await requestHistory.getByRole('button', { name: 'Close prayer history' }).click();

      for (const viewportWidth of [375, 390, 430] as const) {
        await prayerPage.setViewportSize({ width: viewportWidth, height: 844 });
        await requestHistoryTrigger.scrollIntoViewIfNeeded();
        await requestHistoryTrigger.click();
        const editorHistory = prayerPage.getByRole('dialog', { name: 'Prayer history' });
        await editorHistory.getByRole('button', { name: `Edit prayer request ${prayerTitle}` }).click();
        prayerEditor = prayerPage.getByRole('dialog', { name: 'Prayer request details' });
        const formMetrics = await prayerEditor.evaluate(dialog => {
          const primary = dialog.querySelector<HTMLElement>('.person-prayer-form__actions > [type="submit"]');
          const cancel = dialog.querySelector<HTMLElement>('.person-prayer-form__actions > [type="button"]');
          const choosePeople = dialog.querySelector<HTMLElement>('.person-prayer-form__sharing > .btn');
          if (!primary || !cancel || !choosePeople) throw new Error('Prayer form actions are missing.');
          const measure = (element: HTMLElement) => ({
            height: element.getBoundingClientRect().height,
            color: getComputedStyle(element).color,
            background: getComputedStyle(element).backgroundColor,
            border: getComputedStyle(element).borderTopColor
          });
          return {
            viewportWidth: document.documentElement.clientWidth,
            documentWidth: document.documentElement.scrollWidth,
            primary: measure(primary),
            cancel: measure(cancel),
            choosePeople: measure(choosePeople)
          };
        });
        const label = `Prayer Edit form at ${viewportWidth}px / enlarged text`;
        assert.equal(formMetrics.viewportWidth, viewportWidth);
        assert.equal(formMetrics.documentWidth, viewportWidth, `${label} must not overflow`);
        assert.equal(formMetrics.primary.background, 'rgb(128, 98, 154)', `${label} primary action is purple`);
        assert.equal(formMetrics.primary.color, 'rgb(255, 255, 255)', `${label} primary action text is white`);
        assert.ok(formMetrics.primary.height >= 44 && formMetrics.cancel.height >= 44
          && formMetrics.choosePeople.height >= 44, `${label} controls retain touch targets`);
        for (const control of [formMetrics.cancel, formMetrics.choosePeople]) {
          assert.equal(control.color, 'rgb(112, 90, 141)', `${label} secondary action text is purple`);
          assert.equal(control.border, 'rgb(210, 197, 223)', `${label} secondary action border is purple`);
        }
        await prayerEditor.getByRole('button', { name: 'Close prayer request details' }).click();
        await editorHistory.waitFor({ state: 'visible' });
        await editorHistory.getByRole('button', { name: 'Close prayer history' }).click();
      }

      for (const textSize of ['small', 'medium', 'large'] as const) {
        await setPreviewTextSize(prayerPage, textSize);
        await prayerProfile.getByRole('button', { name: 'Add request' }).click();
        const prayerAddEditor = prayerPage.getByRole('dialog', { name: 'Add prayer request' });
        for (const viewportWidth of [375, 390, 430] as const) {
          await prayerPage.setViewportSize({ width: viewportWidth, height: 844 });
          assert.equal(await prayerAddEditor.locator('.person-prayer-form__actions > [type="submit"]')
            .evaluate(button => getComputedStyle(button).backgroundColor), 'rgb(128, 98, 154)');
          const endDateToggle = prayerAddEditor.getByRole('checkbox', { name: 'Set an end date' });
          await prayerAddEditor.getByRole('combobox', { name: /Time of day/ }).focus();
          await prayerPage.keyboard.press('Tab');
          const endDateFocus = await endDateToggle.evaluate(element => ({
            focused: element === document.activeElement && element.matches(':focus-visible'),
            outlineColor: getComputedStyle(element).outlineColor,
            outlineWidth: getComputedStyle(element).outlineWidth
          }));
          assert.equal(endDateFocus.focused, true,
            `Prayer end-date checkbox is keyboard reachable at ${viewportWidth}px / ${textSize} text.`);
          assert.equal(endDateFocus.outlineColor, 'rgb(112, 90, 141)');
          assert.equal(endDateFocus.outlineWidth, '2px');
          const endDateRow = prayerAddEditor.locator('.rhythm-schedule-fields__end-date-row');
          const uncheckedLayout = await endDateRow.evaluate(row => {
            const toggle = row.querySelector<HTMLInputElement>('.rhythm-schedule-fields__end-toggle input');
            const label = row.querySelector<HTMLElement>('.rhythm-schedule-fields__end-toggle');
            const text = label?.querySelector<HTMLElement>('span');
            if (!toggle || !label || !text) throw new Error('Prayer end-date toggle is incomplete.');
            const toggleBounds = toggle.getBoundingClientRect();
            const textBounds = text.getBoundingClientRect();
            return {
              viewportWidth: document.documentElement.clientWidth,
              documentWidth: document.documentElement.scrollWidth,
              toggleWidth: toggleBounds.width,
              toggleHeight: toggleBounds.height,
              labelTextWidth: textBounds.width,
              labelTextScrollWidth: text.scrollWidth,
              labelTextHeight: textBounds.height,
              labelLineHeight: Number.parseFloat(getComputedStyle(text).lineHeight)
            };
          });
          const endDateLabel = `Prayer end-date control at ${viewportWidth}px / ${textSize} text`;
          assert.equal(uncheckedLayout.viewportWidth, viewportWidth, `${endDateLabel} viewport`);
          assert.equal(uncheckedLayout.documentWidth, viewportWidth, `${endDateLabel} no page overflow`);
          assert.equal(uncheckedLayout.toggleWidth, 18, `${endDateLabel} checkbox width`);
          assert.equal(uncheckedLayout.toggleHeight, 18, `${endDateLabel} checkbox height`);
          assert.ok(uncheckedLayout.labelTextWidth > 0
            && uncheckedLayout.labelTextScrollWidth <= uncheckedLayout.labelTextWidth + 1,
          `${endDateLabel} label must wrap naturally without clipping`);
          if (textSize !== 'large') {
            assert.ok(uncheckedLayout.labelTextHeight <= uncheckedLayout.labelLineHeight * 1.5,
              `${endDateLabel} label stays on one line at normal text sizes`);
          }
          await endDateToggle.check();
          const endDateInput = prayerAddEditor.getByRole('textbox', { name: 'End date' });
          await endDateInput.fill('2026-12-31');
          const checkedLayout = await endDateRow.evaluate(row => {
            const toggle = row.querySelector<HTMLInputElement>('.rhythm-schedule-fields__end-toggle input');
            const label = row.querySelector<HTMLElement>('.rhythm-schedule-fields__end-toggle');
            const date = row.querySelector<HTMLElement>('.rhythm-schedule-fields__end-date');
            if (!toggle || !label || !date) throw new Error('Checked Prayer end-date fields are incomplete.');
            const labelBounds = label.getBoundingClientRect();
            const dateBounds = date.getBoundingClientRect();
            return {
              checked: toggle.checked,
              accentColor: getComputedStyle(toggle).accentColor,
              dateBelowToggle: dateBounds.top >= labelBounds.bottom - 1
            };
          });
          assert.equal(checkedLayout.checked, true);
          assert.equal(checkedLayout.accentColor, 'rgb(128, 98, 154)');
          assert.equal(checkedLayout.dateBelowToggle, true,
            `${endDateLabel} date input is placed below the toggle`);
          await endDateToggle.uncheck();
          assert.equal(await prayerAddEditor.getByRole('textbox', { name: 'End date' }).count(), 0);
          await endDateToggle.check();
          assert.equal(await endDateInput.inputValue(), '2026-12-31',
            `${endDateLabel} preserves the date while temporarily unchecked`);
          await endDateToggle.uncheck();
          await prayerAddEditor.getByRole('button', { name: 'Choose people' }).click();
          const prayerPeoplePicker = prayerPage.getByRole('dialog', {
            name: 'Choose people to share this request with'
          });
          const pickerLayout = await prayerPeoplePicker.evaluate(dialog => {
            const picker = dialog.querySelector<HTMLElement>('.rhythm-association-picker--prayer');
            const peopleGrid = dialog.querySelector<HTMLElement>('.rhythm-association-picker__option-grid');
            const firstPerson = dialog.querySelector<HTMLElement>('.rhythm-association-picker__option');
            if (!picker || !peopleGrid || !firstPerson) {
              throw new Error('Prayer Add/Edit must render the shared themed People picker.');
            }
            return {
              viewportWidth: document.documentElement.clientWidth,
              documentWidth: document.documentElement.scrollWidth,
              gridTracks: getComputedStyle(peopleGrid).gridTemplateColumns.trim().split(/\s+/).length,
              pickerWidth: picker.clientWidth,
              gridScrollWidth: peopleGrid.scrollWidth,
              unselectedBorder: getComputedStyle(firstPerson).borderTopColor,
              unselectedAvatar: getComputedStyle(firstPerson.querySelector('.person-badge-avatar')!).backgroundColor
            };
          });
          const label = `Prayer Add/Edit people picker at ${viewportWidth}px / ${textSize} text`;
          assert.equal(pickerLayout.viewportWidth, viewportWidth, `${label} viewport`);
          assert.equal(pickerLayout.documentWidth, viewportWidth, `${label} must not create horizontal page scrolling`);
          assert.ok(pickerLayout.gridScrollWidth <= pickerLayout.pickerWidth + 1,
            `${label} shared people layout must not overflow`);
          assert.ok(pickerLayout.gridTracks >= 1 && pickerLayout.gridTracks <= 2,
            `${label} uses the shared one- or two-column responsive grid`);
          if (viewportWidth <= 380) {
            assert.equal(pickerLayout.gridTracks, 1,
              `${label} uses one column below the narrow-screen breakpoint`);
          }
          assert.equal(pickerLayout.unselectedBorder, 'rgb(220, 228, 222)', `${label} keeps neutral unselected rows`);
          assert.equal(pickerLayout.unselectedAvatar, 'rgb(240, 234, 245)', `${label} uses Prayer initials styling`);
          await prayerPeoplePicker.locator('.rhythm-association-picker__group').first().focus();
          await prayerPage.keyboard.press('Tab');
          const focusedGroup = prayerPeoplePicker.locator('.rhythm-association-picker__group:focus-visible');
          await focusedGroup.waitFor();
          assert.equal(await focusedGroup.evaluate(element => getComputedStyle(element).outlineColor),
            'rgb(112, 90, 141)', `${label} keyboard focus uses Prayer purple`);
          await prayerPeoplePicker.locator('.rhythm-association-picker__option').first().click();
          await prayerPage.mouse.move(0, 0);
          const selectedStyle = await prayerPeoplePicker.locator(
            '.rhythm-association-picker__option[aria-pressed="true"]'
          ).first().evaluate(option => ({
            border: getComputedStyle(option).borderTopColor,
            background: getComputedStyle(option).backgroundColor,
            color: getComputedStyle(option).color,
            avatarBackground: getComputedStyle(option.querySelector('.person-badge-avatar')!).backgroundColor
          }));
          assert.equal(selectedStyle.border, 'rgb(210, 197, 223)', `${label} selected row border`);
          assert.equal(selectedStyle.background, 'rgb(240, 234, 245)', `${label} selected row surface`);
          assert.equal(selectedStyle.color, 'rgb(112, 90, 141)', `${label} selected row text`);
          assert.equal(selectedStyle.avatarBackground, 'rgb(240, 234, 245)', `${label} selected avatar surface`);
          await prayerPeoplePicker.locator('.rhythm-association-picker__option[aria-pressed="true"]').first().click();
          await prayerPage.mouse.move(0, 0);
          const unselectedStyle = await prayerPeoplePicker.locator(
            '.rhythm-association-picker__option[aria-pressed="false"]'
          ).first().evaluate(option => ({
            border: getComputedStyle(option).borderTopColor,
            background: getComputedStyle(option).backgroundColor,
            color: getComputedStyle(option).color,
            avatarBackground: getComputedStyle(option.querySelector('.person-badge-avatar')!).backgroundColor
          }));
          assert.equal(unselectedStyle.border, 'rgb(220, 228, 222)', `${label} unselected row stays neutral`);
          assert.equal(unselectedStyle.background, 'rgb(255, 255, 255)', `${label} unselected row stays neutral`);
          assert.equal(unselectedStyle.color, 'rgb(32, 39, 35)', `${label} unselected text stays readable`);
          assert.equal(unselectedStyle.avatarBackground, 'rgb(240, 234, 245)', `${label} avatar initials stay themed`);
          await prayerPeoplePicker.getByRole('button', { name: 'Cancel' }).click();
        }
        await prayerAddEditor.getByRole('button', { name: 'Close prayer request details' }).click();
      }

      await prayerPage.setViewportSize({ width: 375, height: 844 });
      const historyTrigger = prayerCard.getByRole('button', {
        name: `View prayer history for ${prayerTitle}`
      });
      await historyTrigger.scrollIntoViewIfNeeded();
      const scrollBeforeHistory = await prayerPage.evaluate(() => window.scrollY);
      await historyTrigger.click();
      const prayerHistory = prayerPage.getByRole('dialog', { name: 'Prayer history' });
      const historyScroll = prayerHistory.locator('.money-goal-dialog__scroll-region');
      const prayerHealth = prayerHistory.getByRole('region', {
        name: 'Health, Consistency, and On Track scores for this prayer request'
      });
      assert.equal(await prayerHealth.getByRole('heading', { name: 'Health' }).count(), 1);
      assert.equal(await prayerHealth.getByText(/Avery Brooks.*Prayer Health/).count(), 0);
      assert.equal(await prayerHistory.getByRole('button', {
        name: 'Show Consistency and On Track score details'
      }).count(), 1);
      await prayerHistory.getByRole('button', { name: 'Close prayer history' }).click();
      for (const textSize of ['small', 'medium', 'large'] as const) {
        await setPreviewTextSize(prayerPage, textSize);
        for (const viewportWidth of [375, 390, 430] as const) {
          await prayerPage.setViewportSize({ width: viewportWidth, height: 844 });
          await historyTrigger.click();
          const collapsedHeader = await prayerHistory.evaluate(dialog => {
            const details = dialog.querySelector<HTMLDetailsElement>('.person-prayer-history__logged');
            const summary = details?.querySelector<HTMLElement>(':scope > summary');
            const heading = summary?.querySelector<HTMLElement>('.rhythm-history-view__logged-heading');
            const count = summary?.querySelector<HTMLElement>('.rhythm-history-view__logged-count');
            const chevrons = summary?.querySelectorAll('.disclosure-chevron');
            if (!details || !summary || !heading || !count || !chevrons) {
              throw new Error('Prayer history must use the shared logged-section disclosure.');
            }
            const summaryBounds = summary.getBoundingClientRect();
            const headingBounds = heading.getBoundingClientRect();
            const countBounds = count.getBoundingClientRect();
            const chevronBounds = chevrons[0]?.getBoundingClientRect();
            if (!chevronBounds) throw new Error('Prayer history disclosure chevron is missing.');
            return {
              isOpen: details.open,
              expanded: summary.getAttribute('aria-expanded'),
              display: getComputedStyle(summary).display,
              listStyle: getComputedStyle(summary).listStyleType,
              markerContent: getComputedStyle(summary, '::marker').content,
              gap: getComputedStyle(summary).columnGap,
              headingToCountGap: countBounds.left - headingBounds.right,
              summaryRight: summaryBounds.right,
              chevronRight: chevronBounds.right,
              chevronCount: chevrons.length
            };
          });
          const label = `Prayer history at ${viewportWidth}px / ${textSize} text`;
          assert.equal(collapsedHeader.isOpen, false, `${label} initially stays collapsed`);
          assert.equal(collapsedHeader.expanded, 'false', `${label} exposes collapsed state`);
          assert.equal(collapsedHeader.display, 'flex', `${label} separates the title and count chip`);
          assert.equal(collapsedHeader.listStyle, 'none', `${label} suppresses the native disclosure marker`);
          assert.equal(collapsedHeader.markerContent, '""', `${label} suppresses the native disclosure marker`);
          assert.equal(collapsedHeader.gap, '10px', `${label} gives the count chip clear spacing`);
          assert.ok(collapsedHeader.headingToCountGap >= 8, `${label} count chip does not touch the title`);
          assert.ok(collapsedHeader.summaryRight - collapsedHeader.chevronRight < 2,
            `${label} aligns its single custom chevron at the right edge`);
          assert.equal(collapsedHeader.chevronCount, 1, `${label} renders one custom chevron`);
          if (viewportWidth === 375 && textSize === 'small') {
            const disclosure = prayerHistory.locator('.rhythm-history-view__logged-summary');
            await disclosure.focus();
            await disclosure.press('Enter');
            await prayerPage.waitForFunction(() => {
              const details = document.querySelector<HTMLDetailsElement>('.person-prayer-history__logged');
              return details?.open === true
                && details.querySelector('summary')?.getAttribute('aria-expanded') === 'true';
            });
            assert.equal(await disclosure.getAttribute('aria-expanded'), 'true',
              'Keyboard activation exposes expanded state.');
            await disclosure.press('Space');
            await prayerPage.waitForFunction(() => {
              const details = document.querySelector<HTMLDetailsElement>('.person-prayer-history__logged');
              return details?.open === false
                && details.querySelector('summary')?.getAttribute('aria-expanded') === 'false';
            });
            assert.equal(await disclosure.getAttribute('aria-expanded'), 'false',
              'Keyboard activation restores collapsed state.');
          }
          await prayerHistory.getByRole('button', { name: 'Logged prayers (3)' }).click();
          assert.equal(await prayerHistory.locator('.rhythm-history-view__logged-entry').count(), 3);
          const lifecycleLayout = await prayerHistory.evaluate(dialog => {
            const region = dialog.querySelector<HTMLElement>('.money-goal-dialog__scroll-region');
            const summary = dialog.querySelector<HTMLElement>('.person-prayer-history__summary');
            const loggedSection = dialog.querySelector<HTMLElement>('.person-prayer-history__logged');
            const logButton = dialog.querySelector<HTMLElement>('.person-prayer-history__log-button');
            const entries = [...dialog.querySelectorAll<HTMLElement>('.rhythm-history-view__logged-entry')];
            const actionButtons = [...dialog.querySelectorAll<HTMLElement>(
              '.person-prayer-history__logged .rhythm-history-view__entry-action'
            )];
            if (!region || !summary || !loggedSection || !logButton || entries.length !== 3 || actionButtons.length < 6) {
              throw new Error('Prayer detail needs its Health card and saved entry actions.');
            }
            const firstEntry = entries[0]!;
            const firstCopy = firstEntry.querySelector<HTMLElement>('.rhythm-history-view__logged-entry-copy');
            const firstTitle = firstCopy?.querySelector<HTMLElement>('strong');
            const firstActions = firstEntry.querySelector<HTMLElement>('.rhythm-history-view__logged-entry-actions');
            if (!firstCopy || !firstTitle || !firstActions) {
              throw new Error('Prayer log rows need a title, copy, and grouped actions.');
            }
            const originalTitle = firstTitle.textContent;
            firstTitle.textContent = 'Avery Brooks prayer reflection '.repeat(8);
            const firstCopyBounds = firstCopy.getBoundingClientRect();
            const firstActionsBounds = firstActions.getBoundingClientRect();
            const longTitleFits = firstTitle.scrollWidth <= firstTitle.clientWidth + 1;
            firstTitle.textContent = originalTitle;
            const loggedStyle = getComputedStyle(loggedSection);
            const entryStyle = getComputedStyle(firstEntry);
            const logButtonStyle = getComputedStyle(logButton);
            const titleBounds = firstTitle.getBoundingClientRect();
            const sectionBounds = loggedSection.getBoundingClientRect();
            return {
              viewportWidth: document.documentElement.clientWidth,
              documentWidth: document.documentElement.scrollWidth,
              scrollHeight: region.scrollHeight,
              clientHeight: region.clientHeight,
              summaryScrollWidth: summary.scrollWidth,
              summaryClientWidth: summary.clientWidth,
              loggedSurface: loggedStyle.backgroundColor,
              loggedBorder: loggedStyle.borderTopColor,
              entrySurface: entryStyle.backgroundColor,
              entryPadding: entryStyle.padding,
              logButton: {
                color: logButtonStyle.color,
                background: logButtonStyle.backgroundColor,
                border: logButtonStyle.borderTopColor,
                radius: logButtonStyle.borderTopLeftRadius
              },
              titleColor: getComputedStyle(loggedSection.querySelector(
                '.rhythm-history-view__logged-heading'
              )!).color,
              countSurface: getComputedStyle(loggedSection.querySelector(
                '.rhythm-history-view__logged-count'
              )!).backgroundColor,
              sectionBounds: { left: sectionBounds.left, right: sectionBounds.right },
              longTitleFits,
              longCopyBottom: firstCopyBounds.bottom,
              actionsTop: firstActionsBounds.top,
              actionColors: actionButtons.slice(0, 2).map(button => getComputedStyle(button).color),
              titleHeight: titleBounds.height,
              entryWidths: entries.map(entry => ({
                scroll: entry.scrollWidth,
                client: entry.clientWidth
              })),
              actions: actionButtons.map(button => {
                const bounds = button.getBoundingClientRect();
                return {
                  left: bounds.left,
                  right: bounds.right,
                  width: bounds.width,
                  height: bounds.height
                };
              })
            };
          });
          assert.equal(lifecycleLayout.viewportWidth, viewportWidth);
          assert.equal(lifecycleLayout.documentWidth, viewportWidth, `${label} must not overflow horizontally`);
          assert.equal(lifecycleLayout.loggedSurface, 'rgb(255, 255, 255)',
            `${label} logged section uses the neutral white card surface`);
          assert.equal(lifecycleLayout.loggedBorder, 'rgb(220, 228, 222)',
            `${label} logged section uses the neutral border`);
          assert.equal(lifecycleLayout.entrySurface, 'rgb(255, 255, 255)',
            `${label} Prayer log rows remain white`);
          assert.equal(lifecycleLayout.entryPadding, '10px 12px',
            `${label} Prayer log rows keep the shared card padding`);
          assert.equal(lifecycleLayout.logButton.background, 'rgb(255, 255, 255)',
            `${label} Log a prayer is a secondary action`);
          assert.equal(lifecycleLayout.logButton.border, 'rgb(210, 197, 223)',
            `${label} Log a prayer uses the Prayer purple border`);
          assert.equal(lifecycleLayout.logButton.color, 'rgb(112, 90, 141)',
            `${label} Log a prayer uses the Prayer purple text`);
          assert.equal(lifecycleLayout.logButton.radius, '10px',
            `${label} Log a prayer keeps the standard rounded-rectangle shape`);
          assert.equal(lifecycleLayout.titleColor, 'rgb(112, 90, 141)',
            `${label} the history title keeps a restrained purple accent`);
          assert.equal(lifecycleLayout.countSurface, 'rgb(240, 234, 245)',
            `${label} the count chip uses the light Prayer accent`);
          assert.ok(lifecycleLayout.longTitleFits, `${label} long text wraps instead of clipping`);
          assert.ok(lifecycleLayout.actionsTop >= lifecycleLayout.longCopyBottom - 1,
            `${label} edit/delete controls sit below long copy without crowding it`);
          assert.deepEqual(lifecycleLayout.actionColors, [
            'rgb(128, 98, 154)',
            'rgb(164, 56, 56)'
          ], `${label} edit remains purple and delete remains destructive red`);
          assert.ok(lifecycleLayout.scrollHeight > lifecycleLayout.clientHeight,
            `${label} remains vertically scrollable`);
          assert.ok(lifecycleLayout.summaryScrollWidth <= lifecycleLayout.summaryClientWidth + 1,
            `${label} summary must not clip`);
          assert.ok(lifecycleLayout.entryWidths.every(entry => entry.scroll <= entry.client + 1),
            `${label} logged-prayer text must wrap without clipping`);
          assert.ok(lifecycleLayout.actions.every(action =>
            action.width >= 44 && action.height >= 44 && action.left >= 0 && action.right <= viewportWidth
          ), `${label} log controls remain reachable touch targets`);
          await prayerHistory.getByRole('button', { name: 'Close prayer history' }).click();
        }
      }
      await prayerPage.setViewportSize({ width: 375, height: 844 });
      await setPreviewTextSize(prayerPage, 'large');
      await historyTrigger.click();
      const historyScrollMetrics = await historyScroll.evaluate(region => ({
        clientHeight: region.clientHeight,
        scrollHeight: region.scrollHeight
      }));
      assert.ok(historyScrollMetrics.scrollHeight > historyScrollMetrics.clientHeight,
        'Long synthetic Prayer history must scroll inside the full-screen dialog.');
      const chartScroll = prayerHistory.getByRole('region', {
        name: 'Prayer history chart; scroll horizontally for older dates'
      });
      const chartScrollMetrics = await chartScroll.evaluate(region => ({
        clientWidth: region.clientWidth,
        scrollWidth: region.scrollWidth
      }));
      assert.ok(chartScrollMetrics.scrollWidth > chartScrollMetrics.clientWidth,
        'Prayer chart should provide horizontal access to older history.');
      const prayerChartColors = await prayerHistory.evaluate(dialog => {
        const section = dialog.querySelector<HTMLElement>('.rhythm-history-view__chart-section');
        const chart = section?.querySelector<HTMLOListElement>('.rhythm-history-view__chart');
        const today = chart?.querySelector<HTMLElement>('li[data-today="true"]');
        const todayTrack = today?.querySelector<HTMLElement>('.rhythm-history-view__completion-track');
        const todayBar = today?.querySelector<HTMLElement>('.rhythm-history-view__completion-bar');
        const zero = chart?.querySelector<HTMLElement>(
          'li:not([data-today="true"]) .rhythm-history-view__completion-zero'
        );
        const neutralTrack = chart?.querySelector<HTMLElement>(
          'li:not([data-today="true"]) .rhythm-history-view__completion-track'
        );
        if (!section || !today || !todayTrack || !todayBar || !zero || !neutralTrack) {
          throw new Error('Prayer history must show Today, a recorded bar, a zero marker, and other-day tracks.');
        }
        return {
          theme: section.dataset.theme,
          today: {
            border: getComputedStyle(todayTrack).borderTopColor,
            labelColor: getComputedStyle(today.querySelector('time')!).color,
            bar: getComputedStyle(todayBar).backgroundColor
          },
          neutralTrack: getComputedStyle(neutralTrack).backgroundColor,
          zero: {
            background: getComputedStyle(zero).backgroundColor,
            color: getComputedStyle(zero).color
          }
        };
      });
      assert.equal(prayerChartColors.theme, 'prayer');
      assert.equal(prayerChartColors.today.border, 'rgb(112, 90, 141)');
      assert.equal(prayerChartColors.today.labelColor, 'rgb(112, 90, 141)');
      assert.equal(prayerChartColors.today.bar, 'rgb(128, 98, 154)');
      assert.equal(prayerChartColors.neutralTrack, 'rgb(240, 234, 245)');
      assert.equal(prayerChartColors.zero.background, 'rgb(222, 213, 231)');
      assert.equal(prayerChartColors.zero.color, 'rgb(143, 125, 161)');
      const responsiveChart = await chartScroll.evaluate(region => {
        const bounds = region.getBoundingClientRect();
        return {
          viewportWidth: document.documentElement.clientWidth,
          documentWidth: document.documentElement.scrollWidth,
          clientWidth: region.clientWidth,
          scrollWidth: region.scrollWidth,
          left: bounds.left,
          right: bounds.right
        };
      });
      assert.equal(responsiveChart.viewportWidth, 375);
      assert.equal(responsiveChart.documentWidth, 375,
        'Prayer chart at 375px must not overflow the page at enlarged text.');
      assert.ok(responsiveChart.scrollWidth > responsiveChart.clientWidth,
        'Prayer chart retains horizontal access to older dates at enlarged text.');
      assert.ok(responsiveChart.left >= 0 && responsiveChart.right <= 375,
        'Prayer chart remains within a 375px viewport.');
      await chartScroll.evaluate(region => { region.scrollLeft = 0; });
      assert.ok(await chartScroll.getByRole('listitem', { name: /prayer/ }).count() > 0);
      await historyScroll.evaluate(region => { region.scrollTop = region.scrollHeight; });
      assert.ok(await historyScroll.evaluate(region => region.scrollTop > 0));
      await prayerHistory.getByRole('button', { name: 'Close prayer history' }).click();
      await prayerPage.waitForFunction(
        expected => window.scrollY === expected
          && document.body.style.position === ''
          && document.body.style.top === '',
        scrollBeforeHistory
      );

      async function verifySuggestionDialog({
        title,
        closeLabel,
        opener,
        listSelector,
        lastItemSelector,
        open
      }: {
        title: string;
        closeLabel: string;
        opener: Locator;
        listSelector: string;
        lastItemSelector: string;
        open: () => Promise<void>;
      }) {
        const openerElement = await opener.elementHandle();
        if (!openerElement) throw new Error(`${title} must have a connected opener before browser verification.`);
        let mobileListScrollable = false;
        for (const textSize of ['small', 'medium', 'large'] as const) {
          await setPreviewTextSize(prayerPage, textSize);
          for (const width of [375, 390, 430, 1024, 1440] as const) {
            await prayerPage.setViewportSize({ width, height: 844 });
            await open();
            const dialog = prayerPage.getByRole('dialog', { name: title });
            await dialog.waitFor({ state: 'visible' });
            const layout = await dialog.evaluate((element, selectors) => {
              const list = element.querySelector<HTMLElement>(selectors.listSelector);
              const lastItem = element.querySelector<HTMLElement>(selectors.lastItemSelector);
              const heading = element.querySelector<HTMLElement>('.money-goal-dialog__surface > h2');
              const close = element.querySelector<HTMLElement>('.money-goal-dialog__close');
              const surface = element.querySelector<HTMLElement>('.money-goal-dialog__surface');
              if (!list || !lastItem || !heading || !close || !surface) {
                throw new Error('Suggestion dialog must expose its heading, close control, list, and final item.');
              }
              const bounds = (target: Element) => {
                const rect = target.getBoundingClientRect();
                return { top: rect.top, bottom: rect.bottom, left: rect.left, right: rect.right };
              };
              const headingBefore = bounds(heading);
              const closeBefore = bounds(close);
              const scrollable = list.scrollHeight > list.clientHeight + 1;
              if (scrollable) list.scrollTop = list.scrollHeight;
              const listBounds = bounds(list);
              const lastItemBounds = bounds(lastItem);
              const headingAfter = bounds(heading);
              const closeAfter = bounds(close);
              const dialogBounds = bounds(element);
              const style = getComputedStyle(element);
              const surfaceStyle = getComputedStyle(surface);
              return {
                viewportWidth: document.documentElement.clientWidth,
                viewportHeight: document.documentElement.clientHeight,
                documentWidth: document.documentElement.scrollWidth,
                dialog: {
                  ...dialogBounds,
                  width: dialogBounds.right - dialogBounds.left,
                  height: dialogBounds.bottom - dialogBounds.top,
                  radius: Number.parseFloat(style.borderTopLeftRadius)
                },
                surfacePadding: {
                  top: Number.parseFloat(surfaceStyle.paddingTop),
                  right: Number.parseFloat(surfaceStyle.paddingRight),
                  bottom: Number.parseFloat(surfaceStyle.paddingBottom),
                  left: Number.parseFloat(surfaceStyle.paddingLeft)
                },
                list: {
                  top: listBounds.top,
                  bottom: listBounds.bottom,
                  scrollable,
                  scrollTop: list.scrollTop
                },
                lastItemVisible: lastItemBounds.top >= listBounds.top - 1
                  && lastItemBounds.bottom <= listBounds.bottom + 1,
                headingStable: Math.abs(headingBefore.top - headingAfter.top) <= 1
                  && Math.abs(headingBefore.bottom - headingAfter.bottom) <= 1,
                closeStable: Math.abs(closeBefore.top - closeAfter.top) <= 1
                  && Math.abs(closeBefore.bottom - closeAfter.bottom) <= 1,
                headingAtTop: headingAfter.top >= dialogBounds.top,
                closeAtTop: closeAfter.top >= dialogBounds.top
                  && closeAfter.bottom <= dialogBounds.top + 88
              };
            }, { listSelector, lastItemSelector });

            assert.equal(layout.viewportWidth, width);
            assert.equal(layout.documentWidth, width,
              `${title} at ${width}px and ${textSize} text must not create page overflow.`);
            assert.ok(layout.lastItemVisible,
              `${title} must keep its final suggestion reachable after scrolling at ${width}px.`);
            assert.ok(layout.headingStable && layout.closeStable,
              `${title} heading and close control must remain fixed while its list scrolls.`);
            if (width <= 700) {
              assert.equal(layout.dialog.left, 0, `${title} should meet the left viewport edge on mobile.`);
              assert.equal(layout.dialog.top, 0, `${title} should start at the top of the mobile viewport.`);
              assert.equal(layout.dialog.width, width, `${title} should fill the mobile viewport width.`);
              assert.equal(layout.dialog.height, 844, `${title} should fill the mobile viewport height.`);
              assert.equal(layout.dialog.radius, 0, `${title} should have square outer corners on mobile.`);
              assert.ok(layout.surfacePadding.top >= 18 && layout.surfacePadding.left >= 16
                && layout.surfacePadding.right >= 16 && layout.surfacePadding.bottom >= 12,
              `${title} should keep its safe-area content insets.`);
              mobileListScrollable ||= layout.list.scrollable;
            } else {
              assert.ok(layout.dialog.left > 0 && layout.dialog.width < width,
                `${title} should retain its centered desktop panel.`);
              assert.ok(layout.dialog.radius > 0, `${title} should retain rounded desktop corners.`);
            }

            await dialog.getByRole('button', { name: closeLabel }).click();
            await dialog.waitFor({ state: 'detached' });
            await prayerPage.waitForFunction(target => document.activeElement === target, openerElement);
          }
        }
        assert.ok(mobileListScrollable, `${title} should provide a scrollable list on mobile.`);
      }

      await prayerPage.goto(`${baseUrl}/app-preview.html?identity=dashboard`);
      await prayerPage.setViewportSize({ width: 1280, height: 900 });
      const areasNavigation = prayerPage.getByRole('navigation', { name: 'Areas' });
      await areasNavigation.waitFor();
      await areasNavigation.getByRole('button', { name: 'Faith' }).click();
      await prayerPage.getByRole('tab', { name: 'Rhythms' }).click();
      await verifySuggestionDialog({
        title: 'Faith Foundation suggestions',
        closeLabel: 'Close Faith Foundation suggestions',
        opener: prayerPage.getByRole('button', { name: 'Suggestions' }),
        listSelector: '.rhythm-suggestion-picker__scroll',
        lastItemSelector: '.rhythm-suggestion-picker__group:last-child .rhythm-suggestion-picker__row:last-child',
        open: () => prayerPage.getByRole('button', { name: 'Suggestions' }).click()
      });

      await setPreviewTextSize(prayerPage, 'large');
      const previewBeforeFaithDraft = await prayerPage.evaluate(key =>
        window.localStorage.getItem(key), prayerStorageKey);
      await prayerPage.setViewportSize({ width: 375, height: 520 });
      const faithSuggestionsOpener = prayerPage.getByRole('button', { name: 'Suggestions' });
      await faithSuggestionsOpener.click();
      const faithPicker = prayerPage.getByRole('dialog', { name: 'Faith Foundation suggestions' });
      const faithList = faithPicker.locator('.rhythm-suggestion-picker__scroll');
      const initialFaithScroll = await faithList.evaluate(list => {
        list.scrollTop = list.scrollHeight;
        return list.scrollTop;
      });
      assert.ok(initialFaithScroll > 0, 'Faith suggestions should scroll to the final item in a keyboard-constrained viewport.');
      const finalFaithRow = faithList.locator(
        '.rhythm-suggestion-picker__group:last-child .rhythm-suggestion-picker__row:last-child'
      );
      await finalFaithRow.getByRole('button', { name: 'Add' }).click();
      const faithEditor = prayerPage.getByRole('dialog', { name: 'Add Rhythm' });
      await faithEditor.waitFor({ state: 'visible' });
      const cancelRhythm = faithEditor.getByRole('button', { name: 'Cancel' }).last();
      await cancelRhythm.scrollIntoViewIfNeeded();
      const cancelBounds = await cancelRhythm.evaluate(button => {
        const rect = button.getBoundingClientRect();
        return { top: rect.top, bottom: rect.bottom, viewportHeight: document.documentElement.clientHeight };
      });
      assert.ok(cancelBounds.top >= 0 && cancelBounds.bottom <= cancelBounds.viewportHeight,
        'Rhythm editor footer actions should remain reachable in a reduced-height mobile viewport.');
      await cancelRhythm.click();
      await faithEditor.waitFor({ state: 'detached' });
      await faithPicker.waitFor({ state: 'visible' });
      const restoredFaithScroll = await faithList.evaluate(list => list.scrollTop);
      assert.ok(restoredFaithScroll > 0,
        'Canceling the Rhythm editor should restore the Faith suggestion list and its scroll position.');
      await faithPicker.getByRole('button', { name: 'Close Faith Foundation suggestions' }).click();
      await faithPicker.waitFor({ state: 'detached' });
      await prayerPage.waitForFunction(() =>
        document.activeElement instanceof HTMLElement
          && document.activeElement.textContent?.includes('Suggestions'));
      assert.equal(await prayerPage.evaluate(key => window.localStorage.getItem(key), prayerStorageKey),
        previewBeforeFaithDraft,
        'Opening and canceling synthetic suggestion drafts must not change the stored fixture.');

      await prayerPage.setViewportSize({ width: 1280, height: 900 });
      await areasNavigation.getByRole('button', { name: 'Health & Fitness' }).click();
      await prayerPage.getByRole('tab', { name: 'Foundations' }).click();
      await prayerPage.getByRole('button', { name: /Open Strength .* details/ }).click();
      await prayerPage.getByRole('tab', { name: 'Workouts' }).click();
      await verifySuggestionDialog({
        title: 'Add workout',
        closeLabel: 'Close Add workout',
        opener: prayerPage.getByRole('button', { name: 'Add workout' }),
        listSelector: '.strength-workout-suggestions__list',
        lastItemSelector: '.strength-workout-suggestions__list .strength-workout-suggestion:last-child',
        open: () => prayerPage.getByRole('button', { name: 'Add workout' }).click()
      });

      await prayerPage.getByRole('button', { name: 'All Foundations' }).click();
      await prayerPage.getByRole('button', { name: /Open Flexibility .* details/ }).click();
      await prayerPage.getByRole('tab', { name: 'Routines' }).click();
      await verifySuggestionDialog({
        title: 'Add routine',
        closeLabel: 'Close Add routine',
        opener: prayerPage.getByRole('button', { name: 'Add routine' }),
        listSelector: '.strength-workout-suggestions__list',
        lastItemSelector: '.strength-workout-suggestions__list .strength-workout-suggestion:last-child',
        open: () => prayerPage.getByRole('button', { name: 'Add routine' }).click()
      });

      assert.deepEqual(prayerClassicRequests, [], 'Prayer React pages must not request tend.css.');
      await prayerContext.close();

      const doneRowsFixture = createEmptyPreviewData();
      const today = localDateString(new Date());
      const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
      const localNow = Object.fromEntries(new Intl.DateTimeFormat('en-US', {
        timeZone,
        hour: '2-digit',
        minute: '2-digit',
        hourCycle: 'h23'
      }).formatToParts(new Date()).map(part => [part.type, part.value]));
      const localTime = `${localNow.hour}:${localNow.minute}`;
      const completedAt = localDateTimeInZone(today, localTime, timeZone).toISOString();
      const doneRhythms = [
        {
          id: 'user-rhythm-00000000-0000-4000-8000-000000000101',
          title: 'Midday walk',
          completedAt,
          localTime
        },
        {
          id: 'user-rhythm-00000000-0000-4000-8000-000000000102',
          title: 'Synthetic evening check-in with a deliberately long title',
          completedAt,
          localTime
        }
      ] as const;
      doneRowsFixture.todayView = 'all-today';
      doneRowsFixture.savedRhythms = doneRhythms.map(({ id, title }) => ({
        id,
        title,
        cadence: 'Daily',
        timeLabel: 'Anytime',
        automation: 'manual' as const,
        status: 'Due today' as const,
        personIds: [],
        categoryIds: ['faith'],
        primaryFoundationId: 'faith-prayer',
        schedule: { frequency: 'daily' as const }
      }));
      doneRowsFixture.completedRhythmIds = doneRhythms.map(rhythm => rhythm.id);
      doneRowsFixture.rhythmHistoryIds = doneRhythms.map(rhythm => rhythm.id);
      doneRowsFixture.datedRhythmCompletions = doneRhythms.map(rhythm => ({
        id: `${rhythm.id}-completion`,
        rhythmId: rhythm.id,
        effectiveDate: today,
        localTime: rhythm.localTime,
        timeZone,
        completedAt: rhythm.completedAt,
        recordedAt: rhythm.completedAt
      }));
      doneRowsFixture.activeRhythmCompletions = doneRhythms.map(rhythm => ({
        rhythmId: rhythm.id,
        completionId: `${rhythm.id}-completion`
      }));
      const doneRowsEnvelope = createPreviewEnvelope(doneRowsFixture);
      const doneRowsValidation = parsePreviewBackup(JSON.stringify(doneRowsEnvelope), today);
      if (!doneRowsValidation.valid) {
        throw new Error(`Synthetic done-row fixture is invalid: ${doneRowsValidation.message}`);
      }
      const doneRowsStorageKey = `${PREVIEW_ACCOUNT_STORAGE_PREFIX}:c0000000-0000-4000-8000-000000000003`;
      const doneContext = await browser.newContext({ viewport: { width: 375, height: 844 } });
      await doneContext.addInitScript(({ key, value }) => {
        const session = {
          user: {
            id: 'c0000000-0000-4000-8000-000000000003',
            email: 'browser-test@example.test'
          }
        };
        Object.assign(window, {
          supabase: {
            createClient: () => ({
              auth: {
                onAuthStateChange(callback: (event: string, value: typeof session) => void) {
                  callback('INITIAL_SESSION', session);
                  return { data: { subscription: { unsubscribe() {} } } };
                },
                async signInWithPassword() { return { error: null, data: { session } }; },
                async resetPasswordForEmail() { return { error: null }; },
                async updateUser() { return { error: null }; },
                async signOut() { return { error: null }; }
              }
            })
          }
        });
        window.localStorage.setItem(key, value);
      }, {
        key: doneRowsStorageKey,
        value: JSON.stringify(doneRowsEnvelope)
      });
      const donePage = await doneContext.newPage();
      const doneRowsClassicRequests: string[] = [];
      await donePage.route('**/tend.css', async route => {
        doneRowsClassicRequests.push(route.request().url());
        await route.abort();
      });
      await donePage.route('https://cdn.jsdelivr.net/**', route => route.abort());
      await donePage.route('https://fonts.googleapis.com/**', route => route.abort());
      await donePage.route('https://fonts.gstatic.com/**', route => route.abort());
      await donePage.goto(`${baseUrl}/app-preview.html?identity=dashboard`);
      await donePage.locator('.home-dashboard').waitFor();
      const doneRows = donePage.locator('.tended-rhythm-done-row');
      await donePage.waitForTimeout(500);
      if (await doneRows.count() !== 2) {
        const fixtureState = await donePage.evaluate(key => ({
          bodyText: document.body.innerText.slice(0, 1600),
          storedFixture: window.localStorage.getItem(key) !== null,
          todayText: document.querySelector('.today-plan-section')?.textContent?.slice(0, 500) ?? null
        }), doneRowsStorageKey);
        throw new Error(`Synthetic done-row fixture did not render two rows: ${JSON.stringify(fixtureState)}`);
      }
      const collapsedTimeframeGroups = donePage.locator(
        '.today-plan-section .today-timeframe-header__disclosure[aria-expanded="false"]'
      );
      while (await collapsedTimeframeGroups.count() > 0) {
        await collapsedTimeframeGroups.first().click();
      }

      for (const textSize of ['small', 'medium', 'large'] as const) {
        await setPreviewTextSize(donePage, textSize);
        for (const viewportWidth of [375, 390, 430] as const) {
          await donePage.setViewportSize({ width: viewportWidth, height: 844 });
          const layout = await donePage.evaluate(() => {
            const rows = [...document.querySelectorAll<HTMLElement>('.tended-rhythm-done-row')];
            const first = rows[0];
            const second = rows[1];
            const firstItem = first?.closest<HTMLElement>('[data-tended-rhythm-item]');
            const secondItem = second?.closest<HTMLElement>('[data-tended-rhythm-item]');
            const itemGroup = firstItem?.parentElement;
            const check = first?.querySelector<HTMLElement>('.tended-rhythm-done-row__check');
            const title = second?.querySelector<HTMLElement>('.tended-rhythm-done-row__title');
            const time = second?.querySelector<HTMLElement>('.tended-rhythm-done-row__time');
            if (!first || !second || !firstItem || !secondItem || !itemGroup
              || itemGroup !== secondItem.parentElement || !check || !title || !time) {
              throw new Error('The synthetic Today fixture must render two compact tended rows.');
            }
            const bounds = (element: HTMLElement) => {
              const rect = element.getBoundingClientRect();
              return { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom, width: rect.width, height: rect.height };
            };
            const firstBounds = bounds(first);
            const rowStyle = getComputedStyle(first);
            const titleStyle = getComputedStyle(title);
            const timeStyle = getComputedStyle(time);
            return {
              viewportWidth: document.documentElement.clientWidth,
              documentWidth: document.documentElement.scrollWidth,
              rowCount: rows.length,
              row: {
                ...firstBounds,
                padding: rowStyle.padding,
                borderTopWidth: rowStyle.borderTopWidth,
                borderTopStyle: rowStyle.borderTopStyle,
                borderTopColor: rowStyle.borderTopColor,
                borderRadius: rowStyle.borderTopLeftRadius,
                background: rowStyle.backgroundColor,
                gap: getComputedStyle(itemGroup).rowGap
              },
              check: bounds(check),
              title: {
                ...bounds(title),
                fontSize: titleStyle.fontSize,
                fontWeight: titleStyle.fontWeight,
                whiteSpace: titleStyle.whiteSpace,
                textOverflow: titleStyle.textOverflow,
                overflowWrap: titleStyle.overflowWrap
              },
              time: {
                ...bounds(time),
                fontSize: timeStyle.fontSize,
                whiteSpace: timeStyle.whiteSpace
              },
              hasSeparateDoneRowsSection: Boolean(document.querySelector('.tended-rhythm-done-rows')),
              hasSeparateDoneRowsHeading: [...document.querySelectorAll('h1,h2,h3,h4,h5,h6')]
                .some(heading => heading.textContent?.trim() === 'Tended today')
            };
          });
          assert.equal(layout.viewportWidth, viewportWidth);
          assert.equal(layout.documentWidth, viewportWidth,
            `Tended rows must not create horizontal overflow at ${viewportWidth}px / ${textSize}.`);
          assert.equal(layout.rowCount, 2);
          assert.equal(layout.row.left >= 0 && layout.row.right <= viewportWidth, true);
          assert.equal(layout.row.padding, '11px 14px');
          assert.equal(layout.row.borderTopWidth, '1px');
          assert.equal(layout.row.borderTopStyle, 'solid');
          assert.equal(layout.row.borderRadius, '14px');
          assert.equal(layout.row.background, 'rgb(255, 255, 255)');
          assert.equal(layout.row.gap, '16px');
          assert.equal(layout.check.width, 24);
          assert.equal(layout.check.height, 24);
          assert.equal(layout.title.whiteSpace, 'normal');
          assert.equal(layout.title.textOverflow, 'clip');
          assert.equal(layout.title.overflowWrap, 'anywhere');
          assert.equal(layout.time.whiteSpace, 'nowrap');
          assert.equal(layout.hasSeparateDoneRowsSection, false);
          assert.equal(layout.hasSeparateDoneRowsHeading, false);
        }
      }
      assert.deepEqual(doneRowsClassicRequests, [], 'Done-row React pages must not request tend.css.');
      await doneContext.close();

      const rotationFixture = createEmptyPreviewData();
      rotationFixture.strength.savedWorkouts = [
        {
          id: 'rotation-monday',
          name: 'Strength workout for Monday training',
          muscleIds: ['abs'],
          sharedWith: []
        },
        {
          id: 'rotation-wednesday',
          name: 'Strength workout for Wednesday training',
          muscleIds: ['abs'],
          sharedWith: []
        },
        {
          id: 'rotation-friday',
          name: 'Strength workout for Friday training',
          muscleIds: ['abs'],
          sharedWith: []
        }
      ];
      const rotationEnvelope = createPreviewEnvelope(rotationFixture);
      const rotationValidation = parsePreviewBackup(JSON.stringify(rotationEnvelope), today);
      if (!rotationValidation.valid) {
        throw new Error(`Synthetic workout rotation fixture is invalid: ${rotationValidation.message}`);
      }
      const rotationStorageKey = `${PREVIEW_ACCOUNT_STORAGE_PREFIX}:c0000000-0000-4000-8000-000000000003`;
      const rotationContext = await browser.newContext({
        viewport: { width: 375, height: 844 },
        hasTouch: true
      });
      await rotationContext.addInitScript(({ key, value }) => {
        const session = {
          user: {
            id: 'c0000000-0000-4000-8000-000000000003',
            email: 'browser-test@example.test'
          }
        };
        Object.assign(window, {
          supabase: {
            createClient: () => ({
              auth: {
                onAuthStateChange(callback: (event: string, value: typeof session) => void) {
                  callback('INITIAL_SESSION', session);
                  return { data: { subscription: { unsubscribe() {} } } };
                },
                async signInWithPassword() { return { error: null, data: { session } }; },
                async resetPasswordForEmail() { return { error: null }; },
                async updateUser() { return { error: null }; },
                async signOut() { return { error: null }; }
              }
            })
          }
        });
        window.localStorage.setItem(key, value);
      }, {
        key: rotationStorageKey,
        value: JSON.stringify(rotationEnvelope)
      });
      const rotationPage = await rotationContext.newPage();
      await rotationPage.route('https://cdn.jsdelivr.net/**', route => route.abort());
      await rotationPage.route('https://fonts.googleapis.com/**', route => route.abort());
      await rotationPage.route('https://fonts.gstatic.com/**', route => route.abort());
      await rotationPage.goto(`${baseUrl}/app-preview.html?identity=dashboard`);
      await rotationPage.locator('.home-dashboard').waitFor();
      await rotationPage.locator('button.menu-area')
        .filter({ hasText: 'Health & Fitness' })
        .click();
      await rotationPage.getByRole('tab', { name: 'Rhythms' }).click();
      await setPreviewTextSize(rotationPage, 'large');
      await rotationPage.getByRole('button', { name: 'Add Rhythm' }).click();
      const optionalActivityEditor = rotationPage.getByRole('dialog', { name: 'Add Rhythm' });
      const activityTrigger = optionalActivityEditor.getByRole('combobox', {
        name: 'Fitness activity (optional): None — Tend normally'
      });
      const activityFooter = optionalActivityEditor.locator('.profile-editor-actions');
      for (const viewportWidth of [320, 375, 390, 430] as const) {
        await rotationPage.setViewportSize({ width: viewportWidth, height: 844 });
        await activityTrigger.click();
        const activityMenu = rotationPage.getByRole('listbox', { name: 'Fitness activity (optional)' });
        const lastActivityOption = activityMenu.getByRole('option', { name: 'Stretch routine' });
        await rotationPage.keyboard.press('End');
        const menuLayout = await lastActivityOption.evaluate(option => {
          const menu = option.closest<HTMLElement>('[role="listbox"]');
          if (!menu) throw new Error('The Fitness activity listbox is missing.');
          const menuBounds = menu.getBoundingClientRect();
          const optionBounds = option.getBoundingClientRect();
          const trigger = document.activeElement;
          const footer = document.querySelector<HTMLElement>(
            '.money-goal-dialog--rhythm-editor .profile-editor-actions'
          );
          const footerBounds = footer?.getBoundingClientRect();
          if (!footerBounds) throw new Error('The Rhythm editor footer is missing.');
          return {
            viewportWidth: document.documentElement.clientWidth,
            documentWidth: document.documentElement.scrollWidth,
            menu: {
              top: menuBounds.top,
              bottom: menuBounds.bottom,
              left: menuBounds.left,
              right: menuBounds.right,
              scrollHeight: menu.scrollHeight,
              clientHeight: menu.clientHeight,
              overflowY: getComputedStyle(menu).overflowY,
              parentIsDialog: menu.parentElement?.matches('dialog') ?? false
            },
            footer: { top: footerBounds.top, bottom: footerBounds.bottom },
            option: {
              top: optionBounds.top,
              bottom: optionBounds.bottom,
              focused: trigger === option
            }
          };
        });
        assert.equal(menuLayout.viewportWidth, viewportWidth);
        assert.equal(menuLayout.documentWidth, viewportWidth,
          `Fitness activity menu must not create horizontal overflow at ${viewportWidth}px / large text.`);
        assert.equal(menuLayout.menu.parentIsDialog, true,
          'The shared select menu must remain in the dialog top layer.');
        assert.ok(menuLayout.menu.left >= 0 && menuLayout.menu.right <= viewportWidth);
        assert.ok(menuLayout.menu.bottom <= menuLayout.footer.top + 1,
          `Fitness activity options must stay above the footer at ${viewportWidth}px.`);
        assert.ok(menuLayout.option.focused && menuLayout.option.top >= menuLayout.menu.top - 1
          && menuLayout.option.bottom <= menuLayout.menu.bottom + 1,
        `The final Fitness activity option must be keyboard reachable at ${viewportWidth}px.`);
        assert.ok(['auto', 'scroll'].includes(menuLayout.menu.overflowY));

        await rotationPage.keyboard.press('Enter');
        await optionalActivityEditor.getByRole('combobox', {
          name: 'Fitness activity (optional): Stretch routine'
        }).waitFor();
        await optionalActivityEditor.getByRole('combobox', {
          name: 'Fitness activity (optional): Stretch routine'
        }).click();
        const touchMenu = rotationPage.getByRole('listbox', { name: 'Fitness activity (optional)' });
        const touchOption = touchMenu.getByRole('option', { name: 'Stretch routine' });
        await touchOption.tap();
        await optionalActivityEditor.getByRole('combobox', {
          name: 'Fitness activity (optional): Stretch routine'
        }).waitFor();
        await optionalActivityEditor.getByRole('combobox', {
          name: 'Fitness activity (optional): Stretch routine'
        }).click();
        await rotationPage.keyboard.press('Home');
        await rotationPage.keyboard.press('Enter');
        await activityTrigger.waitFor();

        const footerLayout = await activityFooter.evaluate(footer => {
          const surface = footer.closest('dialog.money-goal-dialog--rhythm-editor');
          const scroll = footer.closest('form')?.querySelector<HTMLElement>('.rhythm-editor__scroll');
          const bounds = footer.getBoundingClientRect();
          const surfaceBounds = surface?.getBoundingClientRect();
          const scrollBounds = scroll?.getBoundingClientRect();
          const buttons = [...footer.querySelectorAll<HTMLButtonElement>('.btn')].map(button => {
            const rect = button.getBoundingClientRect();
            return { top: rect.top, bottom: rect.bottom, height: rect.height };
          });
          if (!surfaceBounds || !scrollBounds) throw new Error('The shared Rhythm editor layout is incomplete.');
          return {
            left: bounds.left,
            right: bounds.right,
            top: bounds.top,
            bottom: bounds.bottom,
            background: getComputedStyle(footer).backgroundColor,
            surfaceBackground: getComputedStyle(surface!).backgroundColor,
            surface: { left: surfaceBounds.left, right: surfaceBounds.right },
            scrollBottom: scrollBounds.bottom,
            buttons
          };
        });
        assert.ok(footerLayout.left >= footerLayout.surface.left
          && footerLayout.right <= footerLayout.surface.right,
        `The shared editor footer must fit its surface at ${viewportWidth}px.`);
        assert.ok(footerLayout.scrollBottom <= footerLayout.top + 1,
          `Editor content must scroll clear of the footer at ${viewportWidth}px.`);
        assert.equal(footerLayout.background, footerLayout.surfaceBackground,
          `The editor footer must match its surface at ${viewportWidth}px.`);
        assert.equal(footerLayout.buttons.length, 2);
        assert.ok(footerLayout.buttons.every(button => button.height >= 44
          && button.top >= footerLayout.top && button.bottom <= footerLayout.bottom),
        `Editor actions must remain tappable inside the footer at ${viewportWidth}px.`);
        assert.equal(await optionalActivityEditor.getByRole('combobox', { name: 'Workout' }).count(), 0,
          'None must not expose the workout-specific editor.');
      }
      await optionalActivityEditor.getByRole('button', { name: 'Cancel' }).click();
      await optionalActivityEditor.waitFor({ state: 'detached' });

      for (const textSize of ['small', 'medium', 'large'] as const) {
        await setPreviewTextSize(rotationPage, textSize);
        await rotationPage.getByRole('button', { name: 'Add Rhythm' }).click();
        await rotationPage.getByRole('combobox', {
          name: 'Fitness activity (optional): None — Tend normally'
        }).click();
        await rotationPage.getByRole('option', { name: 'Workout', exact: true }).click();
        await rotationPage.getByRole('combobox', { name: 'Recommended Workout' }).click();
        await rotationPage.getByRole('option', { name: 'Workout rotation' }).click();
        for (const name of [
          'Strength workout for Monday training',
          'Strength workout for Wednesday training',
          'Strength workout for Friday training'
        ]) {
          await rotationPage.getByRole('checkbox', { name }).click();
        }
        await rotationPage.getByRole('button', {
          name: 'Move Strength workout for Friday training up'
        }).click();
        assert.deepEqual(
          await rotationPage.locator('.rhythm-editor__rotation-order li > span:first-child').allTextContents(),
          [
            'Strength workout for Monday training',
            'Strength workout for Friday training',
            'Strength workout for Wednesday training'
          ]
        );
        for (const viewportWidth of [375, 390, 430] as const) {
          await rotationPage.setViewportSize({ width: viewportWidth, height: 844 });
          const layout = await rotationPage.locator('.rhythm-editor__rotation-setup').evaluate(element => {
            const setup = element.getBoundingClientRect();
            const rows = [...element.querySelectorAll<HTMLElement>('.rhythm-editor__rotation-order li')];
            return {
              viewportWidth: document.documentElement.clientWidth,
              documentWidth: document.documentElement.scrollWidth,
              textSize: document.querySelector('.tend-app-preview')?.getAttribute('data-text-size'),
              setup: {
                left: setup.left,
                right: setup.right,
                width: element.clientWidth,
                scrollWidth: element.scrollWidth
              },
              rows: rows.map(row => {
                const bounds = row.getBoundingClientRect();
                const name = row.querySelector<HTMLElement>('span:first-child')!.getBoundingClientRect();
                const actions = row.querySelector<HTMLElement>('.rhythm-editor__rotation-order-actions')!.getBoundingClientRect();
                const buttons = [...row.querySelectorAll<HTMLButtonElement>('button')].map(button => {
                  const rect = button.getBoundingClientRect();
                  return { left: rect.left, right: rect.right };
                });
                return {
                  left: bounds.left,
                  right: bounds.right,
                  name: { left: name.left, right: name.right, bottom: name.bottom },
                  actions: { left: actions.left, right: actions.right, top: actions.top },
                  buttons
                };
              })
            };
          });
          assert.equal(layout.viewportWidth, viewportWidth);
          assert.equal(layout.documentWidth, viewportWidth,
            `Workout rotation must not create horizontal page overflow at ${viewportWidth}px / ${textSize}.`);
          assert.equal(layout.textSize, textSize);
          assert.ok(layout.setup.scrollWidth <= layout.setup.width + 1,
            `Workout rotation setup must fit at ${viewportWidth}px / ${textSize}.`);
          for (const row of layout.rows) {
            assert.ok(row.left >= layout.setup.left - 1 && row.right <= layout.setup.right + 1);
            assert.ok(row.actions.right <= row.right + 1);
            for (const button of row.buttons) {
              assert.ok(button.left >= row.actions.left - 1 && button.right <= row.actions.right + 1);
            }
            if (row.actions.top >= row.name.bottom - 1) {
              assert.ok(row.name.bottom <= row.actions.top + 2);
            } else {
              assert.ok(row.name.right <= row.actions.left + 2);
            }
          }
        }
        await rotationPage.getByRole('button', { name: 'Cancel' }).click();
      }
      await rotationContext.close();

      assert.deepEqual(classicCssRequests, [], 'React pages must not request tend.css.');
      await context.close();
    }

    await verifyFoundationAlignmentAndDialogScrolling(browser, baseUrl);
    await verifyDatingSuggestionPickerResponsiveLayout(browser);
    await verifyTodayNowEmptyStateResponsiveLayout(browser);
    await verifyRhythmActivityMetadataResponsiveLayout(browser);
    await verifyFocusPageResponsiveLayout(browser);
    await verifyPeopleResponsiveLayout(browser);
    await verifyRhythmConnectionIndicatorLayout(browser);
    await verifyRhythmPeopleResponsiveLayout(browser);
    await verifyConnectionHistoryRowResponsiveLayout(browser);
    await verifyRhythmConnectionCheckboxPalette(browser);
    await verifyRhythmLogDialogResponsiveLayout(browser);
    await verifyRecommendedWorkoutChooserLayout(browser);
    await verifyCalendarSettingsResponsiveLayout(browser);
    console.log('Browser CSS contract passed: sign-in and dashboard layouts render without tend.css.');
  } finally {
    await browser?.close();
    await new Promise<void>(resolve => catalogServer.close(() => resolve()));
    if (previewServer?.pid && previewServer.exitCode === null && previewServer.signalCode === null) {
      previewServer.kill('SIGKILL');
    }
    await rm(outputDirectory, { recursive: true, force: true });
    await rm(catalogOutputDirectory, { recursive: true, force: true });
  }
}

await main();
