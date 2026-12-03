import { SettingsSwitch } from './SettingsSwitch.tsx';

export function ScoringFeedbackSettings({
  enabled,
  onChange
}: {
  enabled: boolean;
  onChange: (enabled: boolean) => void;
}) {
  return (
    <div className="scoring-feedback-settings">
      <div className="scoring-feedback-settings__row">
        <div className="scoring-feedback-settings__copy">
          <span className="scoring-feedback-settings__label">Show scoring feedback</span>
          <span className="scoring-feedback-settings__description">
            See how tending a Rhythm affects your scores.
          </span>
        </div>
        <SettingsSwitch
          label="Show scoring feedback"
          checked={enabled}
          onChange={onChange}
        />
      </div>
    </div>
  );
}
