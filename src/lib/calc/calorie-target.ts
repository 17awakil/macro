import type { Sex, Goal } from '@/lib/types'

/**
 * Dynamic daily-energy-expenditure model.
 *
 * Root problem this fixes: the legacy model multiplied BMR by an "activity
 * multiplier" (light/moderate/active) to get TDEE, which *bakes an assumed
 * amount of exercise into the target*, and then the app ADDED logged steps and
 * workouts on top of that target — counting activity twice.
 *
 * This service starts from a SEDENTARY baseline (BMR × 1.2, basic daily living
 * only) and adds the day's tracked activity exactly once, discounted by
 * confidence factors. All numbers are kept at full precision; round only for
 * display.
 */

// ---------- configurable constants (single source of truth, no magic numbers) ----------

export const CALORIE_TARGET_CONSTANTS = {
  /** Sedentary "basic daily living" factor applied to BMR. */
  SEDENTARY_MULTIPLIER: 1.2,
  /** Step-tracker estimates are optimistic; trust 85% of them. */
  STEP_CONFIDENCE_FACTOR: 0.85,
  /** MET-based workout estimates are rougher; trust 80% of them. */
  WORKOUT_CONFIDENCE_FACTOR: 0.8,
  /** Energy density of body fat. */
  CALORIES_PER_KG: 7700,
  /**
   * Safety guardrails — NOT personalized medical advice. Absolute minimum daily
   * intake; an aggressive weekly-loss target can never drive intake below these.
   * These are the widely-cited safe minimums, deliberately NOT scaled by BMR so
   * that a configured deficit is still honored on low-activity days.
   */
  MIN_CALORIE_TARGET_MALE: 1500,
  MIN_CALORIE_TARGET_FEMALE: 1200,
  /**
   * Sanity ceiling for a single day's activity credit (kcal). Guards the target
   * against corrupt/implausible activity values (bad sensor, duplicate import).
   */
  MAX_DAILY_ACTIVITY_CALORIES: 6000,
} as const

export type CalculationMode = 'STATIC_ACTIVITY_MODE' | 'DYNAMIC_ACTIVITY_MODE'

export const STATIC_ACTIVITY_MODE: CalculationMode = 'STATIC_ACTIVITY_MODE'
export const DYNAMIC_ACTIVITY_MODE: CalculationMode = 'DYNAMIC_ACTIVITY_MODE'

// ---------- types ----------

export interface CalorieTargetInputs {
  sex: Sex
  /** Mifflin-St Jeor BMR, kcal. Full precision (do not pre-round). */
  bmr: number
  /**
   * Desired weekly weight-change rate, kg (magnitude). The `goal` decides its
   * direction: subtracted as a deficit when losing, added as a surplus when
   * gaining, ignored when maintaining. Negative/NaN treated as 0.
   */
  weeklyLossKg: number
  /** Direction of the calorie adjustment. Defaults to 'lose' (back-compat). */
  goal?: Goal
  /** Defaults to DYNAMIC_ACTIVITY_MODE. */
  mode?: CalculationMode

  // --- DYNAMIC mode inputs (ignored in STATIC mode) ---
  /** Estimated calories from steps for the day (already incremental above baseline). */
  estimatedStepCalories?: number | null
  /** Estimated calories from logged workouts for the day. */
  estimatedWorkoutCalories?: number | null

  // --- STATIC mode input (ignored in DYNAMIC mode) ---
  /** Legacy activity multiplier, e.g. 1.375. Only used in STATIC mode. */
  activityMultiplier?: number | null

  // --- optional overrides for the configurable constants ---
  stepConfidenceFactor?: number
  workoutConfidenceFactor?: number
}

export interface CalorieTargetBreakdown {
  mode: CalculationMode
  goal: Goal
  bmr: number
  sedentaryBaseline: number
  estimatedStepCalories: number
  adjustedStepCalories: number
  estimatedWorkoutCalories: number
  adjustedWorkoutCalories: number
  dailyMaintenance: number
  /** Calories cut for a fat-loss goal (0 when maintaining or gaining). */
  dailyDeficit: number
  /** Calories added for a muscle-gain goal (0 when maintaining or losing). */
  dailySurplus: number
  rawCalorieTarget: number
  minimumCalorieTarget: number
  finalCalorieTarget: number
  /** True when the safe minimum raised the target above the raw calculation. */
  minimumApplied: boolean
  /** True when an activity input was out of range and was normalized/clamped. */
  activityInputsClamped: boolean
}

// ---------- helpers ----------

/**
 * Normalize an activity-calorie input: reject negative / NaN / null / infinite
 * (→ 0), and clamp implausibly large values to a configurable ceiling so a
 * corrupt reading can't inflate the target. Returns the safe value plus whether
 * anything was clamped (for transparency).
 */
