import { installMemoryStorage } from './memory-storage.ts';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ScoreColorSettings, ScoreColorSettingsProvider, SCORE_COLOR_STORAGE_KEY } from '../src/components/ScoreColorSettings.tsx';
import { ScoreColorPalettePreview } from './score-color-palette-preview.tsx';
import { CategoryHealthBadge, FoundationCard, OverallHealthValue, ScoreMeter } from '../src/components/Cards.tsx';
import { RhythmScoreCircle } from '../src/components/RhythmScoreCircle.tsx';
import { scoreColorTone, validScoreColorRanges } from '../src/domain/score-color-ranges.ts';
import { createSamplePreviewData } from '../src/domain/preview-state.ts';
import { foundationCatalogue } from '../src/domain/preview-data.ts';

beforeEach(() => { installMemoryStorage(); });
afterEach(() => { cleanup(); vi.restoreAllMocks(); window.localStorage.clear(); });
function Example() {
  return <ScoreColorSettingsProvider><ScoreColorSettings />
    <CategoryHealthBadge score={28} accessibleLabel="Example health 28" appearance="rounded" />
    <ScoreMeter score={28} label="Example health meter" />
  </ScoreColorSettingsProvider>;
}

describe('score color appearance settings', () => {
  it.each([[10, 'red'], [45, 'yellow'], [90, 'green']] as const)('uses the shared display band for populated Overall health %s', (score, tone) => {
    const {container}=render(<ScoreColorSettingsProvider><OverallHealthValue score={score}/></ScoreColorSettingsProvider>);
    const value=container.querySelector('.ov-score')!;
    expect(value.textContent).toBe(String(score));
    expect(value.classList.contains(tone)).toBe(true);
    expect(value.classList.contains('score-number-badge')).toBe(true);
  });
  it('keeps explicit plain overall and foundation scores unfilled while Home category badges stay filled', () => {
    const foundation = foundationCatalogue[0];
    if (!foundation) throw new Error('Missing fixture foundation');
    const { container } = render(
      <ScoreColorSettingsProvider>
        <OverallHealthValue score={45} presentation="plain" />
        <CategoryHealthBadge score={45} appearance="rounded" />
        <FoundationCard foundation={foundation} variant="compact" score={45} scorePresentation="plain" />
      </ScoreColorSettingsProvider>
    );
    const overall = container.querySelector('.ov-score');
    const categoryBadge = container.querySelector('.category-health-badge');
    const foundationScore = container.querySelector('.foundation-card__score');
    expect(overall?.classList.contains('score-presentation--plain')).toBe(true);
    expect(overall?.classList.contains('score-number-badge')).toBe(false);
    expect(categoryBadge?.classList.contains('score-presentation--plain')).toBe(false);
    expect(categoryBadge?.classList.contains('score-number-badge')).toBe(false);
    expect(categoryBadge?.querySelector('.score-number-badge')).toBeTruthy();
    expect(foundationScore?.classList.contains('score-presentation--plain')).toBe(true);
    expect(foundationScore?.classList.contains('score-number-badge')).toBe(false);
  });
  it('applies numeric sizing only to scored shared badges and circle values', () => {
    const {container}=render(<ScoreColorSettingsProvider>
      <OverallHealthValue score={0} />
      <OverallHealthValue score={null} />
      <OverallHealthValue score={Number.NaN} />
      <CategoryHealthBadge score={100} accessibleLabel="Scored health" appearance="rounded" />
      <CategoryHealthBadge score={null} accessibleLabel="Unavailable health" appearance="rounded" />
      <CategoryHealthBadge score={Number.NaN} accessibleLabel="Invalid health" appearance="rounded" />
      <RhythmScoreCircle label="Scored" score={99} state="scored" />
      <RhythmScoreCircle label="Unavailable" score={null} state="unavailable" />
    </ScoreColorSettingsProvider>);
    const numericBadges = [...container.querySelectorAll('.score-number-badge')];
    expect(numericBadges.map(element => element.textContent)).toEqual(['0', '100', '99']);
    expect(container.querySelector('.ov-score.neutral')?.classList.contains('score-number-badge')).toBe(false);
    expect(container.querySelector('.ma-score--unavailable .ma-score__value')?.classList.contains('score-number-badge')).toBe(false);
    expect(container.querySelector('.rhythm-score-circle.is-unavailable .rhythm-score-circle__value')?.classList.contains('score-number-badge')).toBe(false);
    expect(container.querySelectorAll('.ma-score--unavailable .ma-score__value')).toHaveLength(2);
  });
  it('defaults to continuous 0–20, 21–70 and 71–100 bands', () => {
    render(<Example />);
    expect((screen.getByLabelText('Red upper limit') as HTMLInputElement).value).toBe('20');
    expect((screen.getByLabelText('Yellow upper limit') as HTMLInputElement).value).toBe('70');
    expect(screen.getByText('21 to')).toBeTruthy();
    expect(screen.getByText('71 to 100')).toBeTruthy();
    expect(screen.getByRole('img', {name: 'Example health 28'}).classList.contains('yellow')).toBe(true);
  });
  it('updates shared badges and bars, persists on reload, and leaves stored app data alone', async () => {
    const user = userEvent.setup();
    const before = JSON.stringify(createSamplePreviewData());
    window.localStorage.setItem('existing-synthetic-backup', before);
    const view = render(<Example />);
    fireEvent.change(screen.getByLabelText('Red upper limit'), {target: {value: '40'}});
    fireEvent.change(screen.getByLabelText('Yellow upper limit'), {target: {value: '80'}});
    await user.selectOptions(screen.getByLabelText('Score colors'), 'bright');
    await user.click(screen.getByRole('button', {name: 'Save appearance'}));
    expect(screen.getByRole('img', {name: 'Example health 28'}).classList.contains('red')).toBe(true);
    expect(screen.getByRole('meter', {name: 'Example health meter'}).classList.contains('red')).toBe(true);
    expect(screen.getByRole('meter', {name: 'Example health meter'}).getAttribute('aria-valuenow')).toBe('28');
    expect(window.localStorage.getItem('existing-synthetic-backup')).toBe(before);
    expect(JSON.parse(window.localStorage.getItem(SCORE_COLOR_STORAGE_KEY)!).ranges).toEqual({redMax: 40, yellowMax: 80});
    expect(JSON.parse(window.localStorage.getItem(SCORE_COLOR_STORAGE_KEY)!).palette).toBe('bright');
    expect(document.documentElement.dataset.scorePalette).toBe('bright');
    view.unmount(); render(<Example />);
    expect((screen.getByLabelText('Red upper limit') as HTMLInputElement).value).toBe('40');
    expect((screen.getByLabelText('Score colors') as HTMLSelectElement).value).toBe('bright');
    expect(document.documentElement.dataset.scorePalette).toBe('bright');
  });
  it.each([['', '70'], ['80', '70'], ['-1', '70'], ['20.5', '70'], ['20', '100']])('rejects invalid or overlapping limits %s / %s', (red, yellow) => {
    render(<Example />);
    fireEvent.change(screen.getByLabelText('Red upper limit'), {target: {value: red}});
    fireEvent.change(screen.getByLabelText('Yellow upper limit'), {target: {value: yellow}});
    expect((screen.getByRole('button', {name: 'Save appearance'}) as HTMLButtonElement).disabled).toBe(true);
    expect(window.localStorage.getItem(SCORE_COLOR_STORAGE_KEY)).toBeNull();
  });
  it('restores Soft defaults and keeps the separate Rainbow setting', async () => {
    const user = userEvent.setup(); render(<Example />);
    await user.selectOptions(screen.getByLabelText('Health bar style'), 'rainbow');
    await user.selectOptions(screen.getByLabelText('Score colors'), 'bright');
    await user.click(screen.getByRole('button', {name: 'Save appearance'}));
    expect(document.documentElement.dataset.healthBarStyle).toBe('rainbow');
    expect(document.documentElement.dataset.scorePalette).toBe('bright');
    await user.click(screen.getByRole('button', {name: 'Reset to defaults'}));
    await user.click(screen.getByRole('button', {name: 'Save appearance'}));
    expect(document.documentElement.dataset.healthBarStyle).toBe('solid');
    expect(document.documentElement.dataset.scorePalette).toBe('soft');
  });
  it('defaults legacy appearance preferences without a palette to Soft without rewriting them', () => {
    const raw = JSON.stringify({ranges: {redMax: 30, yellowMax: 75}, barStyle: 'rainbow'});
    window.localStorage.setItem(SCORE_COLOR_STORAGE_KEY, raw);
    render(<Example />);
    expect((screen.getByLabelText('Score colors') as HTMLSelectElement).value).toBe('soft');
    expect(document.documentElement.dataset.scorePalette).toBe('soft');
    expect(document.documentElement.dataset.healthBarStyle).toBe('rainbow');
    expect(window.localStorage.getItem(SCORE_COLOR_STORAGE_KEY)).toBe(raw);
  });
  it('keeps an existing Bright preference on Bright · Dark text', () => {
    const raw = JSON.stringify({
      ranges: {redMax: 20, yellowMax: 70},
      barStyle: 'solid',
      palette: 'bright'
    });
    window.localStorage.setItem(SCORE_COLOR_STORAGE_KEY, raw);
    render(<Example />);
    expect((screen.getByLabelText('Score colors') as HTMLSelectElement).value).toBe('bright');
    expect(document.documentElement.dataset.scorePalette).toBe('bright');
    expect(window.localStorage.getItem(SCORE_COLOR_STORAGE_KEY)).toBe(raw);
  });
  it('explains the recommended dark text and discloses lower contrast for white text', async () => {
    const user = userEvent.setup();
    render(<Example />);
    const paletteSelect = screen.getByLabelText('Score colors');
    expect(screen.getByRole('option', {name: 'Bright · Dark text'})).toBeTruthy();
    expect(screen.getByRole('option', {name: 'Bright · White text'})).toBeTruthy();
    expect(screen.getByText('Dark text is the recommended Bright choice.')).toBeTruthy();
    await user.selectOptions(paletteSelect, 'bright-white');
    expect(screen.getByText('Lower contrast, especially on yellow.')).toBeTruthy();
  });
  it.each([
    ['soft', 'solid'],
    ['soft', 'rainbow'],
    ['bright', 'solid'],
    ['bright', 'rainbow'],
    ['bright-white', 'solid'],
    ['bright-white', 'rainbow']
  ] as const)('applies %s score colors independently from %s health bars', async (palette, barStyle) => {
    const user = userEvent.setup(); render(<Example />);
    await user.selectOptions(screen.getByLabelText('Score colors'), palette);
    await user.selectOptions(screen.getByLabelText('Health bar style'), barStyle);
    await user.click(screen.getByRole('button', {name: 'Save appearance'}));
    expect(document.documentElement.dataset.scorePalette).toBe(palette);
    expect(document.documentElement.dataset.healthBarStyle).toBe(barStyle);
    expect(JSON.parse(window.localStorage.getItem(SCORE_COLOR_STORAGE_KEY)!).palette).toBe(palette);
    expect(JSON.parse(window.localStorage.getItem(SCORE_COLOR_STORAGE_KEY)!).barStyle).toBe(barStyle);
  });
  it('previews both palettes with shared app score components and synthetic scores', () => {
    const {container}=render(<ScoreColorSettingsProvider><ScoreColorPalettePreview /></ScoreColorSettingsProvider>);
    expect(screen.getByRole('region', {name: 'Soft score colors'})).toBeTruthy();
    expect(screen.getByRole('region', {name: 'Bright · Dark text score colors'})).toBeTruthy();
    expect(screen.getByRole('region', {name: 'Bright · White text score colors'})).toBeTruthy();
    expect(container.querySelectorAll('.rhythm-score-circle')).toHaveLength(9);
    for (const score of [10, 45, 85]) {
      expect(screen.getAllByRole('img', {name: new RegExp(`score badge: ${score}`)})).toHaveLength(3);
      expect(document.querySelectorAll(`.ov-score.is-scored`)).toHaveLength(9);
    }
    expect(screen.getByRole('meter', {name: 'Rainbow score bar preview'})).toBeTruthy();
  });
  it('preserves invalid stored preference text until an explicit save', () => {
    const raw = '{invalid appearance data'; window.localStorage.setItem(SCORE_COLOR_STORAGE_KEY, raw);
    render(<Example />);
    expect(window.localStorage.getItem(SCORE_COLOR_STORAGE_KEY)).toBe(raw);
  });
  it('reports storage failure and does not apply an unsaved change', async () => {
    const user = userEvent.setup(); render(<Example />);
    fireEvent.change(screen.getByLabelText('Red upper limit'), {target: {value: '40'}});
    vi.spyOn(window.localStorage, 'setItem').mockImplementation(() => {throw new Error('Full');});
    await user.click(screen.getByRole('button', {name: 'Save appearance'}));
    expect(screen.getByRole('alert').textContent).toContain('could not save');
    expect(screen.getByRole('img', {name: 'Example health 28'}).classList.contains('yellow')).toBe(true);
  });
  it('maps boundaries and displayed decimals without altering scores or accepting incomplete ranges', () => {
    const ranges = {redMax: 20, yellowMax: 70};
    expect([0, 20, 21, 70, 71, 100].map(value => scoreColorTone(value, ranges)))
      .toEqual(['red', 'red', 'yellow', 'yellow', 'green', 'green']);
    expect(scoreColorTone(20.1, ranges)).toBe('yellow');
    expect(scoreColorTone(null, ranges)).toBe('neutral');
    expect(validScoreColorRanges({redMax: 40, yellowMax: 40})).toBe(false);
  });
});
