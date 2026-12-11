import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launchTestBrowser } from './browser-runtime.ts';

const previewDirectory = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const [tokens, styles, reviewStyles] = await Promise.all([
  readFile(path.resolve(previewDirectory, 'public/brand/tend-tokens.css'), 'utf8'),
  readFile(path.resolve(previewDirectory, 'src/styles.css'), 'utf8'),
  readFile(path.resolve(previewDirectory, 'tests/score-color-palette-review.css'), 'utf8')
]);
const colors = {
  soft: {
    red: { fill: '#f5e4e1', text: '#8a4a42', score: '#8a4a42', bar: '#c0736a' },
    yellow: { fill: '#f6e8c8', text: '#765719', score: '#765719', bar: '#e0a63c' },
    green: { fill: '#e2efe6', text: '#1c5844', score: '#1c5844', bar: '#1c5844' }
  },
  bright: {
    red: { fill: '#FF5A45', text: '#1f2a24', score: '#FF5A45', bar: '#FF5A45' },
    yellow: { fill: '#FFC133', text: '#1f2a24', score: '#FFC133', bar: '#FFC133' },
    green: { fill: '#12B76A', text: '#1f2a24', score: '#12B76A', bar: '#12B76A' }
  },
  'bright-white': {
    red: { fill: '#FF5A45', text: '#ffffff', score: '#FF5A45', bar: '#FF5A45' },
    yellow: { fill: '#FFC133', text: '#ffffff', score: '#FFC133', bar: '#FFC133' },
    green: { fill: '#12B76A', text: '#ffffff', score: '#12B76A', bar: '#12B76A' }
  }
} as const;
const asRgb = (hex: string) => `rgb(${hex.slice(1).match(/../g)!.map(value => parseInt(value, 16)).join(', ')})`;
const tones = ['red', 'yellow', 'green'] as const;
const paletteOptions = ['soft', 'bright', 'bright-white'] as const;
const widthValues = [0, 9, 10, 99, 100] as const;
const samples = (palette: typeof paletteOptions[number]) => tones.map((tone, index) => {
  const score = [10, 45, 85][index];
  return `<article class="score-color-palette-preview__sample">
    <div class="dashboard-overall-heading"><h3>Sample</h3><span id="${palette}-${tone}-number" class="ov-score is-scored ${tone} score-presentation--plain">${score}</span></div>
    <section class="health-score-breakdown score-presentation--plain"><header class="health-score-breakdown__header"><span id="${palette}-${tone}-category-summary" class="${tone} score-presentation--plain">${score}</span></header></section>
    <section class="health-score-breakdown score-presentation--plain"><header class="health-score-breakdown__header"><span id="${palette}-${tone}-foundation-summary" class="${tone} score-presentation--plain">${score}</span></header></section>
    <div class="person-profile-health-overview">
      <section class="health-score-breakdown person-component-health-summary score-presentation--plain">
        <header class="health-score-breakdown__header">
          <span id="${palette}-${tone}-person-profile" class="person-profile-overall-score ${tone} score-presentation--plain" data-score-tone="${tone}">${score}</span>
        </header>
      </section>
    </div>
    <span id="${palette}-${tone}-foundation-row" class="foundation-card__score ${tone} score-presentation--plain">${score}</span>
    <span class="rhythm-score-circle ${tone}">
      <svg aria-hidden="true" style="position:absolute;width:0;height:0"><circle id="${palette}-${tone}-ring" class="rhythm-score-circle__progress"></circle></svg>
      <span id="${palette}-${tone}-circle" class="rhythm-score-circle__value score-number-badge">${score}</span>
    </span>
    <span id="${palette}-${tone}-badge" class="ma-score category-health-badge ${tone}"><span class="ma-score__value score-number-badge">${score}</span></span>
    <span id="${palette}-${tone}-scorebox" class="scoring-feedback__scorebox category-health-badge ${tone}"><span class="ma-score__value score-number-badge">${score}</span></span>
    <div class="foundation-progress"><span id="${palette}-${tone}-bar" class="foundation-progress__fill ${tone}"></span></div>
  </article>`;
}).join('');
const widthValue = (kind: string, score: number, className: string) =>
  `<span id="width-${kind}-${score}" class="${className}">${score}</span>`;
