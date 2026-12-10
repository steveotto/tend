import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launchTestBrowser } from './browser-runtime.ts';

const previewDirectory = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const [tokens, styles] = await Promise.all([
  readFile(path.resolve(previewDirectory, 'public/brand/tend-tokens.css'), 'utf8'),
  readFile(path.resolve(previewDirectory, 'src/styles.css'), 'utf8')
]);
const browser = await launchTestBrowser();
const page = await browser.newPage({ viewport: { width: 320, height: 844 } });

try {
  await page.setContent(`
    <div id="root">
      <main class="tend-app-preview">
        <section class="rhythm-history-view__score-section rhythm-history-view__card" aria-label="Health summary">
          <section class="health-score-breakdown rhythm-history-view__score-card" aria-label="Health score summary">
            <header class="health-score-breakdown__header">
              <h3>Health</h3>
              <span class="green score-number-badge">77</span>
              <button type="button" class="rhythm-history-view__score-info" aria-label="Show Health scoring explanation">
                <svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="6"></circle></svg>
              </button>
            </header>
            <div class="health-score-meter"><span class="health-score-meter__fill"></span></div>
            <button type="button" class="health-score-breakdown__measure-toggle" aria-label="Show Health Consistency and On Track breakdown">
              <svg viewBox="0 0 12 12" aria-hidden="true"><path d="M2 4l4 4 4-4"></path></svg>
            </button>
          </section>
        </section>
        <section class="health-info-summary-card" aria-label="Standalone Health summary">
          <h2>Health</h2>
        </section>
        <section class="strength-rest-timer" aria-label="Rest timer">
          <div class="strength-rest-timer__top">
            <div><p class="strength-rest-timer__eyebrow">Rest timer</p><h3>Between sets</h3></div>
          </div>
          <div class="strength-rest-timer__clock-wrap">
            <button type="button" class="strength-rest-timer__clock-action">
              <strong class="strength-rest-timer__clock">01:30</strong>
              <span><span class="strength-rest-timer__clock-status">Paused</span><br>
                <span class="strength-rest-timer__message">Tap to resume</span></span>
            </button>
            <button type="button" class="strength-rest-timer__options-trigger" aria-label="Rest timer settings">
              <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8"></circle></svg>
            </button>
          </div>
        </section>
        <section class="strength-guided__exercise-timer" aria-label="Warmup timer">
          <p>Warmup · 10 minutes · Paused</p>
          <strong>09:58</strong>
          <div class="strength-guided__timer-actions">
            <button type="button" class="btn mini">Resume warmup</button>
            <button type="button" class="btn mini ghost">Finish warmup</button>
            <button type="button" class="btn mini ghost">Skip warmup</button>
          </div>
        </section>
      </main>
    </div>
  `);
  await page.addStyleTag({ content: tokens });
  await page.addStyleTag({ content: styles });

  for (const [textSize, scale] of [
    ['small', 0.875],
    ['medium', 1],
    ['large', 1.125]
  ] as const) {
    await page.locator('.tend-app-preview').evaluate((element, value) => {
      element.style.setProperty('--app-text-scale', String(value));
    }, scale);
    const palette = await page.evaluate(() => {
      const style = (selector: string) => {
        const element = document.querySelector<HTMLElement>(selector);
        if (!element) throw new Error(`Styling fixture is missing ${selector}.`);
        return getComputedStyle(element);
      };
      return {
        outerHealthBorder: style('.rhythm-history-view__score-section').borderTopWidth,
        outerHealthRadius: style('.rhythm-history-view__score-section').borderTopLeftRadius,
        outerHealthSurface: style('.rhythm-history-view__score-section').backgroundColor,
        outerHealthShadow: style('.rhythm-history-view__score-section').boxShadow,
        nestedHealthBorder: style('.rhythm-history-view__score-section > .rhythm-history-view__score-card').borderTopWidth,
        nestedHealthRadius: style('.rhythm-history-view__score-section > .rhythm-history-view__score-card').borderTopLeftRadius,
        nestedHealthSurface: style('.rhythm-history-view__score-section > .rhythm-history-view__score-card').backgroundColor,
        nestedHealthShadow: style('.rhythm-history-view__score-section > .rhythm-history-view__score-card').boxShadow,
        standaloneHealthBorder: style('section[aria-label="Standalone Health summary"]').borderTopWidth,
        standaloneHealthRadius: style('section[aria-label="Standalone Health summary"]').borderTopLeftRadius,
        restSurface: style('.strength-rest-timer__clock-wrap').backgroundColor,
        restClock: style('.strength-rest-timer__clock').color,
        restStatus: style('.strength-rest-timer__clock-status').color,
        restLabel: style('.strength-rest-timer__eyebrow').color,
        restSettingsSurface: style('.strength-rest-timer__options-trigger').backgroundColor,
        warmupSurface: style('.strength-guided__exercise-timer').backgroundColor,
        warmupClock: style('.strength-guided__exercise-timer > strong').color,
        warmupStatus: style('.strength-guided__exercise-timer > p').color,
        textSize: getComputedStyle(document.querySelector('.strength-guided__exercise-timer > p')!).fontSize,
        timerOverflow: [...document.querySelectorAll<HTMLElement>(
          '.strength-rest-timer, .strength-guided__exercise-timer'
        )].some(timer => timer.scrollWidth > timer.clientWidth + 1),
        pageOverflow: document.documentElement.scrollWidth > document.documentElement.clientWidth,
        overflowElements: [...document.querySelectorAll<HTMLElement>(
          '.strength-rest-timer, .strength-rest-timer *, .strength-guided__exercise-timer, .strength-guided__exercise-timer *'
        )].filter(element => element.scrollWidth > element.clientWidth + 1).map(element => ({
          className: element.className,
          scrollWidth: element.scrollWidth,
          clientWidth: element.clientWidth,
          bounds: element.getBoundingClientRect().toJSON()
        }))
      };
    });
    assert.deepEqual(palette, {
      outerHealthBorder: '1px',
      outerHealthRadius: `${18 * scale}px`,
      outerHealthSurface: 'rgb(255, 255, 255)',
      outerHealthShadow: 'none',
      nestedHealthBorder: '0px',
      nestedHealthRadius: '0px',
      nestedHealthSurface: 'rgba(0, 0, 0, 0)',
      nestedHealthShadow: 'none',
      standaloneHealthBorder: '1px',
      standaloneHealthRadius: `${20 * scale}px`,
      restSurface: 'rgb(17, 25, 21)',
      restClock: 'rgb(255, 157, 66)',
      restStatus: 'rgb(255, 157, 66)',
      restLabel: 'rgb(156, 76, 15)',
      restSettingsSurface: 'rgb(32, 42, 36)',
      warmupSurface: 'rgb(17, 25, 21)',
      warmupClock: 'rgb(255, 157, 66)',
      warmupStatus: 'rgb(227, 233, 228)',
      textSize: textSize === 'small' ? '11.48px' : textSize === 'medium' ? '13.12px' : '14.76px',
      timerOverflow: false,
      pageOverflow: false,
      overflowElements: []
    }, `Nested Health and workout timer styling must hold at ${textSize} text size.`);
  }
  console.log('Nested Health and workout timer browser styles passed at small, medium, and large text sizes.');
} finally {
  await page.close();
  await browser.close();
}
