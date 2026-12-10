import { createContext, useCallback, useContext, useLayoutEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { scoreTone as legacyScoreTone } from '../domain/score-tone.ts';
import { DEFAULT_SCORE_COLOR_RANGES, scoreColorTone, validScoreColorRanges } from '../domain/score-color-ranges.ts';
import type { ScoreColorRanges } from '../domain/score-color-ranges.ts';

export const SCORE_COLOR_STORAGE_KEY = 'tend:appearance:score-colors:v1';
type BarStyle = 'solid' | 'rainbow';
type ScorePalette = 'soft' | 'bright' | 'bright-white';
type Preferences = { ranges: ScoreColorRanges; barStyle: BarStyle; palette: ScorePalette };
function isScorePalette(value: unknown): value is ScorePalette {
  return value === 'soft' || value === 'bright' || value === 'bright-white';
}
const defaults: Preferences = {
  ranges: { ...DEFAULT_SCORE_COLOR_RANGES },
  barStyle: 'solid',
  palette: 'soft'
};
const Context = createContext<{
  preferences: Preferences;
  save: (next: Preferences) => string | null;
} | null>(null);

function readPreferences(): Preferences {
  try {
    const raw = window.localStorage.getItem(SCORE_COLOR_STORAGE_KEY);
    if (!raw) return defaults;
    const parsed: unknown = JSON.parse(raw);
    if (parsed && typeof parsed === 'object' && 'ranges' in parsed && 'barStyle' in parsed
      && validScoreColorRanges(parsed.ranges)
      && (parsed.barStyle === 'solid' || parsed.barStyle === 'rainbow')
      && (!('palette' in parsed) || isScorePalette(parsed.palette))) {
      return {
        ranges: parsed.ranges,
        barStyle: parsed.barStyle,
        palette: 'palette' in parsed && isScorePalette(parsed.palette) ? parsed.palette : 'soft'
      };
    }
  } catch { /* Keep malformed appearance data untouched; use safe display defaults. */ }
  return defaults;
}

export function ScoreColorSettingsProvider({ children }: { children: ReactNode }) {
  const [preferences, setPreferences] = useState<Preferences>(readPreferences);
  const save = useCallback((next: Preferences): string | null => {
    if (!validScoreColorRanges(next.ranges)) return 'Enter whole-number limits from 0 to 99, with the red limit below the yellow limit.';
    try { window.localStorage.setItem(SCORE_COLOR_STORAGE_KEY, JSON.stringify(next)); }
    catch { return 'This browser could not save your appearance preference. Please try again.'; }
    setPreferences(next);
    return null;
  }, []);
  useLayoutEffect(() => {
    const root = document.documentElement;
    const previousBarStyle = root.getAttribute('data-health-bar-style');
    const previousPalette = root.getAttribute('data-score-palette');
    root.dataset.healthBarStyle = preferences.barStyle;
    root.dataset.scorePalette = preferences.palette;
    return () => {
      if (previousBarStyle === null) root.removeAttribute('data-health-bar-style');
      else root.setAttribute('data-health-bar-style', previousBarStyle);
      if (previousPalette === null) root.removeAttribute('data-score-palette');
      else root.setAttribute('data-score-palette', previousPalette);
    };
  }, [preferences.barStyle, preferences.palette]);
  return <Context.Provider value={{ preferences, save }}>{children}</Context.Provider>;
}

export function useScoreTone() {
  const settings = useContext(Context);
  return useCallback((score: number | null) => settings
    ? scoreColorTone(score, settings.preferences.ranges)
    : legacyScoreTone(score), [settings]);
}

export function useScoreColorRanges() {
  return useContext(Context)?.preferences.ranges ?? DEFAULT_SCORE_COLOR_RANGES;
}

export function ScoreColorSettings() {
  const context = useContext(Context);
  const current = context?.preferences ?? defaults;
  const [redMax, setRedMax] = useState(String(current.ranges.redMax));
  const [yellowMax, setYellowMax] = useState(String(current.ranges.yellowMax));
  const [barStyle, setBarStyle] = useState(current.barStyle);
  const [palette, setPalette] = useState(current.palette);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const draft = { redMax: Number(redMax), yellowMax: Number(yellowMax) };
  const valid = redMax.trim() !== '' && yellowMax.trim() !== '' && validScoreColorRanges(draft);
  return <form className="score-color-settings" onSubmit={event => {
    event.preventDefault();
    setMessage('');
    if (!valid) { setError('Use whole numbers from 0 to 99. The red limit must be below the yellow limit.'); return; }
    const failure = context?.save({ ranges: draft, barStyle, palette });
    setError(failure ?? '');
    if (!failure) setMessage('Appearance saved for this browser.');
  }}>
    <fieldset>
      <legend>Score color ranges</legend>
      <p>Choose which scores appear red, yellow, or green. This changes colors only, not your scores.</p>
      <div className="score-color-settings__row">
        <span className="score-color-settings__band red">Red</span>
        <span>0 to</span>
        <input type="number" aria-label="Red upper limit" min="0" max="98" step="1" value={redMax} onChange={event => { setRedMax(event.target.value); setMessage(''); }} />
      </div>
      <div className="score-color-settings__row">
        <span className="score-color-settings__band yellow">Yellow</span>
        <span>{redMax.trim() !== '' && Number.isInteger(draft.redMax) ? draft.redMax + 1 : '—'} to</span>
        <input type="number" aria-label="Yellow upper limit" min={Number.isInteger(draft.redMax) ? draft.redMax + 1 : 1} max="99" step="1" value={yellowMax} onChange={event => { setYellowMax(event.target.value); setMessage(''); }} />
      </div>
      <div className="score-color-settings__row">
        <span className="score-color-settings__band green">Green</span>
        <span>{yellowMax.trim() !== '' && Number.isInteger(draft.yellowMax) ? draft.yellowMax + 1 : '—'} to 100</span>
      </div>
      <label className="score-color-settings__palette">Score colors
        <select
          aria-label="Score colors"
          value={palette}
          onChange={event => {
            const value = event.currentTarget.value;
            if (isScorePalette(value)) setPalette(value);
          }}
        >
          <option value="soft">Soft</option>
          <option value="bright">Bright · Dark text</option>
          <option value="bright-white">Bright · White text</option>
        </select>
        <small>Dark text is the recommended Bright choice.</small>
        {palette === 'bright-white' && <small>Lower contrast, especially on yellow.</small>}
      </label>
      <label className="score-color-settings__bar-style">Health bar style
        <select value={barStyle} onChange={event => setBarStyle(event.target.value as Preferences['barStyle'])}>
          <option value="solid">Solid</option><option value="rainbow">Rainbow</option>
        </select>
      </label>
    </fieldset>
    {error && <p role="alert">{error}</p>}
    {message && <p role="status">{message}</p>}
    <div className="score-color-settings__actions">
      <button type="button" className="btn mini ghost" onClick={() => {
        setRedMax('20'); setYellowMax('70'); setBarStyle('solid'); setPalette('soft'); setMessage(''); setError('');
      }}>Reset to defaults</button>
      <button type="submit" className="btn mini" disabled={!valid}>Save appearance</button>
    </div>
  </form>;
}