const widthSamples = `
  <section class="score-width-samples" aria-label="Score width samples">
    ${widthValues.map(score => `<div class="dashboard-overall-heading">${widthValue('overall', score, 'ov-score is-scored yellow score-number-badge')}</div>`).join('')}
    <div class="score-width-row" style="display:flex;flex-wrap:wrap">${widthValues.map(score => `<span class="ma-score category-health-badge yellow">${widthValue('category', score, 'ma-score__value score-number-badge')}</span>`).join('')}</div>
    <div class="score-width-row" style="display:flex;flex-wrap:wrap">${widthValues.map(score => `<span class="rhythm-score-circle yellow">${widthValue('circle', score, 'rhythm-score-circle__value score-number-badge')}</span>`).join('')}</div>
    ${widthValues.map(score => `<div class="today-rhythm-details-dialog--inline" style="width:260px;display:flex;justify-content:flex-end">
      <button class="today-rhythm-details__history-button" data-score-tone="yellow">
        <span class="rhythm-card__history-content">
          <svg id="icon-${score}" class="rhythm-metadata-icon--history" viewBox="0 0 16 16" aria-hidden="true"><path d="M2 2h12v12H2z"/></svg>
          ${widthValue('history', score, 'today-rhythm-details__history-score score-number-badge')}
        </span>
      </button>
    </div>`).join('')}
    <div class="score-width-row" style="display:flex;flex-wrap:wrap">${widthValues.map(score => `<span class="scoring-feedback__scorebox category-health-badge yellow">${widthValue('completion', score, 'ma-score__value score-number-badge')}</span>`).join('')}</div>
    <div class="score-width-row" style="display:flex;flex-wrap:wrap">${widthValues.map(score => widthValue('foundation', score, 'foundation-card__score yellow score-number-badge')).join('')}</div>
    <div class="score-width-row" style="display:flex;flex-wrap:wrap">${widthValues.map(score => widthValue('weekly', score, 'weekly-review__foundation-score yellow score-number-badge')).join('')}</div>
  </section>`;

const browser = await launchTestBrowser();
const page = await browser.newPage({ viewport: { width: 390, height: 900 } });

