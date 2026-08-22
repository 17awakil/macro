import type { SupabaseClient } from '@supabase/supabase-js'
import { calculateDailyTargets } from '@/lib/calc/tdee'
import { getDailySummary } from '@/lib/calc/macros'
import { localDayRangeUTC, todayInTimeZone } from '@/lib/date'
import { ACTIVITY_LABELS } from '@/lib/calc/activity'
import type { ActivityLog, FoodLog, Profile, SavedMeal, WeightLog } from '@/lib/types'

export type CoachContext =
  | { ok: true; text: string; isToday: boolean }
  | { ok: false; missing: string[] }

const HISTORY_DAYS = 7

/**
 * Assembles everything the coach needs about a given day into a plain-text block:
 * targets, what's logged so far, what's left, the user's saved meals, and a short
 * recent-history baseline. Built server-side from the DB rather than passed up by
 * the client, so the numbers the model reasons over are the same ones the
 * dashboard computes and can't be spoofed from the browser.
 */
export async function buildCoachContext(
  supabase: SupabaseClient,
  userId: string,
  date: string,
  tz: string | null,
): Promise<CoachContext> {
  const [{ data: profile }, summary, { data: weightLogs }, { data: activityLogs }, { data: savedMeals }] =
    await Promise.all([
      supabase.from('profiles').select('*').eq('id', userId).single(),
      getDailySummary(supabase, userId, date, tz),
      supabase
        .from('weight_logs')
        .select('weight_kg')
        .eq('user_id', userId)
        .order('logged_at', { ascending: false })
        .limit(1),
      supabase
        .from('activity_logs')
        .select('*')
        .eq('user_id', userId)
        .eq('logged_at', date)
        .order('created_at', { ascending: true }),
      supabase
        .from('saved_meals')
        .select('*')
        .eq('user_id', userId)
        .order('times_logged', { ascending: false })
        .limit(25),
    ])

  const p = profile as Profile | null
  const latestWeight = (weightLogs as WeightLog[] | null)?.[0]?.weight_kg ?? null
  const acts = (activityLogs as ActivityLog[] | null) ?? []

  // Same activity split the dashboard uses: steps and workouts carry different
  // confidence factors in the dynamic target model.
  const stepCalories = acts
    .filter((a) => a.activity_type === 'steps')
    .reduce((sum, a) => sum + Number(a.calories_burned), 0)
  const workoutCalories = acts
    .filter((a) => a.activity_type !== 'steps')
    .reduce((sum, a) => sum + Number(a.calories_burned), 0)

  const outcome = calculateDailyTargets({
    sex: p?.sex,
    birthdate: p?.birthdate,
    height_cm: p?.height_cm,
    weight_kg: latestWeight,
    activity_multiplier: p?.activity_multiplier,
    weekly_loss_kg: p?.weekly_loss_kg,
    goal: p?.goal,
    estimated_step_calories: stepCalories,
    estimated_workout_calories: workoutCalories,
  })

  if (!outcome.ok) return { ok: false, missing: outcome.missing }

  const { target, tdee, protein_g, fat_g, carbs_g, weight_kg } = outcome.result
  const goal = p?.goal ?? 'lose'
  const isToday = date === todayInTimeZone(tz)

  const history = await buildHistory(supabase, userId, date, tz)

  const L: string[] = []

  L.push(`DATE: ${formatDate(date)}${isToday ? ' (today)' : ' (a past day — already over)'}`)
  if (isToday) L.push(`CURRENT LOCAL TIME: ${formatNow(tz)}`)
  L.push('')

  L.push('PROFILE & TARGETS')
  if (p?.display_name) L.push(`- Name: ${p.display_name}`)
  L.push(`- Goal: ${goal}${goal !== 'maintain' ? ` ${Number(p?.weekly_loss_kg ?? 0.5)} kg/week` : ''}`)
  L.push(`- Current weight: ${weight_kg} kg`)
  if (p?.goal_weight_kg) L.push(`- Goal weight: ${p.goal_weight_kg} kg`)
  L.push(`- Maintenance (TDEE incl. today's activity): ${tdee} kcal`)
  L.push(`- Calorie target for this day: ${target} kcal (the deficit is already inside this number)`)
  L.push(`- Macro targets: protein ${protein_g} g, carbs ${carbs_g} g, fat ${fat_g} g`)
  L.push('')

  const inKcal = Math.round(summary.calories_in)
  L.push(`EATEN SO FAR — ${summary.logs.length} entr${summary.logs.length === 1 ? 'y' : 'ies'}`)
  if (summary.logs.length === 0) {
    L.push('- Nothing logged yet')
  } else {
    // getDailySummary returns newest-first; read the day forward instead.
    for (const f of [...summary.logs].reverse()) {
      L.push(
        `- ${formatTime(f.logged_at, tz)} ${f.description} — ${Math.round(Number(f.calories))} kcal ` +
          `(P ${Math.round(Number(f.protein_g))}g, C ${Math.round(Number(f.carbs_g))}g, F ${Math.round(Number(f.fat_g))}g)`,
      )
    }
  }
  L.push(
    `Totals: ${inKcal} kcal, protein ${Math.round(summary.protein_g)} g, ` +
      `carbs ${Math.round(summary.carbs_g)} g, fat ${Math.round(summary.fat_g)} g`,
  )
  L.push('')

  L.push('REMAINING FOR THE DAY')
  L.push(`- Calories: ${target - inKcal} kcal`)
  L.push(`- Protein: ${round1(protein_g - summary.protein_g)} g`)
  L.push(`- Carbs: ${round1(carbs_g - summary.carbs_g)} g`)
  L.push(`- Fat: ${round1(fat_g - summary.fat_g)} g`)
  L.push('(Negative means already over that target.)')
  L.push('')

  L.push(`ACTIVITY LOGGED — ${Math.round(stepCalories + workoutCalories)} kcal burned`)
  if (acts.length === 0) {
    L.push('- None logged')
  } else {
    for (const a of acts) {
      const label = ACTIVITY_LABELS[a.activity_type] ?? a.activity_type
      const meta: string[] = []
      if (a.duration_min) meta.push(`${a.duration_min} min`)
      if (a.distance_km) meta.push(`${a.distance_km} km`)
      if (a.steps) meta.push(`${a.steps.toLocaleString()} steps`)
      if (a.flights) meta.push(`${a.flights} flights`)
      L.push(
        `- ${label}${meta.length ? ` (${meta.join(', ')})` : ''} — ${Math.round(Number(a.calories_burned))} kcal`,
      )
    }
  }
  L.push('')

  const meals = (savedMeals as SavedMeal[] | null) ?? []
  L.push("USER'S SAVED MEALS (things they eat often and can log in one tap)")
  if (meals.length === 0) {
    L.push('- None saved yet')
  } else {
    for (const m of meals) {
      L.push(
        `- ${m.name} — ${Math.round(Number(m.calories))} kcal ` +
          `(P ${Math.round(Number(m.protein_g))}g, C ${Math.round(Number(m.carbs_g))}g, F ${Math.round(Number(m.fat_g))}g)` +
          `${m.times_logged ? `, logged ${m.times_logged}x` : ''}`,
      )
    }
  }
  L.push('')

  L.push(`RECENT PATTERN (last ${HISTORY_DAYS} days with any log)`)
  if (history.length === 0) {
    L.push('- No history yet')
  } else {
    for (const d of history) {
      L.push(`- ${d.day}: ${d.calories} kcal, protein ${d.protein} g`)
    }
    const avgCal = Math.round(history.reduce((s, d) => s + d.calories, 0) / history.length)
    const avgPro = Math.round(history.reduce((s, d) => s + d.protein, 0) / history.length)
    L.push(`Average: ${avgCal} kcal/day, ${avgPro} g protein/day`)
  }

  return { ok: true, text: L.join('\n'), isToday }
}

