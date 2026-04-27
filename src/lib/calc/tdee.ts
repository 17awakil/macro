import type { Sex } from '@/lib/types'

export function calculateBMR(params: {
  weight_kg: number
  height_cm: number
  age: number
  sex: Sex
}): number {
  const { weight_kg, height_cm, age, sex } = params
  const base = 10 * weight_kg + 6.25 * height_cm - 5 * age
  return sex === 'male' ? base + 5 : base - 161
}

export function calculateTDEE(bmr: number, activityMultiplier: number): number {
  return bmr * activityMultiplier
}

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
  return { target: Math.round(target), floorHit: target > raw_target }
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
  if (monthDiff < 0 || (monthDiff === 0 && today.getDate() < birth.getDate())) {
    age--
  }
  return age
}
