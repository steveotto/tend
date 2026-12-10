export function ConnectionLoggingOption({
  checked,
  source,
  onChange
}: {
  checked: boolean;
  source: 'Rhythm' | 'Spark';
  onChange: (checked: boolean) => void;
}) {
  return (
    <label className="rhythm-editor__association-checkbox">
      <input type="checkbox" checked={checked} onChange={event => onChange(event.currentTarget.checked)} />
      <span>
        <strong>Also log a connection</strong>
        <small>When you Tend this {source}, record a connection with the people selected.</small>
      </span>
    </label>
  );
}
