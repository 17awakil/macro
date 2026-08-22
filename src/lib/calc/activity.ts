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
 * Steps the sedentary (BMR × 1.2) baseline already accounts for. Only movement
 * ABOVE this is credited as extra burn, so ordinary daily pottering that the
 * baseline already assumes isn't counted twice. Tunable in one place.
 */
export const SEDENTARY_STEP_BASELINE = 3000

/**
 * Constants for the ambulation (walking / running / stairs) energy model.
 *
 * Why distance and not steps: a step is not a fixed amount of work. A 6 km run
 * and a 6 km stroll cost wildly different amounts of energy, and the run gets
 * there in FEWER steps because the stride is longer. Charging per step gets
 * both cases wrong in opposite directions. Energy per kg per km, on the other
 * hand, is close to constant within a gait and barely varies with pace — that
 * makes it the right unit to bill in.
 *
 * These are NET values (the resting cost is already covered by the sedentary
 * baseline in the calorie-target model, so it must not be added again here).
 */
export const AMBULATION_CONSTANTS = {
  /** Net cost of walking, kcal per kg of body weight per km. */
  WALK_KCAL_PER_KG_KM: 0.5,
  /** Net cost of running, kcal per kg per km — roughly pace-independent. */
  RUN_KCAL_PER_KG_KM: 0.93,
  /**
   * Net cost of climbing one "flight" (Apple counts a flight as ~3 m of rise),
   * kcal per kg. Vertical work m·g·h at ~23% muscular efficiency. The
   * horizontal part of stair-climbing is already in the step/distance figure,
   * so this adds only the vertical increment.
   */
  FLIGHT_KCAL_PER_KG: 0.03,
  /** Typical walking cadence — the stride at which we call movement "walking". */
  WALK_STEPS_PER_KM: 1400,
  /** Typical running cadence — longer stride, so fewer steps for the same km. */
  RUN_STEPS_PER_KM: 900,
} as const

export interface AmbulationInputs {
  /** Steps for the day as reported by the phone. */
  steps?: number | null
  /** Walking+running distance for the day, km. Omit and it's inferred from steps. */
  distanceKm?: number | null
  /** Flights of stairs climbed. */
  flights?: number | null
  weightKg: number
  /**
   * Distance already accounted for by a separately-logged workout (e.g. a run
   * the user logged by hand). Deducted before costing, so one run isn't paid
   * for twice — once as a workout and again inside the day's step total.
   */
  excludedDistanceKm?: number | null
  /** Steps belonging to those same logged workouts. */
  excludedSteps?: number | null
}

export interface AmbulationBreakdown {
  /** Total credited burn, kcal. */
  calories: number
  /** Distance left after removing logged workouts and the sedentary baseline. */
  activeDistanceKm: number
  activeSteps: number
  /** Measured cadence of the credited movement, or null when unknown. */
  stepsPerKm: number | null
  /** 0 = walking pace, 1 = running pace, in between = a mixed day. */
  runBlend: number
  /** Effective kcal per kg per km applied. */
  kcalPerKgKm: number
  distanceCalories: number
  flightCalories: number
  /** True when distance wasn't reported and was inferred from step count. */
  distanceEstimated: boolean
}

function nonNegative(n: number | null | undefined): number {
  const v = Number(n)
  return Number.isFinite(v) && v > 0 ? v : 0
}

/**
 * Estimate the day's ambulation burn from whatever the phone reported.
 *
 * Order matters: deduct separately-logged workouts first (that distance is
 * already paid for elsewhere), then the sedentary baseline (which represents
 * incidental walking, so it's removed at a WALKING stride — deducting it
 * proportionally would wrongly eat into a run's long-stride distance).
 */
