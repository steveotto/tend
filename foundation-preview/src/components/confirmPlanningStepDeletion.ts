export function confirmPlanningStepDeletion(): boolean {
  return window.confirm(
    'Delete this step? The linked planning Spark and its completion history will also be removed. The Rhythm or event, other steps, and unrelated history will remain.'
  );
}
