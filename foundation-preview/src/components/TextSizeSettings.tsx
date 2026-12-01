import type { PreviewTextSize } from '../domain/preview-state.ts';

const sizes: { value: PreviewTextSize; label: string }[] = [
  { value: 'small', label: 'Small' },
  { value: 'medium', label: 'Medium' },
  { value: 'large', label: 'Large' }
];

export function TextSizeSettings({
  value,
  onChange,
  compact = false,
  displayButtons = false
}: {
  value: PreviewTextSize;
  onChange: (value: PreviewTextSize) => void;
  compact?: boolean;
  displayButtons?: boolean;
}) {
  return (
    <fieldset className={[
      'settings-text-size',
      compact ? 'settings-text-size--compact' : '',
      displayButtons ? 'settings-text-size--display-buttons' : ''
    ].filter(Boolean).join(' ')}>
      <legend>Text size</legend>
      {!compact && <p>Adjust text throughout this Preview.</p>}
      <div className="settings-text-size__options">
        {sizes.map(size => displayButtons ? (
          <button
            key={size.value}
            type="button"
            className="settings-text-size__display-button"
            data-text-size={size.value}
            aria-label={`${size.label} text size`}
            aria-pressed={value === size.value}
            onClick={() => onChange(size.value)}
          >
            <span className="settings-text-size__display-mark" aria-hidden="true">Aa</span>
            <span className="settings-text-size__display-bars" aria-hidden="true">
              {[0, 1, 2].map(level => (
                <span key={level} className="settings-text-size__display-bar" />
              ))}
            </span>
            <span className="settings-text-size__display-label">{size.label}</span>
          </button>
        ) : (
          <label
            key={size.value}
            className={`settings-text-size__option${value === size.value ? ' settings-text-size__option--selected' : ''}`}
          >
            <input
              type="radio"
              name={compact ? 'settings-menu-text-size' : 'preview-text-size'}
              value={size.value}
              checked={value === size.value}
              onChange={() => onChange(size.value)}
            />
            <span>{size.label}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