export function estimateAmbulationCalories(inputs: AmbulationInputs): AmbulationBreakdown {
  const C = AMBULATION_CONSTANTS
  const weightKg = nonNegative(inputs.weightKg)

  const reportedSteps = nonNegative(inputs.steps)
  const reportedDistance = nonNegative(inputs.distanceKm)
  const flights = nonNegative(inputs.flights)

  // 1. Remove movement already credited to a logged workout.
  let steps = Math.max(0, reportedSteps - nonNegative(inputs.excludedSteps))
  let distanceKm = Math.max(0, reportedDistance - nonNegative(inputs.excludedDistanceKm))

  // 2. Fall back to a step-derived distance when the phone only sent steps
  //    (older Shortcut, manual entry). Assumes a walking stride.
  const distanceEstimated = reportedDistance === 0 && steps > 0
  if (distanceEstimated) distanceKm = steps / C.WALK_STEPS_PER_KM

  // 3. Remove the sedentary baseline, in walking currency.
  const baselineSteps = Math.min(steps, SEDENTARY_STEP_BASELINE)
  const baselineKm = baselineSteps / C.WALK_STEPS_PER_KM
  steps = Math.max(0, steps - baselineSteps)
  distanceKm = Math.max(0, distanceKm - baselineKm)

  // 4. Read the gait off the stride length. Long stride (few steps per km) is
  //    running; short stride is walking; a mixed day lands in between, and so
  //    does its cost. With no step count we can't tell, so assume walking.
  const stepsPerKm = distanceKm > 0 && steps > 0 ? steps / distanceKm : null
  const runBlend =
    stepsPerKm === null
      ? 0
      : Math.min(
          1,
          Math.max(0, (C.WALK_STEPS_PER_KM - stepsPerKm) / (C.WALK_STEPS_PER_KM - C.RUN_STEPS_PER_KM)),
        )
  const kcalPerKgKm = C.WALK_KCAL_PER_KG_KM + runBlend * (C.RUN_KCAL_PER_KG_KM - C.WALK_KCAL_PER_KG_KM)

  const distanceCalories = distanceKm * kcalPerKgKm * weightKg
  const flightCalories = flights * C.FLIGHT_KCAL_PER_KG * weightKg

  return {
    calories: Math.round(distanceCalories + flightCalories),
    activeDistanceKm: Math.round(distanceKm * 100) / 100,
    activeSteps: Math.round(steps),
    stepsPerKm: stepsPerKm === null ? null : Math.round(stepsPerKm),
    runBlend: Math.round(runBlend * 100) / 100,
    kcalPerKgKm: Math.round(kcalPerKgKm * 1000) / 1000,
    distanceCalories: Math.round(distanceCalories),
    flightCalories: Math.round(flightCalories),
    distanceEstimated,
  }
}

/**
 * Steps-only convenience wrapper. Kept for manual entry and the AI activity
 * parser, where a step count is all we have. Prefer
 * `estimateAmbulationCalories` anywhere distance or flights are available.
 */
export function calculateStepCalories(steps: number, weight_kg: number): number {
  return estimateAmbulationCalories({ steps, weightKg: weight_kg }).calories
}

/**
 * How much of the day's walking/running is already covered by hand-logged
 * workouts, so it can be deducted from the phone's whole-day totals.
 *
 * Only distance-bearing walk/run entries count: those are the ones whose
 * kilometres also show up in the phone's distance figure. (A gym or soccer
 * session also adds steps the phone counts, but without a distance there's
 * nothing reliable to net out, so it is left alone.)
 */
export function loggedAmbulationOverlap(
  logs: { activity_type: string; distance_km?: number | null }[],
): { distanceKm: number; steps: number } {
  const C = AMBULATION_CONSTANTS
  let distanceKm = 0
  let steps = 0
  for (const log of logs) {
    if (log.activity_type === 'steps') continue
    const d = Number(log.distance_km)
    if (!Number.isFinite(d) || d <= 0) continue
    if (!supportsPace(log.activity_type)) continue
    distanceKm += d
    steps += d * (log.activity_type.startsWith('running') ? C.RUN_STEPS_PER_KM : C.WALK_STEPS_PER_KM)
  }
  return { distanceKm, steps: Math.round(steps) }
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
