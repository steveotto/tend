import { createRoot } from 'react-dom/client';
import { ScoreColorPalettePreview } from './score-color-palette-preview.tsx';
import { ScoreColorSettingsProvider } from '../src/components/ScoreColorSettings.tsx';
import '../src/styles.css';
import './score-color-palette-review.css';

const root = document.getElementById('root');
if (!root) throw new Error('Missing score palette review fixture root.');

const textScales = { small: 1, medium: 1.125, large: 1.25 } as const;
const requestedSize = new URLSearchParams(window.location.search).get('size') ?? 'medium';
const isTextSize = (value: string): value is keyof typeof textScales => value === 'small' || value === 'medium' || value === 'large';
if (!isTextSize(requestedSize)) throw new Error(`Unknown review text size: ${requestedSize}`);
document.documentElement.style.setProperty('--app-text-scale', String(textScales[requestedSize]));

createRoot(root).render(
  <ScoreColorSettingsProvider>
    <div className="wrap tend-app-preview">
      <main>
        <ScoreColorPalettePreview />
      </main>
    </div>
  </ScoreColorSettingsProvider>
);
