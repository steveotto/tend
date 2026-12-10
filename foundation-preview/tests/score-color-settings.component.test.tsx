import { installMemoryStorage } from './memory-storage.ts';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ScoreColorSettings, ScoreColorSettingsProvider, SCORE_COLOR_STORAGE_KEY } from '../src/components/ScoreColorSettings.tsx';
import { CategoryHealthBadge, OverallHealthValue, ScoreMeter } from '../src/components/Cards.tsx';
import { scoreColorTone, validScoreColorRanges } from '../src/domain/score-color-ranges.ts';
import { createSamplePreviewData } from '../src/domain/preview-state.ts';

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
    await user.click(screen.getByRole('button', {name: 'Save appearance'}));
    expect(screen.getByRole('img', {name: 'Example health 28'}).classList.contains('red')).toBe(true);
    expect(screen.getByRole('meter', {name: 'Example health meter'}).classList.contains('red')).toBe(true);
    expect(screen.getByRole('meter', {name: 'Example health meter'}).getAttribute('aria-valuenow')).toBe('28');
    expect(window.localStorage.getItem('existing-synthetic-backup')).toBe(before);
    expect(JSON.parse(window.localStorage.getItem(SCORE_COLOR_STORAGE_KEY)!).ranges).toEqual({redMax: 40, yellowMax: 80});
    view.unmount(); render(<Example />);
    expect((screen.getByLabelText('Red upper limit') as HTMLInputElement).value).toBe('40');
  });
  it.each([['', '70'], ['80', '70'], ['-1', '70'], ['20.5', '70'], ['20', '100']])('rejects invalid or overlapping limits %s / %s', (red, yellow) => {
    render(<Example />);
    fireEvent.change(screen.getByLabelText('Red upper limit'), {target: {value: red}});
    fireEvent.change(screen.getByLabelText('Yellow upper limit'), {target: {value: yellow}});
    expect((screen.getByRole('button', {name: 'Save appearance'}) as HTMLButtonElement).disabled).toBe(true);
    expect(window.localStorage.getItem(SCORE_COLOR_STORAGE_KEY)).toBeNull();
  });
  it('restores defaults and allows switching back to the preserved rainbow renderer', async () => {
    const user = userEvent.setup(); render(<Example />);
    await user.selectOptions(screen.getByLabelText('Health bars'), 'rainbow');
    await user.click(screen.getByRole('button', {name: 'Save appearance'}));
    expect(document.documentElement.dataset.healthBarStyle).toBe('rainbow');
    await user.click(screen.getByRole('button', {name: 'Reset to defaults'}));
    await user.click(screen.getByRole('button', {name: 'Save appearance'}));
    expect(document.documentElement.dataset.healthBarStyle).toBe('solid');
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
