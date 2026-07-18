import type { Sex, Goal } from '@/lib/types'
import {
  computeCalorieTarget,
  DYNAMIC_ACTIVITY_MODE,
  type CalculationMode,
  type CalorieTargetBreakdown,
} from '@/lib/calc/calorie-target'

// ---------- pure calculation functions ----------
// These trust their inputs. Call calculateDailyTargets() for safe end-to-end use.

export function calculateBMR(params: {
  weight_kg: number
  height_cm: number
  age: number
  sex: Sex
}): number {
  const { weight_kg, height_cm, age, sex } = params
  if (!weight_kg || !height_cm || !age || age <= 0) {
    throw new Error(`calculateBMR: invalid inputs (weight=${weight_kg}, height=${height_cm}, age=${age})`)
  }
  const base = 10 * weight_kg + 6.25 * height_cm - 5 * age
  return sex === 'male' ? base + 5 : base - 161
}

/**
 * @deprecated Legacy TDEE = BMR × activity multiplier. This bakes an assumed
 * amount of exercise into maintenance and, combined with logging steps/workouts
 * separately, double-counts activity. Prefer the dynamic model in
 * `@/lib/calc/calorie-target`. Retained for STATIC_ACTIVITY_MODE / back-compat.
 */
export function calculateTDEE(bmr: number, activityMultiplier: number): number {
  if (!bmr || !activityMultiplier) {
    throw new Error(`calculateTDEE: invalid inputs (bmr=${bmr}, multiplier=${activityMultiplier})`)
  }
  return bmr * activityMultiplier
}

/**
 * @deprecated Thin wrapper over the legacy static model. Prefer
 * `computeCalorieTarget` from `@/lib/calc/calorie-target`, which returns a full
 * transparent breakdown and a `minimumApplied` flag instead of a boolean.
 */
export function calculateDailyTarget(params: {
  tdee: number
  weekly_loss_kg: number
  bmr: number
  sex: Sex
}): { target: number; floorHit: boolean } {
  const { tdee, weekly_loss_kg, bmr, sex } = params
  const deficit_per_day = (weekly_loss_kg * 7700) / 7
  const raw_target = tdee - deficit_per_day
  const floor = sex === 'male' ? Math.max(1500, bmr * 1.1) : Math.max(1200, bmr * 1.1)
  const target = Math.max(raw_target, floor)
  return { target: Math.round(target), floorHit: raw_target < floor }
}

export function calculateMacroTargets(params: {
  target_calories: number
  weight_kg: number
}): { protein_g: number; fat_g: number; carbs_g: number } {
  const { target_calories, weight_kg } = params
  const protein_g = Math.round(2.0 * weight_kg * 2) / 2
  const fat_g = Math.round(0.8 * weight_kg * 2) / 2
  const protein_kcal = protein_g * 4
  const fat_kcal = fat_g * 9
  const carbs_kcal = Math.max(0, target_calories - protein_kcal - fat_kcal)
  const carbs_g = Math.round((carbs_kcal / 4) * 2) / 2
  return { protein_g, fat_g, carbs_g }
}

export function calculateAge(birthdate: string): number {
  const birth = new Date(birthdate)
  const today = new Date()
  let age = today.getFullYear() - birth.getFullYear()
  const monthDiff = today.getMonth() - birth.getMonth()
  if (monthDiff < 0 || (monthDiff === 0 && today.getDate() < birth.getDate())) age--
  return age
}

// ---------- safe pipeline ----------

export interface TDEERawInputs {
  sex: Sex | null | undefined
  birthdate: string | null | undefined
  height_cm: number | string | null | undefined
  weight_kg: number | string | null | undefined
  activity_multiplier: number | string | null | undefined
  weekly_loss_kg: number | string | null | undefined
  /** Goal direction. Defaults to 'lose'. Drives whether the weekly rate is a
   *  deficit ('lose'), a surplus ('gain'), or ignored ('maintain'). */
  goal?: Goal | null | undefined
  /**
   * Calculation mode. Defaults to DYNAMIC (sedentary baseline + tracked
   * activity). Pass STATIC to use the legacy activity multiplier without adding
   * logged activity.
   */
  mode?: CalculationMode
  /**
   * DYNAMIC mode only: the day's estimated step / workout calories. Omit (or
   * leave 0) to get the zero-activity baseline target — e.g. the Settings
   * preview or a day with no logged activity.
   */
  estimated_step_calories?: number | null
  estimated_workout_calories?: number | null
}

export interface TDEEResult {
  bmr: number
  /** Daily maintenance (kcal). In DYNAMIC mode this is the sedentary baseline
   *  plus the day's confidence-adjusted activity; in STATIC mode, BMR × multiplier. */
  tdee: number
  target: number
  /** True when the safe-minimum guardrail raised the target. */
  floorHit: boolean
  protein_g: number
  fat_g: number
  carbs_g: number
  weight_kg: number
  /** Full transparent calorie breakdown (unrounded) for UI disclosure. */
  breakdown: CalorieTargetBreakdown
}

export type TDEEOutcome =
  | { ok: true; result: TDEEResult }
  | { ok: false; missing: string[] }

/**
 * Safe entry point for TDEE + macro calculation.
 * Returns { ok: false, missing } when any required field is absent or invalid
 * instead of throwing or producing garbage values.
 */
export function calculateDailyTargets(inputs: TDEERawInputs): TDEEOutcome {
  const mode = inputs.mode ?? DYNAMIC_ACTIVITY_MODE
  const missing: string[] = []

  if (!inputs.sex) missing.push('sex')
  if (!inputs.birthdate) missing.push('date of birth')

  const height = Number(inputs.height_cm)
  if (!inputs.height_cm || isNaN(height) || height <= 0) missing.push('height')

  const weight = Number(inputs.weight_kg)
  if (!inputs.weight_kg || isNaN(weight) || weight <= 0) missing.push('current weight')

  // The activity multiplier is only required by the legacy STATIC model. The
  // DYNAMIC model derives maintenance from a sedentary baseline plus tracked
  // activity, so a multiplier is not needed there.
  const multiplier = Number(inputs.activity_multiplier)
  const multiplierValid = !!inputs.activity_multiplier && !isNaN(multiplier) && multiplier > 0
  if (mode === 'STATIC_ACTIVITY_MODE' && !multiplierValid) missing.push('activity level')

  if (missing.length > 0) return { ok: false, missing }

  const age = calculateAge(inputs.birthdate!)
  if (age <= 0 || age > 120) return { ok: false, missing: ['valid date of birth'] }

  const weeklyLoss = Number(inputs.weekly_loss_kg) || 0.5

  const bmr = calculateBMR({ weight_kg: weight, height_cm: height, age, sex: inputs.sex! })

  const breakdown = computeCalorieTarget({
    sex: inputs.sex!,
    bmr,
    weeklyLossKg: weeklyLoss,
    goal: inputs.goal ?? 'lose',
    mode,
    activityMultiplier: multiplierValid ? multiplier : undefined,
    estimatedStepCalories: inputs.estimated_step_calories,
    estimatedWorkoutCalories: inputs.estimated_workout_calories,
  })

  const target = Math.round(breakdown.finalCalorieTarget)
  const { protein_g, fat_g, carbs_g } = calculateMacroTargets({ target_calories: target, weight_kg: weight })

  return {
    ok: true,
    result: {
      bmr: Math.round(bmr),
      tdee: Math.round(breakdown.dailyMaintenance),
      target,
      floorHit: breakdown.minimumApplied,
      protein_g,
      fat_g,
      carbs_g,
      weight_kg: weight,
      breakdown,
    },
  }
}
