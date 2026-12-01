import type { PreviewTextSize } from '../domain/preview-state.ts';

const sizes: { value: PreviewTextSize; label: string }[] = [
  { value: 'small', label: 'Small' },
  { value: 'medium', label: 'Medium' },
  { value: 'large', label: 'Large' }
];

const sizeLabels: Record<PreviewTextSize, string> = {
  small: 'Small',
  medium: 'Medium',
  large: 'Large'
};

const nextTextSize: Record<PreviewTextSize, PreviewTextSize> = {
  small: 'medium',
  medium: 'large',
  large: 'small'
};

export function TextSizeSettings({
  value,
  onChange,
  compact = false,
  cycleButton = false,
  legendHidden = false,
  description
}: {
  value: PreviewTextSize;
  onChange: (value: PreviewTextSize) => void;
  compact?: boolean;
  cycleButton?: boolean;
  legendHidden?: boolean;
  description?: string;
}) {
  return (
    <fieldset
      className="settings-text-size"
      {...(legendHidden ? { 'aria-label': 'Text size' } : {})}
    >
      {!legendHidden && <legend>Text size</legend>}
      {!compact && <p>Adjust text throughout this Preview.</p>}
      {description && <p className="settings-text-size__description">{description}</p>}
      {cycleButton ? (
        <div className="settings-text-size__cycle-row">
          <button
            type="button"
            className="settings-text-size__cycle-button"
            data-text-size={value}
            aria-label={`Text size: ${sizeLabels[value]}. Activate to change to ${sizeLabels[nextTextSize[value]]}.`}
            title={`Change text size from ${sizeLabels[value]} to ${sizeLabels[nextTextSize[value]]}`}
            onClick={() => onChange(nextTextSize[value])}
          >
            <span className="settings-text-size__cycle-mark" aria-hidden="true">Aa</span>
            <span className="settings-text-size__cycle-bars" aria-hidden="true">
              <i />
              <i />
              <i />
            </span>
          </button>
          <span className="settings-text-size__cycle-label">{sizeLabels[value]}</span>
        </div>
      ) : (
        <div className="settings-text-size__options">
          {sizes.map(size => (
            <label
              key={size.value}
              className={`settings-text-size__option${value === size.value ? ' settings-text-size__option--selected' : ''}`}
            >
              <input
                type="radio"
                name="preview-text-size"
                value={size.value}
                checked={value === size.value}
                onChange={() => onChange(size.value)}
              />
              <span>{size.label}</span>
            </label>
          ))}
        </div>
      )}
    </fieldset>
  );
}
