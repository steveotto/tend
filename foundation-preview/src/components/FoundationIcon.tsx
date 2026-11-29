import { CardioRunnerIcon } from './CardioActivitySummary.tsx';
import { MarriageIcon } from './MarriageIcon.tsx';

export function FoundationIcon({ id }: { id: string }) {
  return id === 'health-cardio'
    ? <CardioRunnerIcon className="foundation-runner-icon" />
    : <MarriageIcon group="foundations" id={id} />;
}
