import { describe, it, expect } from 'vitest'
import {
  computeCalorieTarget,
  normalizeActivityCalories,
  weeklyLossToDailyDeficit,
  minimumCalorieTarget,
  CALORIE_TARGET_CONSTANTS,
  STATIC_ACTIVITY_MODE,
  DYNAMIC_ACTIVITY_MODE,
} from './calorie-target'
import { calculateBMR, calculateDailyTargets } from './tdee'

// Spec reference values: BMR 1785 → sedentary baseline 2142, deficit(0.5kg/wk) 550.
const BMR = 1785
const c = CALORIE_TARGET_CONSTANTS

describe('Mifflin-St Jeor BMR', () => {
  it('1. computes male BMR', () => {
    // 10*80 + 6.25*180 - 5*30 + 5 = 1780
    expect(calculateBMR({ weight_kg: 80, height_cm: 180, age: 30, sex: 'male' })).toBe(1780)
  })

  it('2. computes female BMR', () => {
    // 10*80 + 6.25*180 - 5*30 - 161 = 1614
    expect(calculateBMR({ weight_kg: 80, height_cm: 180, age: 30, sex: 'female' })).toBe(1614)
  })
})

describe('sedentary baseline', () => {
  it('3. baseline = BMR × 1.2', () => {
    const r = computeCalorieTarget({ sex: 'male', bmr: BMR, weeklyLossKg: 0 })
    expect(r.sedentaryBaseline).toBe(2142)
    // With no activity, maintenance equals the sedentary baseline.
    expect(r.dailyMaintenance).toBe(2142)
  })
})

describe('weekly loss → daily deficit', () => {
  it('4. 0.5 kg/week → 550 kcal/day', () => {
    expect(weeklyLossToDailyDeficit(0.5)).toBe(550)
    const r = computeCalorieTarget({ sex: 'male', bmr: BMR, weeklyLossKg: 0.5 })
    expect(r.dailyDeficit).toBe(550)
  })

  it('4b. negative / non-finite rate → no deficit', () => {
    expect(weeklyLossToDailyDeficit(-1)).toBe(0)
    expect(weeklyLossToDailyDeficit(NaN)).toBe(0)
  })
})

describe('dynamic target — formula outputs', () => {
  it('5. no exercise: target = baseline − deficit (1592), above the 1500 floor', () => {
    const r = computeCalorieTarget({ sex: 'male', bmr: BMR, weeklyLossKg: 0.5 })
    expect(r.dailyMaintenance).toBe(2142)
    expect(r.rawCalorieTarget).toBe(1592) // 2142 − 550
    // 1592 > 1500 floor → full deficit honored on a sedentary day, no clamp
    expect(r.finalCalorieTarget).toBe(1592)
    expect(r.minimumApplied).toBe(false)
  })

  it('6. steps only: confidence-adjusted steps added once', () => {
    const r = computeCalorieTarget({
      sex: 'male',
      bmr: BMR,
      weeklyLossKg: 0.5,
      estimatedStepCalories: 300,
    })
    expect(r.adjustedStepCalories).toBeCloseTo(255, 10) // 300 × 0.85
    expect(r.adjustedWorkoutCalories).toBe(0)
    expect(r.dailyMaintenance).toBeCloseTo(2397, 10) // 2142 + 255
    expect(r.rawCalorieTarget).toBeCloseTo(1847, 10) // 2397 − 550
  })

  it('7. workout only: confidence-adjusted workout added once', () => {
    const r = computeCalorieTarget({
      sex: 'male',
      bmr: BMR,
      weeklyLossKg: 0.5,
      estimatedWorkoutCalories: 500,
    })
    expect(r.adjustedWorkoutCalories).toBeCloseTo(400, 10) // 500 × 0.80
    expect(r.adjustedStepCalories).toBe(0)
    expect(r.dailyMaintenance).toBeCloseTo(2542, 10) // 2142 + 400
    expect(r.finalCalorieTarget).toBeCloseTo(1992, 10) // 1992 > floor 1963.5, no clamp
    expect(r.minimumApplied).toBe(false)
  })

  it('8. steps + workout: matches the spec active-day example (~2247)', () => {
    const r = computeCalorieTarget({
      sex: 'male',
      bmr: BMR,
      weeklyLossKg: 0.5,
      estimatedStepCalories: 300,
      estimatedWorkoutCalories: 500,
    })
    expect(r.adjustedStepCalories).toBeCloseTo(255, 10)
    expect(r.adjustedWorkoutCalories).toBeCloseTo(400, 10)
    expect(r.dailyMaintenance).toBeCloseTo(2797, 10) // 2142 + 255 + 400
    expect(r.finalCalorieTarget).toBeCloseTo(2247, 10) // 2797 − 550
    expect(r.minimumApplied).toBe(false)
  })
})

