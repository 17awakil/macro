export const MET_VALUES: Record<string, number> = {
  walking_casual: 3.5,
  walking_brisk: 4.5,
  running_moderate: 8.0,
  running_fast: 11.0,
  cycling_moderate: 7.5,
  soccer_casual: 7.0,
  soccer_competitive: 10.0,
  lifting_moderate: 5.0,
  lifting_heavy: 6.0,
  hiit: 9.0,
}

export const ACTIVITY_LABELS: Record<string, string> = {
  walking_casual: 'Walking (casual)',
  walking_brisk: 'Walking (brisk)',
  running_moderate: 'Running',
  running_fast: 'Running (fast)',
  cycling_moderate: 'Cycling',
  soccer_casual: 'Soccer (casual)',
  soccer_competitive: 'Soccer',
  lifting_moderate: 'Lifting',
  lifting_heavy: 'Lifting (heavy)',
  hiit: 'HIIT',
  steps: 'Steps',
  custom: 'Custom',
}

export function calculateActivityCalories(
  met: number,
  weight_kg: number,
  duration_min: number,
): number {
  return Math.round(met * weight_kg * (duration_min / 60))
}

export function calculateStepCalories(steps: number, weight_kg: number): number {
  const activeSteps = Math.max(0, steps - 3000)
  return Math.round(activeSteps * 0.04 * (weight_kg / 70))
}