export function normalizeActivityCalories(
  value: number | null | undefined,
  max: number = CALORIE_TARGET_CONSTANTS.MAX_DAILY_ACTIVITY_CALORIES,
): { value: number; clamped: boolean } {
  const n = Number(value)
  if (!Number.isFinite(n) || n <= 0) return { value: 0, clamped: false }
  if (n > max) return { value: max, clamped: true }
  return { value: n, clamped: false }
}

/**
 * Weekly weight-loss rate → daily calorie deficit.
 *   dailyDeficit = weeklyLossKg × 7700 ÷ 7
 * Negative or non-finite rates are treated as no deficit.
 */
export function weeklyLossToDailyDeficit(
  weeklyLossKg: number,
  caloriesPerKg: number = CALORIE_TARGET_CONSTANTS.CALORIES_PER_KG,
): number {
  const rate = Number(weeklyLossKg)
  if (!Number.isFinite(rate) || rate <= 0) return 0
  return (rate * caloriesPerKg) / 7
}

/**
 * The safe minimum calorie target: the absolute sex-based floor. A safety
 * guardrail, not a personalized medical recommendation. Not scaled by BMR, so a
 * configured deficit is honored even on fully sedentary days (as long as it
 * stays above this floor).
 */
export function minimumCalorieTarget(sex: Sex): number {
  const c = CALORIE_TARGET_CONSTANTS
  return sex === 'male' ? c.MIN_CALORIE_TARGET_MALE : c.MIN_CALORIE_TARGET_FEMALE
}

// ---------- main service ----------

/**
 * Compute a transparent daily calorie target from a dynamic (or legacy static)
 * energy-expenditure model. Pure function — full precision, no display rounding.
 */
export function computeCalorieTarget(inputs: CalorieTargetInputs): CalorieTargetBreakdown {
  const c = CALORIE_TARGET_CONSTANTS
  const mode = inputs.mode ?? DYNAMIC_ACTIVITY_MODE

  const bmr = Number(inputs.bmr)
  if (!Number.isFinite(bmr) || bmr <= 0) {
    throw new Error(`computeCalorieTarget: invalid bmr (${inputs.bmr})`)
  }

  const sedentaryBaseline = bmr * c.SEDENTARY_MULTIPLIER
  const stepFactor = inputs.stepConfidenceFactor ?? c.STEP_CONFIDENCE_FACTOR
  const workoutFactor = inputs.workoutConfidenceFactor ?? c.WORKOUT_CONFIDENCE_FACTOR

  let dailyMaintenance: number
  let estimatedStepCalories = 0
  let adjustedStepCalories = 0
  let estimatedWorkoutCalories = 0
  let adjustedWorkoutCalories = 0
  let activityInputsClamped = false

  if (mode === STATIC_ACTIVITY_MODE) {
    // Legacy behavior: the activity multiplier already accounts for exercise,
    // so daily activity is intentionally NOT added (would double-count).
    const multiplier = Number(inputs.activityMultiplier)
    if (!Number.isFinite(multiplier) || multiplier <= 0) {
      throw new Error(
        `computeCalorieTarget: STATIC mode requires a valid activityMultiplier (${inputs.activityMultiplier})`,
      )
    }
    dailyMaintenance = bmr * multiplier
  } else {
    // Dynamic: sedentary baseline + today's activity, counted exactly once and
    // discounted by confidence factors.
    const step = normalizeActivityCalories(inputs.estimatedStepCalories)
    const workout = normalizeActivityCalories(inputs.estimatedWorkoutCalories)
    activityInputsClamped = step.clamped || workout.clamped

    estimatedStepCalories = step.value
    estimatedWorkoutCalories = workout.value
    adjustedStepCalories = estimatedStepCalories * stepFactor
    adjustedWorkoutCalories = estimatedWorkoutCalories * workoutFactor

    dailyMaintenance = sedentaryBaseline + adjustedStepCalories + adjustedWorkoutCalories
  }

  // The weekly-rate magnitude becomes a deficit, a surplus, or nothing,
  // depending on the goal. This is what makes the target respond to the goal.
  const goal: Goal = inputs.goal ?? 'lose'
  const dailyRateEnergy = weeklyLossToDailyDeficit(inputs.weeklyLossKg)
  const dailyDeficit = goal === 'lose' ? dailyRateEnergy : 0
  const dailySurplus = goal === 'gain' ? dailyRateEnergy : 0

  const rawCalorieTarget = dailyMaintenance - dailyDeficit + dailySurplus
  const minimum = minimumCalorieTarget(inputs.sex)
  const minimumApplied = rawCalorieTarget < minimum
  const finalCalorieTarget = Math.max(rawCalorieTarget, minimum)

  return {
    mode,
    goal,
    bmr,
    sedentaryBaseline,
    estimatedStepCalories,
    adjustedStepCalories,
    estimatedWorkoutCalories,
    adjustedWorkoutCalories,
    dailyMaintenance,
    dailyDeficit,
    dailySurplus,
    rawCalorieTarget,
    minimumCalorieTarget: minimum,
    finalCalorieTarget,
    minimumApplied,
    activityInputsClamped,
  }
}