describe('confidence factors', () => {
  it('9. default factors are 0.85 (steps) and 0.80 (workouts)', () => {
    expect(c.STEP_CONFIDENCE_FACTOR).toBe(0.85)
    expect(c.WORKOUT_CONFIDENCE_FACTOR).toBe(0.8)
    const r = computeCalorieTarget({
      sex: 'male',
      bmr: BMR,
      weeklyLossKg: 0,
      estimatedStepCalories: 300,
      estimatedWorkoutCalories: 500,
    })
    expect(r.adjustedStepCalories).toBeCloseTo(300 * 0.85, 10)
    expect(r.adjustedWorkoutCalories).toBeCloseTo(500 * 0.8, 10)
  })

  it('9b. factors are configurable per-call', () => {
    const r = computeCalorieTarget({
      sex: 'male',
      bmr: BMR,
      weeklyLossKg: 0,
      estimatedStepCalories: 200,
      stepConfidenceFactor: 0.5,
    })
    expect(r.adjustedStepCalories).toBeCloseTo(100, 10)
  })
})

describe('activity is never counted twice', () => {
  it('10. dynamic maintenance = baseline + adjusted activity only (no multiplier)', () => {
    const r = computeCalorieTarget({
      sex: 'male',
      bmr: BMR,
      weeklyLossKg: 0,
      estimatedStepCalories: 300,
      estimatedWorkoutCalories: 500,
      // passing a multiplier must NOT influence dynamic mode
      activityMultiplier: 1.9,
    })
    expect(r.dailyMaintenance).toBeCloseTo(
      r.sedentaryBaseline + r.adjustedStepCalories + r.adjustedWorkoutCalories,
      10,
    )
    // The baseline itself assumes NO exercise (1.2 < 1.375), so activity is only
    // ever added via the adjusted step/workout terms — never baked in twice.
    expect(r.sedentaryBaseline).toBeLessThan(BMR * 1.375)
  })

  it('11. STATIC mode ignores logged steps/workouts', () => {
    const r = computeCalorieTarget({
      sex: 'male',
      bmr: BMR,
      weeklyLossKg: 0,
      mode: STATIC_ACTIVITY_MODE,
      activityMultiplier: 1.55,
      estimatedStepCalories: 300,
      estimatedWorkoutCalories: 500,
    })
    expect(r.dailyMaintenance).toBeCloseTo(BMR * 1.55, 10)
    expect(r.estimatedStepCalories).toBe(0)
    expect(r.adjustedStepCalories).toBe(0)
    expect(r.estimatedWorkoutCalories).toBe(0)
    expect(r.adjustedWorkoutCalories).toBe(0)
  })

  it('12. DYNAMIC mode does not use the activity multiplier', () => {
    const withLow = computeCalorieTarget({ sex: 'male', bmr: BMR, weeklyLossKg: 0.5, activityMultiplier: 1.2 })
    const withHigh = computeCalorieTarget({ sex: 'male', bmr: BMR, weeklyLossKg: 0.5, activityMultiplier: 1.9 })
    expect(withLow.finalCalorieTarget).toBe(withHigh.finalCalorieTarget)
    expect(withLow.sedentaryBaseline).toBe(BMR * 1.2)
  })
})