async function buildHistory(
  supabase: SupabaseClient,
  userId: string,
  date: string,
  tz: string | null,
): Promise<{ day: string; calories: number; protein: number }[]> {
  const start = new Date(date + 'T00:00:00.000Z')
  start.setUTCDate(start.getUTCDate() - (HISTORY_DAYS - 1))
  const { startISO } = localDayRangeUTC(start.toISOString().slice(0, 10), tz)
  const { startISO: endISO } = localDayRangeUTC(date, tz) // up to, not including, the day itself

  const { data } = await supabase
    .from('food_logs')
    .select('logged_at, calories, protein_g')
    .eq('user_id', userId)
    .gte('logged_at', startISO)
    .lt('logged_at', endISO)
    .order('logged_at', { ascending: true })

  const byDay = new Map<string, { calories: number; protein: number }>()
  for (const log of (data ?? []) as Pick<FoodLog, 'logged_at' | 'calories' | 'protein_g'>[]) {
    const day = new Date(log.logged_at).toLocaleDateString('en-CA', tz ? { timeZone: tz } : undefined)
    const acc = byDay.get(day) ?? { calories: 0, protein: 0 }
    acc.calories += Number(log.calories)
    acc.protein += Number(log.protein_g)
    byDay.set(day, acc)
  }

  return [...byDay.entries()].map(([day, v]) => ({
    day,
    calories: Math.round(v.calories),
    protein: Math.round(v.protein),
  }))
}

function round1(n: number): number {
  return Math.round(n * 10) / 10
}

function formatDate(date: string): string {
  return new Date(date + 'T12:00:00').toLocaleDateString('en-US', {
    weekday: 'long',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  })
}

function formatTime(iso: string, tz: string | null): string {
  return new Date(iso).toLocaleTimeString('en-US', {
    ...(tz ? { timeZone: tz } : {}),
    hour: 'numeric',
    minute: '2-digit',
  })
}

function formatNow(tz: string | null): string {
  return new Date().toLocaleTimeString('en-US', {
    ...(tz ? { timeZone: tz } : {}),
    hour: 'numeric',
    minute: '2-digit',
  })
}
