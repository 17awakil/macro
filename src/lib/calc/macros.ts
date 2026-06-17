import type { SupabaseClient } from '@supabase/supabase-js'
import type { FoodLog } from '@/lib/types'

export interface MacroProgress {
  current: number
  target: number
  percent: number
}

export function calculateRemainingCalories(target: number, caloriesIn: number): number {
  return target - caloriesIn
}

export function calculateMacroProgress(current: number, target: number): MacroProgress {
  return {
    current: Math.round(current * 10) / 10,
    target: Math.round(target * 10) / 10,
    percent: target > 0 ? Math.min((current / target) * 100, 100) : 0,
  }
}

export async function getDailySummary(
  supabase: SupabaseClient,
  userId: string,
  date?: string // ISO date "YYYY-MM-DD", defaults to today UTC
): Promise<{
  calories_in: number
  protein_g: number
  carbs_g: number
  fat_g: number
  logs: FoodLog[]
}> {
  const dayStr = date ?? new Date().toISOString().slice(0, 10)
  const todayStart = new Date(dayStr + 'T00:00:00.000Z')
  const tomorrowStart = new Date(dayStr + 'T00:00:00.000Z')
  tomorrowStart.setUTCDate(tomorrowStart.getUTCDate() + 1)

  const { data: logs } = await supabase
    .from('food_logs')
    .select('*')
    .eq('user_id', userId)
    .gte('logged_at', todayStart.toISOString())
    .lt('logged_at', tomorrowStart.toISOString())
    .order('logged_at', { ascending: false })

  const items = (logs ?? []) as FoodLog[]

  const totals = items.reduce(
    (acc, log) => ({
      calories_in: acc.calories_in + Number(log.calories),
      protein_g: acc.protein_g + Number(log.protein_g),
      carbs_g: acc.carbs_g + Number(log.carbs_g),
      fat_g: acc.fat_g + Number(log.fat_g),
    }),
    { calories_in: 0, protein_g: 0, carbs_g: 0, fat_g: 0 }
  )

  return { ...totals, logs: items }
}