describe('goal direction', () => {
  const common = { sex: 'male' as const, bmr: BMR, weeklyLossKg: 0.5 }

  it('lose (default): weekly rate becomes a deficit', () => {
    const explicit = computeCalorieTarget({ ...common, goal: 'lose' })
    const defaulted = computeCalorieTarget(common) // goal omitted → 'lose'
    expect(explicit.dailyDeficit).toBe(550)
    expect(explicit.dailySurplus).toBe(0)
    expect(explicit.rawCalorieTarget).toBe(1592) // 2142 − 550
    expect(defaulted.finalCalorieTarget).toBe(explicit.finalCalorieTarget)
  })

  it('maintain: no deficit or surplus — target equals maintenance', () => {
    const r = computeCalorieTarget({ ...common, goal: 'maintain' })
    expect(r.dailyDeficit).toBe(0)
    expect(r.dailySurplus).toBe(0)
    expect(r.rawCalorieTarget).toBe(r.dailyMaintenance) // 2142
    expect(r.finalCalorieTarget).toBe(2142)
  })

  it('gain: weekly rate becomes a surplus above maintenance', () => {
    const r = computeCalorieTarget({ ...common, goal: 'gain' })
    expect(r.dailyDeficit).toBe(0)
    expect(r.dailySurplus).toBe(550)
    expect(r.rawCalorieTarget).toBe(2692) // 2142 + 550
    expect(r.finalCalorieTarget).toBe(2692)
  })

  it('maintain and gain still add the day’s activity to maintenance', () => {
    const maintain = computeCalorieTarget({
      ...common,
      goal: 'maintain',
      estimatedWorkoutCalories: 500,
    })
    // 2142 + (500 × 0.80) = 2542, no deficit
    expect(maintain.finalCalorieTarget).toBeCloseTo(2542, 10)
  })
})

describe('safe minimum guardrail', () => {
  it('13. clamps an over-aggressive deficit to the absolute floor and flags it', () => {
    const r = computeCalorieTarget({ sex: 'male', bmr: BMR, weeklyLossKg: 1.5 })
    const floor = minimumCalorieTarget('male') // absolute 1500, not BMR-scaled
    expect(floor).toBe(1500)
    expect(r.rawCalorieTarget).toBeLessThan(floor) // 2142 − 1650 = 492
    expect(r.finalCalorieTarget).toBe(1500)
    expect(r.minimumApplied).toBe(true)
  })

  it('13b. female floor uses the female absolute minimum (1200)', () => {
    expect(minimumCalorieTarget('female')).toBe(1200)
    const r = computeCalorieTarget({ sex: 'female', bmr: 1000, weeklyLossKg: 1.0 })
    expect(r.finalCalorieTarget).toBe(1200)
    expect(r.minimumApplied).toBe(true)
  })

  it('13d. floor is NOT scaled by BMR — a sedentary day honors the full deficit', () => {
    // Regression guard for the product decision: with the old max(1500, BMR×1.1)
    // floor this clamped up to 1963.5; the absolute floor lets 1592 stand.
    const r = computeCalorieTarget({ sex: 'male', bmr: BMR, weeklyLossKg: 0.5 })
    expect(r.finalCalorieTarget).toBe(1592)
    expect(r.minimumApplied).toBe(false)
  })

  it('13c. does not clamp when the raw target is above the floor', () => {
    const r = computeCalorieTarget({
      sex: 'male',
      bmr: BMR,
      weeklyLossKg: 0.5,
      estimatedWorkoutCalories: 500,
    })
    expect(r.minimumApplied).toBe(false)
    expect(r.finalCalorieTarget).toBe(r.rawCalorieTarget)
  })
})

