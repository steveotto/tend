import { CategoryHealthBadge, FoundationCard, FoundationProgress, OverallHealthValue, ScoreMeter } from '../src/components/Cards.tsx';
import { HealthScoreBreakdown } from '../src/components/HealthScoreBreakdown.tsx';
import { RhythmScoreCircle } from '../src/components/RhythmScoreCircle.tsx';
import { useScoreColorRanges } from '../src/components/ScoreColorSettings.tsx';
import { foundationCatalogue } from '../src/domain/preview-data.ts';
import type { FoundationPreview } from '../src/domain/preview-data.ts';

const palettes = [
  { id: 'soft', label: 'Soft' },
  { id: 'bright', label: 'Bright · Dark text' },
  { id: 'bright-white', label: 'Bright · White text' }
] as const;
function getSampleFoundation(): FoundationPreview {
  const foundation = foundationCatalogue.find(item => item.id === 'sabbath') ?? foundationCatalogue[0];
  if (!foundation) throw new Error('Missing foundation for score palette review.');
  return foundation;
}

const sampleFoundation = getSampleFoundation();

export function ScoreColorPalettePreview() {
  const { redMax, yellowMax } = useScoreColorRanges();
  const samples = [
    { label: 'Low', score: Math.floor(redMax / 2) },
    { label: 'Middle', score: Math.floor((redMax + 1 + yellowMax) / 2) },
    { label: 'High', score: Math.floor((yellowMax + 1 + 100) / 2) }
  ];

  return (
    <section className="score-color-palette-preview" aria-labelledby="score-color-preview-title">
      <h4 id="score-color-preview-title">Preview</h4>
      <p>Examples use your current score ranges. Unscored values stay neutral.</p>
      <div className="score-color-palette-preview__palettes">
        {palettes.map(palette => (
          <section
            className="score-color-palette-preview__palette"
            data-palette={palette.id}
            aria-label={`${palette.label} score colors`}
            key={palette.id}
          >
            <h5>{palette.label}</h5>
            <div className="score-color-palette-preview__samples">
              {samples.map(sample => (
                <article className="score-color-palette-preview__sample" key={sample.label}>
                  <div className="dashboard-overall-heading">
                    <h3>{sample.label}</h3>
                    <OverallHealthValue score={sample.score} presentation="plain" />
                  </div>
                  <HealthScoreBreakdown
                    className="score-review-category-summary"
                    title="Category Health"
                    score={sample.score}
                    consistency={{ score: sample.score }}
                    onTrack={{ score: sample.score }}
                    showMeasures={false}
                    ariaLabel={`${sample.label} category Health`}
                  />
                  <HealthScoreBreakdown
                    className="score-review-foundation-summary"
                    title="Foundation Health"
                    score={sample.score}
                    consistency={{ score: sample.score }}
                    onTrack={{ score: sample.score }}
                    showMeasures={false}
                    ariaLabel={`${sample.label} foundation Health`}
                  />
                  <FoundationCard
                    foundation={sampleFoundation}
                    variant="compact"
                    score={sample.score}
                    scoreLabel={`${sample.label} foundation Health`}
                    scorePresentation="plain"
                  />
                  <RhythmScoreCircle
                    label={`${sample.label} score`}
                    score={sample.score}
                    state="scored"
                  />
                  <CategoryHealthBadge
                    score={sample.score}
                    accessibleLabel={`${sample.label} score badge: ${sample.score}`}
                    appearance="rounded"
                  />
                  <FoundationProgress
                    label={`${sample.label} score progress`}
                    score={sample.score}
                    decorative
                  />
                </article>
              ))}
            </div>
          </section>
        ))}
      </div>
      <div className="score-color-palette-preview__rainbow">
        <h5>Rainbow · fixed vivid gradient</h5>
        <ScoreMeter score={58} label="Rainbow score bar preview" />
      </div>
    </section>
  );
}
