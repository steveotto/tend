import { formatScore } from './score-display.ts';
import type { ScoreTone } from './score-tone.ts';

/** Appearance only. These limits never participate in score calculations. */
export type ScoreColorRanges = { redMax: number; yellowMax: number };
export const DEFAULT_SCORE_COLOR_RANGES: Readonly<ScoreColorRanges> = { redMax: 20, yellowMax: 70 };

export function validScoreColorRanges(value: unknown): value is ScoreColorRanges {
  if (!value || typeof value !== 'object') return false;
  const { redMax, yellowMax } = value as ScoreColorRanges;
  return Number.isInteger(redMax) && Number.isInteger(yellowMax)
    && redMax >= 0 && redMax < yellowMax && yellowMax < 100;
}

export function scoreColorTone(score: number | null, ranges: ScoreColorRanges): ScoreTone {
  if (score === null || !Number.isFinite(score)) return 'neutral';
  // Match the whole-number score displayed to the person using the app.
  const displayed = Number(formatScore(score));
  if (!Number.isFinite(displayed)) return 'neutral';
  if (displayed <= ranges.redMax) return 'red';
  if (displayed <= ranges.yellowMax) return 'yellow';
  return 'green';
}
