import { describe, it, expect } from 'vitest'
import {
  estimateAmbulationCalories,
  loggedAmbulationOverlap,
  calculateStepCalories,
  AMBULATION_CONSTANTS as C,
  SEDENTARY_STEP_BASELINE,
} from './activity'

const WEIGHT = 88

describe('gait detection from stride length', () => {
  it('1. reads a long stride as running', () => {
    // 6 km run ≈ 5,000 steps (833 steps/km) plus incidental walking.
    const r = estimateAmbulationCalories({ steps: 9000, distanceKm: 8.9, weightKg: WEIGHT })
    expect(r.runBlend).toBe(1)
    expect(r.kcalPerKgKm).toBeCloseTo(C.RUN_KCAL_PER_KG_KM, 3)
  })

  it('2. reads a short stride as walking', () => {
    // Same distance covered in far more steps — a stroll, not a run.
    const r = estimateAmbulationCalories({ steps: 12500, distanceKm: 8.9, weightKg: WEIGHT })
    expect(r.runBlend).toBe(0)
    expect(r.kcalPerKgKm).toBeCloseTo(C.WALK_KCAL_PER_KG_KM, 3)
  })

  it('3. charges the run more than the walk for identical distance', () => {
    const run = estimateAmbulationCalories({ steps: 9000, distanceKm: 8.9, weightKg: WEIGHT })
    const walk = estimateAmbulationCalories({ steps: 12500, distanceKm: 8.9, weightKg: WEIGHT })
    expect(run.calories).toBeGreaterThan(walk.calories * 1.5)
  })

  it('4. blends a mixed day between the two', () => {
    const midStride = (C.WALK_STEPS_PER_KM + C.RUN_STEPS_PER_KM) / 2
    const distanceKm = 10
    const r = estimateAmbulationCalories({
      steps: midStride * distanceKm + SEDENTARY_STEP_BASELINE,
      distanceKm: distanceKm + SEDENTARY_STEP_BASELINE / C.WALK_STEPS_PER_KM,
      weightKg: WEIGHT,
    })
    expect(r.runBlend).toBeCloseTo(0.5, 1)
  })

  it('5. assumes walking when distance is reported without steps', () => {
    const r = estimateAmbulationCalories({ steps: 0, distanceKm: 5, weightKg: WEIGHT })
    expect(r.runBlend).toBe(0)
  })
})

describe('sedentary baseline', () => {
  it('6. credits nothing at or below the baseline', () => {
    expect(estimateAmbulationCalories({ steps: SEDENTARY_STEP_BASELINE, weightKg: WEIGHT }).calories).toBe(0)
    expect(estimateAmbulationCalories({ steps: 1200, weightKg: WEIGHT }).calories).toBe(0)
  })

  it('7. removes the baseline at a walking stride, not proportionally', () => {
    // A 6 km run (5,000 steps) plus 3,000 incidental steps. The baseline should
    // eat the ~2.1 km of incidental walking, leaving the run's distance intact.
    const r = estimateAmbulationCalories({
      steps: 8000,
      distanceKm: 6 + SEDENTARY_STEP_BASELINE / C.WALK_STEPS_PER_KM,
      weightKg: WEIGHT,
    })
    expect(r.activeDistanceKm).toBeCloseTo(6, 1)
  })

  it('8. never returns a negative credit', () => {
    const r = estimateAmbulationCalories({ steps: 500, distanceKm: 0.3, weightKg: WEIGHT })
    expect(r.calories).toBe(0)
    expect(r.activeDistanceKm).toBe(0)
  })
})

describe('stairs', () => {
  it('9. charges flights on top of distance', () => {
    const flat = estimateAmbulationCalories({ steps: 9000, distanceKm: 6.5, weightKg: WEIGHT })
    const climbed = estimateAmbulationCalories({ steps: 9000, distanceKm: 6.5, flights: 20, weightKg: WEIGHT })
    expect(climbed.calories - flat.calories).toBe(Math.round(20 * C.FLIGHT_KCAL_PER_KG * WEIGHT))
    expect(climbed.flightCalories).toBeGreaterThan(0)
  })

  it('10. scales stair cost with body weight', () => {
    const light = estimateAmbulationCalories({ flights: 30, weightKg: 60 })
    const heavy = estimateAmbulationCalories({ flights: 30, weightKg: 120 })
    expect(heavy.flightCalories).toBeCloseTo(light.flightCalories * 2, 0)
  })
})