function luminance(color: string) {
  const channels = color.match(/\d+/g)?.slice(0, 3).map(Number);
  if (!channels || channels.length !== 3) throw new Error(`Unexpected computed color: ${color}`);
  const linear = channels.map(value => {
    const channel = value / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * linear[0]! + 0.7152 * linear[1]! + 0.0722 * linear[2]!;
}

function contrast(foreground: string, background: string) {
  const first = luminance(foreground);
  const second = luminance(background);
  return (Math.max(first, second) + 0.05) / (Math.min(first, second) + 0.05);
}

try {
  await page.setContent(`
    <div id="root"><main class="tend-app-preview">
      <section class="score-color-palette-preview" aria-label="Score palette preview">
        <div class="score-color-palette-preview__palettes">
          <section class="score-color-palette-preview__palette" data-palette="soft"><div class="score-color-palette-preview__samples">${samples('soft')}</div></section>
          <section class="score-color-palette-preview__palette" data-palette="bright"><div class="score-color-palette-preview__samples">${samples('bright')}</div></section>
          <section class="score-color-palette-preview__palette" data-palette="bright-white"><div class="score-color-palette-preview__samples">${samples('bright-white')}</div></section>
        </div>
        <section class="score-color-palette-preview__rainbow">
          <div class="preview-score-meter red" id="rainbow-preview" style="--score:58%">
            <span class="category-health-spectrum"></span>
          </div>
        </section>
        <div class="preview-score-meter red" id="active-meter" style="--score:58%">
          <span class="category-health-spectrum"></span>
        </div>
        <span id="unbacked-score">55</span>
        <div class="person-profile-health-overview">
          <section class="health-score-breakdown person-component-health-summary score-presentation--plain">
            <header class="health-score-breakdown__header">
              <span id="unscored-person-profile" class="person-profile-overall-score neutral score-presentation--plain" data-score-tone="neutral">—</span>
            </header>
          </section>
        </div>
        <div class="person-spark-form" style="width:240px">
          <button type="button" class="rhythm-editor__association-row" id="spark-association-row">
            <span class="rhythm-editor__association-row-content">
              <span class="rhythm-editor__association-row-title">People</span>
              <span class="rhythm-editor__association-row-selection">
                <span class="rhythm-editor__association-people" id="spark-selected-people" style="width:120px">
                  <span class="rhythm-person-badge rhythm-person-badge--static" id="spark-chip-outer">
                    <span class="person-badge-visual" id="spark-chip-visual">
                      <span class="person-badge-avatar"><span>AB</span></span><span class="person-badge-name">Avery</span>
                    </span>
                  </span>
                  <span class="rhythm-person-badge rhythm-person-badge--static">
                    <span class="person-badge-visual"><span class="person-badge-avatar"><img alt="" src="data:image/gif;base64,R0lGODlhAQABAAD/ACwAAAAAAQABAAACADs="></span><span class="person-badge-name">Morgan</span></span>
                  </span>
                  <span class="rhythm-person-badge rhythm-person-badge--static">
                    <span class="person-badge-visual"><span class="person-badge-avatar"><span>JB</span></span><span class="person-badge-name">Jordan</span></span>
                  </span>
                </span>
              </span>
            </span>
            <span class="rhythm-editor__association-row-chevron" aria-hidden="true">›</span>
          </button>
        </div>
        <div class="person-prayer-form prayer-theme" style="width:240px">
          <button type="button" class="rhythm-editor__association-row">
            <span class="rhythm-person-badge rhythm-person-badge--static" id="prayer-chip-outer">
              <span class="person-badge-visual">Avery</span>
            </span>
          </button>
        </div>
        <section class="home-today-plan" style="width:320px">
          <div class="home-today-plan__item">
            <button type="button" class="home-today-plan__row" id="today-pending-row">
              <span class="home-today-plan__status" aria-hidden="true"></span>
              <span class="home-today-plan__title" id="today-pending-title">Breakfast Devotions with a long title that uses all the space formerly reserved for scheduled time</span>
              <span class="home-today-plan__chevron" id="today-pending-chevron" aria-hidden="true">›</span>
            </button>
          </div>
        </section>
        <div class="score-color-settings">
          <span id="score-band-chip" class="score-color-settings__band yellow">Yellow</span>
        </div>
      </section>
      ${widthSamples}
    </main></div>
  `);
  await page.addStyleTag({ content: tokens });
  await page.addStyleTag({ content: styles });
  await page.addStyleTag({ content: reviewStyles });

  for (const [size, scale] of [['small', 1], ['medium', 1.125], ['large', 1.25]] as const) {
    await page.locator('.tend-app-preview').evaluate((element, value) => {
      element.style.setProperty('--app-text-scale', String(value));
    }, scale);
    for (const palette of paletteOptions) {
      for (const barStyle of ['solid', 'rainbow'] as const) {
        await page.evaluate(({ palette, barStyle }) => {
          document.documentElement.dataset.scorePalette = palette;
          document.documentElement.dataset.healthBarStyle = barStyle;
        }, { palette, barStyle });
        const computed = await page.evaluate((previewPalettes: typeof paletteOptions) => {
          const scoresToMeasure = [0, 9, 10, 99, 100];
          const style = (id: string) => {
            const element = document.getElementById(id);
            if (!element) throw new Error(`Missing palette preview node: ${id}`);
            return getComputedStyle(element);
          };
          const scores: Record<string, Record<string, {
            numberBackground: string;
            numberText: string;
            plainScores: Array<{ background: string; color: string; border: string; radius: string; shadow: string; padding: string }>;
            circleBackground: string;
            circleText: string;
            ringStroke: string;
            badgeBackground: string;
            badgeText: string;
            scoreboxBackground: string;
            scoreboxText: string;
            bar: string;
          }>> = {};
          for (const previewPalette of previewPalettes) {
            scores[previewPalette] = {};
            for (const tone of ['red', 'yellow', 'green']) {
              const prefix = `${previewPalette}-${tone}`;
              const number = style(`${prefix}-number`);
              const circle = style(`${prefix}-circle`);
              const ring = style(`${prefix}-ring`);
              const badge = style(`${prefix}-badge`);
              const scorebox = style(`${prefix}-scorebox`);
              const bar = style(`${prefix}-bar`);
              const plainScores = ['number', 'category-summary', 'foundation-summary', 'person-profile', 'foundation-row'].map(kind => {
                const element = style(`${prefix}-${kind}`);
                return {
                  background: element.backgroundColor,
                  color: element.color,
                  border: element.borderTopWidth,
                  radius: element.borderTopLeftRadius,
                  shadow: element.boxShadow,
                  padding: element.padding
                };
              });
              scores[previewPalette]![tone] = {
                numberBackground: number.backgroundColor,
                numberText: number.color,
                plainScores,
                circleBackground: circle.backgroundColor,
                circleText: circle.color,
                ringStroke: ring.stroke,
                badgeBackground: badge.backgroundColor,
                badgeText: badge.color,
                scoreboxBackground: scorebox.backgroundColor,
                scoreboxText: scorebox.color,
                bar: bar.backgroundColor
              };
            }
          }
          return {
            scores,
            badgeWidths: Object.fromEntries(
              ['overall', 'category', 'circle', 'history', 'completion', 'foundation', 'weekly'].map(kind => [
                kind,
                scoresToMeasure.map(score => {
                  const element = document.getElementById(`width-${kind}-${score}`);
                  if (!element) throw new Error(`Missing ${kind} score width sample: ${score}`);
                  const rect = element.getBoundingClientRect();
                  return {
                    score,
                    width: rect.width,
                    height: rect.height,
                    scrollWidth: element.scrollWidth,
                    clientWidth: element.clientWidth,
                    fontVariantNumeric: getComputedStyle(element).fontVariantNumeric,
                    textAlign: getComputedStyle(element).textAlign
                  };
                })
              ])
            ),
            historyIconLefts: scoresToMeasure.map(score => {
              const icon = document.getElementById(`icon-${score}`);
              if (!icon) throw new Error(`Missing history icon sample: ${score}`);
              return icon.getBoundingClientRect().left;
            }),
            activeBar: getComputedStyle(document.querySelector('#active-meter .category-health-spectrum')!).backgroundImage,
            rainbowPreview: getComputedStyle(document.querySelector('#rainbow-preview .category-health-spectrum')!).backgroundImage,
            unbackedScoreText: getComputedStyle(document.querySelector('#unbacked-score')!).color,
            unscoredPersonProfile: {
              background: getComputedStyle(document.querySelector('#unscored-person-profile')!).backgroundColor,
              color: getComputedStyle(document.querySelector('#unscored-person-profile')!).color,
              border: getComputedStyle(document.querySelector('#unscored-person-profile')!).borderTopWidth,
              padding: getComputedStyle(document.querySelector('#unscored-person-profile')!).padding
            },
            sparkChip: {
              outerBackground: getComputedStyle(document.querySelector('#spark-chip-outer')!).backgroundColor,
              outerBorder: getComputedStyle(document.querySelector('#spark-chip-outer')!).borderTopWidth,
              visualBackground: getComputedStyle(document.querySelector('#spark-chip-visual')!).backgroundColor,
              visualRadius: getComputedStyle(document.querySelector('#spark-chip-visual')!).borderTopLeftRadius,
              wrappedRows: new Set([...document.querySelectorAll<HTMLElement>('#spark-selected-people > .rhythm-person-badge')]
                .map(element => Math.round(element.getBoundingClientRect().top))).size,
              prayerBackground: getComputedStyle(document.querySelector('#prayer-chip-outer')!).backgroundColor
            },
            pendingToday: (() => {
              const row = document.querySelector<HTMLElement>('#today-pending-row')!;
              const title = document.querySelector<HTMLElement>('#today-pending-title')!;
              const chevron = document.querySelector<HTMLElement>('#today-pending-chevron')!;
              return {
                rowWidth: row.clientWidth,
                rowScrollWidth: row.scrollWidth,
                titleWidth: title.clientWidth,
                titleScrollWidth: title.scrollWidth,
                titleRight: title.getBoundingClientRect().right,
                chevronLeft: chevron.getBoundingClientRect().left,
                timeLabelCount: row.querySelectorAll('.home-today-plan__time').length
              };
            })(),
            scoreBandChip: {
              background: getComputedStyle(document.querySelector('#score-band-chip')!).backgroundColor,
              text: getComputedStyle(document.querySelector('#score-band-chip')!).color
            },
            pageOverflow: document.documentElement.scrollWidth > document.documentElement.clientWidth,
            pageDimensions: {
              documentWidth: document.documentElement.scrollWidth,
              viewportWidth: document.documentElement.clientWidth,
              bodyWidth: document.body.scrollWidth,
              overflowing: [...document.body.querySelectorAll<HTMLElement>('*')]
                .map(element => ({ element, rect: element.getBoundingClientRect() }))
                .filter(({ rect }) => rect.right > document.documentElement.clientWidth + 1)
                .slice(0, 5)
                .map(({ element, rect }) => ({
                  tag: element.tagName,
                  className: element.className,
                  right: rect.right,
                  width: rect.width
                }))
            },
            previewOverflow: document.querySelector('.score-color-palette-preview')!.scrollWidth
              > document.querySelector('.score-color-palette-preview')!.clientWidth,
            sampleOverflow: [...document.querySelectorAll<HTMLElement>('.score-color-palette-preview__sample')]
              .some(sample => sample.scrollWidth > sample.clientWidth + 1)
          };
        }, paletteOptions);

        for (const previewPalette of paletteOptions) {
          for (const tone of tones) {
            const expected = colors[previewPalette][tone];
            const result = computed.scores[previewPalette]?.[tone];
            assert.ok(result, `Missing ${previewPalette} ${tone} score styles`);
            for (const [index, plain] of result.plainScores.entries()) {
              assert.equal(plain.background, 'rgba(0, 0, 0, 0)', `${previewPalette} ${tone} plain score ${index} has no fill`);
              assert.equal(plain.color, asRgb(expected.score), `${previewPalette} ${tone} plain score ${index} uses the band color`);
              assert.equal(plain.border, '0px', `${previewPalette} ${tone} plain score ${index} has no border`);
              assert.equal(plain.radius, '0px', `${previewPalette} ${tone} plain score ${index} has no rounded surface`);
              assert.equal(plain.shadow, 'none', `${previewPalette} ${tone} plain score ${index} has no shadow`);
              assert.equal(plain.padding, '0px', `${previewPalette} ${tone} plain score ${index} has no badge padding`);
            }
            assert.equal(result.badgeBackground, asRgb(expected.fill), `${previewPalette} ${tone} badge fill`);
            assert.equal(result.badgeText, asRgb(expected.text), `${previewPalette} ${tone} badge text`);
            assert.equal(result.scoreboxBackground, asRgb(expected.fill), `${previewPalette} ${tone} completion score fill`);
            assert.equal(result.scoreboxText, asRgb(expected.text), `${previewPalette} ${tone} completion score text`);
            assert.equal(result.bar, asRgb(expected.bar));
            assert.equal(result.ringStroke, asRgb(expected.bar), `${previewPalette} ${tone} ring stroke`);
            if (previewPalette !== 'bright-white') {
              assert.ok(contrast(result.badgeText!, result.badgeBackground!) >= 4.5, `${previewPalette} ${tone} badge text must meet WCAG AA`);
            }
            assert.equal(result.numberBackground, 'rgba(0, 0, 0, 0)');
            assert.equal(result.numberText, asRgb(expected.score), `${previewPalette} ${tone} overall Health stays band-colored`);
            if (previewPalette !== 'soft') {
              assert.equal(result.circleBackground, asRgb(expected.score));
              assert.equal(result.circleText, asRgb(expected.text));
            } else {
              assert.equal(result.circleBackground, 'rgba(0, 0, 0, 0)');
              assert.equal(result.circleText, result.numberText);
            }
          }
        }

        assert.equal(computed.unbackedScoreText, 'rgb(31, 42, 36)', 'White text remains scoped to backed score badges');
        assert.equal(computed.unscoredPersonProfile.background, 'rgba(0, 0, 0, 0)', 'Unscored person Health has no fill');
        assert.equal(computed.unscoredPersonProfile.color, 'rgb(31, 42, 36)', 'Unscored person Health remains neutral and readable');
        assert.equal(computed.unscoredPersonProfile.border, '0px', 'Unscored person Health has no badge border');
        assert.equal(computed.unscoredPersonProfile.padding, '0px', 'Unscored person Health has no badge padding');
        assert.equal(computed.sparkChip.outerBackground, 'rgba(0, 0, 0, 0)', 'Spark person wrapper has no rectangular fill');
        assert.equal(computed.sparkChip.outerBorder, '0px', 'Spark person wrapper has no duplicate border');
        assert.notEqual(computed.sparkChip.visualBackground, 'rgba(0, 0, 0, 0)', 'Rounded Spark chip keeps its themed surface');
        assert.equal(computed.sparkChip.visualRadius, '999px', 'Spark chip retains its rounded shape');
        assert.ok(computed.sparkChip.wrappedRows > 1, `${size} Spark chips wrap within the available width`);
        assert.notEqual(computed.sparkChip.prayerBackground, 'rgba(0, 0, 0, 0)', 'Prayer selector theme remains intact');
        assert.equal(computed.pendingToday.rowWidth, computed.pendingToday.rowScrollWidth, `${size} pending Today row has no horizontal overflow`);
        assert.equal(computed.pendingToday.titleScrollWidth, computed.pendingToday.titleWidth, `${size} long pending title wraps without clipping`);
        assert.ok(computed.pendingToday.titleWidth > computed.pendingToday.rowWidth * 0.6, `${size} pending title uses the freed time column`);
        assert.ok(computed.pendingToday.titleRight < computed.pendingToday.chevronLeft, `${size} pending title stays clear of the chevron`);
        assert.equal(computed.pendingToday.timeLabelCount, 0, 'Pending Today row has no scheduled time label');
        assert.equal(computed.scoreBandChip.background, asRgb(colors[palette].yellow.fill), `${palette} yellow score band fill`);
        assert.equal(computed.scoreBandChip.text, asRgb(colors[palette].yellow.text), `${palette} yellow score band text`);
        const whiteYellow = computed.scores['bright-white']?.yellow;
        assert.ok(whiteYellow, 'Bright white yellow score styles are present');
        assert.ok(
          contrast(whiteYellow.badgeText!, whiteYellow.badgeBackground!) < 4.5,
          'Bright white text intentionally retains low contrast on yellow'
        );

        const vividStops = ['rgb(255, 90, 69)', 'rgb(255, 193, 51)', 'rgb(18, 183, 106)'];
        assert.ok(vividStops.every(stop => computed.rainbowPreview.includes(stop)), 'Rainbow preview retains the vivid historical gradient');
        if (barStyle === 'rainbow') {
          assert.ok(vividStops.every(stop => computed.activeBar.includes(stop)), `${palette} Rainbow bar remains vivid`);
        } else {
          assert.equal(computed.activeBar, 'none', `${palette} Solid bar does not use a gradient`);
        }
        assert.equal(computed.pageOverflow, false, `${size} text causes no page clipping: ${JSON.stringify(computed.pageDimensions)}`);
        assert.equal(computed.previewOverflow, false, `${size} text causes no preview clipping`);
        assert.equal(computed.sampleOverflow, false, `${size} text causes no score sample clipping`);
        for (const [kind, widths] of Object.entries(computed.badgeWidths)) {
          assert.ok(widths.length === widthValues.length, `${kind} has every required score sample`);
          const firstWidth = widths[0]!.width;
          assert.ok(widths.every(sample => Math.abs(sample.width - firstWidth) < 0.5), `${kind} badge widths are consistent at ${size}/${palette}`);
          assert.ok(widths.every(sample => sample.scrollWidth <= sample.clientWidth), `${kind} badge text does not clip at ${size}/${palette}`);
          assert.ok(widths.every(sample => sample.fontVariantNumeric.includes('tabular-nums')), `${kind} uses tabular numerals at ${size}/${palette}`);
          assert.ok(widths.every(sample => sample.textAlign === 'center'), `${kind} score text is centered at ${size}/${palette}`);
        }
        assert.ok(
          computed.historyIconLefts.every(left => Math.abs(left - computed.historyIconLefts[0]!) < 0.5),
          `Rhythm history chart icons remain aligned at ${size}/${palette}: ${computed.historyIconLefts.join(', ')}`
        );
      }
    }
  }
  console.log('Score palettes, plain Health contexts, filled badges, six palette/bar combinations, Rainbow, contrast disclosure, and text-scale clipping passed.');
} finally {
  await page.close();
  await browser.close();
}
