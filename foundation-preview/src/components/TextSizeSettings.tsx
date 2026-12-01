import type { PreviewTextSize } from '../domain/preview-state.ts';

const sizes: { value: PreviewTextSize; label: string }[] = [
  { value: 'small', label: 'Small' },
  { value: 'medium', label: 'Medium' },
  { value: 'large', label: 'Large' }
];

export function TextSizeSettings({
  value,
  onChange,
  compact = false
}: {
  value: PreviewTextSize;
  onChange: (value: PreviewTextSize) => void;
  compact?: boolean;
}) {
  return (
    <fieldset className={`settings-text-size${compact ? ' settings-text-size--compact' : ''}`}>
      <legend>Text size</legend>
      {!compact && <p>Adjust text throughout this Preview.</p>}
      <div className="settings-text-size__options">
        {sizes.map(size => (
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
