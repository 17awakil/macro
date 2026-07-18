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

/**
 * Steps the sedentary (BMR × 1.2) baseline already accounts for. Only steps
 * ABOVE this count are credited as extra burn, so ordinary daily movement that
 * the baseline already assumes isn't counted twice. Tunable in one place.
 */
export const SEDENTARY_STEP_BASELINE = 3000

export function calculateStepCalories(steps: number, weight_kg: number): number {
  const activeSteps = Math.max(0, steps - SEDENTARY_STEP_BASELINE)
  return Math.round(activeSteps * 0.04 * (weight_kg / 70))
}

// Activity types where distance + time gives a better, pace-aware estimate.
export const PACE_TYPES = new Set([
  'running_moderate',
  'running_fast',
  'walking_casual',
  'walking_brisk',
])

export function supportsPace(activityType: string): boolean {
  return PACE_TYPES.has(activityType)
}

// MET derived from running/walking speed using the ACSM energy equations
// (flat ground). Running: VO2 = 0.2·v + 3.5 → MET ≈ 0.95·speed(km/h) + 1.
// Walking: VO2 = 0.1·v + 3.5 → MET ≈ 0.48·speed(km/h) + 1.
// Returns null for activities where pace→MET isn't reliable.
export function paceDerivedMet(activityType: string, speedKmh: number): number | null {
  if (!isFinite(speedKmh) || speedKmh <= 0) return null
  if (activityType.startsWith('running')) {
    return Math.max(MET_VALUES.walking_brisk, 0.95 * speedKmh + 1)
  }
  if (activityType.startsWith('walking')) {
    return Math.max(2, 0.48 * speedKmh + 1)
  }
  return null
}

// Calories for a distance-based effort using pace-derived MET.
// Returns null when inputs are incomplete so the caller can fall back to
// the fixed MET table.
export function calculatePaceCalories(
  activityType: string,
  distanceKm: number,
  durationMin: number,
  weightKg: number,
): number | null {
  if (
    !distanceKm || !durationMin || !weightKg ||
    distanceKm <= 0 || durationMin <= 0
  ) {
    return null
  }
  const speedKmh = distanceKm / (durationMin / 60)
  const met = paceDerivedMet(activityType, speedKmh)
  if (met === null) return null
  return Math.round(met * weightKg * (durationMin / 60))
}

// "5:30 /km" style pace label from distance and time.
export function formatPace(distanceKm: number, durationMin: number): string | null {
  if (!distanceKm || !durationMin || distanceKm <= 0 || durationMin <= 0) return null
  const paceMinPerKm = durationMin / distanceKm
  const m = Math.floor(paceMinPerKm)
  const s = Math.round((paceMinPerKm - m) * 60)
  // Handle rounding 59.6s → 60s
  const mm = s === 60 ? m + 1 : m
  const ss = s === 60 ? 0 : s
  return `${mm}:${ss.toString().padStart(2, '0')} /km`
}