describe('robustness of activity inputs', () => {
  it('14. zero activity → maintenance equals baseline', () => {
    const r = computeCalorieTarget({
      sex: 'male',
      bmr: BMR,
      weeklyLossKg: 0.5,
      estimatedStepCalories: 0,
      estimatedWorkoutCalories: 0,
    })
    expect(r.dailyMaintenance).toBe(r.sedentaryBaseline)
    expect(r.activityInputsClamped).toBe(false)
  })

  it('15. missing (undefined/null) activity is treated as zero', () => {
    const missing = computeCalorieTarget({
      sex: 'male',
      bmr: BMR,
      weeklyLossKg: 0.5,
      estimatedStepCalories: null,
      estimatedWorkoutCalories: undefined,
    })
    const zero = computeCalorieTarget({
      sex: 'male',
      bmr: BMR,
      weeklyLossKg: 0.5,
      estimatedStepCalories: 0,
      estimatedWorkoutCalories: 0,
    })
    expect(missing.finalCalorieTarget).toBe(zero.finalCalorieTarget)
  })

  it('16. negative / NaN activity is normalized to zero, not subtracted', () => {
    expect(normalizeActivityCalories(-500)).toEqual({ value: 0, clamped: false })
    expect(normalizeActivityCalories(Number.NaN)).toEqual({ value: 0, clamped: false })
    const r = computeCalorieTarget({
      sex: 'male',
      bmr: BMR,
      weeklyLossKg: 0.5,
      estimatedStepCalories: -1000,
      estimatedWorkoutCalories: -1,
    })
    expect(r.adjustedStepCalories).toBe(0)
    expect(r.adjustedWorkoutCalories).toBe(0)
    expect(r.dailyMaintenance).toBe(r.sedentaryBaseline)
  })

  it('17. implausibly large activity is clamped to the ceiling and flagged', () => {
    const big = 999999
    const norm = normalizeActivityCalories(big)
    expect(norm.value).toBe(c.MAX_DAILY_ACTIVITY_CALORIES)
    expect(norm.clamped).toBe(true)
    const r = computeCalorieTarget({
      sex: 'male',
      bmr: BMR,
      weeklyLossKg: 0,
      estimatedStepCalories: big,
    })
    expect(r.estimatedStepCalories).toBe(c.MAX_DAILY_ACTIVITY_CALORIES)
    expect(r.adjustedStepCalories).toBeCloseTo(c.MAX_DAILY_ACTIVITY_CALORIES * 0.85, 10)
    expect(r.activityInputsClamped).toBe(true)
  })
})

describe('precision', () => {
  it('18. keeps full precision internally (rounding is a display concern)', () => {
    const r = computeCalorieTarget({
      sex: 'male',
      bmr: BMR,
      weeklyLossKg: 0,
      estimatedStepCalories: 301, // 301 × 0.85 = 255.85 (non-integer)
    })
    expect(r.adjustedStepCalories).toBe(255.85)
    expect(r.dailyMaintenance).toBe(2142 + 255.85)
    // full precision carried all the way through to the final target (no deficit here)
    expect(r.finalCalorieTarget).toBe(2397.85)
  })
})

describe('pipeline integration (calculateDailyTargets)', () => {
  const base = {
    sex: 'male' as const,
    birthdate: '1990-01-01',
    height_cm: 180,
    weight_kg: 80,
    activity_multiplier: 1.375,
    weekly_loss_kg: 0.5,
  }

  it('defaults to DYNAMIC mode and exposes the full breakdown', () => {
    const out = calculateDailyTargets(base)
    expect(out.ok).toBe(true)
    if (!out.ok) return
    expect(out.result.breakdown.mode).toBe(DYNAMIC_ACTIVITY_MODE)
    // maintenance is the sedentary baseline, NOT BMR × 1.375
    expect(out.result.breakdown.sedentaryBaseline).toBeCloseTo(out.result.bmr * 1.2, 0)
  })

  it('the stored activity multiplier no longer inflates the target (double-count fixed)', () => {
    const moderate = calculateDailyTargets({ ...base, activity_multiplier: 1.375 })
    const veryActive = calculateDailyTargets({ ...base, activity_multiplier: 1.9 })
    expect(moderate.ok && veryActive.ok).toBe(true)
    if (!moderate.ok || !veryActive.ok) return
    expect(moderate.result.target).toBe(veryActive.result.target)
  })

  it('logged activity raises the target through the pipeline', () => {
    const rest = calculateDailyTargets(base)
    const active = calculateDailyTargets({
      ...base,
      estimated_step_calories: 300,
      estimated_workout_calories: 500,
    })
    expect(rest.ok && active.ok).toBe(true)
    if (!rest.ok || !active.ok) return
    expect(active.result.target).toBeGreaterThan(rest.result.target)
  })
})