describe('double-count guard', () => {
  it('11. nets a hand-logged run out of the day total', () => {
    const phone = { steps: 9000, distanceKm: 8.9, weightKg: WEIGHT }
    const withoutLog = estimateAmbulationCalories(phone)
    const withLog = estimateAmbulationCalories({
      ...phone,
      excludedDistanceKm: 6,
      excludedSteps: 6 * C.RUN_STEPS_PER_KM,
    })
    expect(withLog.calories).toBeLessThan(withoutLog.calories)
    // What's left is ~2.9 km of walking, minus the baseline.
    expect(withLog.activeDistanceKm).toBeLessThan(1.5)
  })

  it('12. floors at zero when the logged workout covers everything', () => {
    const r = estimateAmbulationCalories({
      steps: 5000,
      distanceKm: 6,
      weightKg: WEIGHT,
      excludedDistanceKm: 6,
      excludedSteps: 5000,
    })
    expect(r.calories).toBe(0)
  })

  it('13. counts only distance-bearing walk/run logs as overlap', () => {
    const overlap = loggedAmbulationOverlap([
      { activity_type: 'steps', distance_km: 8.9 },
      { activity_type: 'running_moderate', distance_km: 6 },
      { activity_type: 'walking_brisk', distance_km: 2 },
      { activity_type: 'lifting_heavy', distance_km: null },
      { activity_type: 'soccer_competitive', distance_km: null },
      { activity_type: 'cycling_moderate', distance_km: 25 },
    ])
    expect(overlap.distanceKm).toBe(8)
    // Running strides are longer, so 6 km of running is fewer steps than 2 km of walking is per km.
    expect(overlap.steps).toBe(6 * C.RUN_STEPS_PER_KM + 2 * C.WALK_STEPS_PER_KM)
  })

  it('14. ignores cycling, which adds distance but no steps', () => {
    const overlap = loggedAmbulationOverlap([{ activity_type: 'cycling_moderate', distance_km: 40 }])
    expect(overlap).toEqual({ distanceKm: 0, steps: 0 })
  })
})

describe('step-only fallback', () => {
  it('15. infers a walking distance when the phone sends no distance', () => {
    const r = estimateAmbulationCalories({ steps: 10000, weightKg: WEIGHT })
    expect(r.distanceEstimated).toBe(true)
    expect(r.activeDistanceKm).toBeCloseTo(7000 / C.WALK_STEPS_PER_KM, 1)
    expect(r.runBlend).toBe(0)
  })

  it('16. does not mark real distance as estimated', () => {
    expect(estimateAmbulationCalories({ steps: 10000, distanceKm: 7, weightKg: WEIGHT }).distanceEstimated).toBe(
      false,
    )
  })

  it('17. keeps calculateStepCalories consistent with the full model', () => {
    expect(calculateStepCalories(10000, WEIGHT)).toBe(
      estimateAmbulationCalories({ steps: 10000, weightKg: WEIGHT }).calories,
    )
  })
})

describe('bad input', () => {
  it('18. treats missing, negative, and non-finite values as zero', () => {
    expect(estimateAmbulationCalories({ weightKg: WEIGHT }).calories).toBe(0)
    expect(estimateAmbulationCalories({ steps: -500, weightKg: WEIGHT }).calories).toBe(0)
    expect(estimateAmbulationCalories({ steps: NaN, distanceKm: NaN, weightKg: WEIGHT }).calories).toBe(0)
  })

  it('19. returns zero when weight is unknown', () => {
    expect(estimateAmbulationCalories({ steps: 15000, distanceKm: 11, weightKg: 0 }).calories).toBe(0)
  })
})

describe('sanity against real days', () => {
  it('20. a 6 km run day lands in the right ballpark', () => {
    // 88 kg: ~0.93 kcal/kg/km × 6 km ≈ 490 kcal for the run alone.
    const r = estimateAmbulationCalories({
      steps: 9000,
      distanceKm: 8.9,
      flights: 12,
      weightKg: WEIGHT,
    })
    expect(r.calories).toBeGreaterThan(450)
    expect(r.calories).toBeLessThan(700)
  })

  it('21. a pure walking day stays modest', () => {
    const r = estimateAmbulationCalories({ steps: 12000, distanceKm: 8.6, flights: 5, weightKg: WEIGHT })
    expect(r.calories).toBeGreaterThan(200)
    expect(r.calories).toBeLessThan(400)
  })
})
