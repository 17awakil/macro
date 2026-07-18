import { createClient } from '@/lib/supabase/server'
import { redirect } from 'next/navigation'
import { calculateDailyTargets } from '@/lib/calc/tdee'
import { getUserTimeZone, resolveToday } from '@/lib/date'
import type { Profile, WeightLog } from '@/lib/types'
import { TrendsClient } from './trends-client'

export default async function TrendsPage() {
  const tz = await getUserTimeZone()
  const todayStr = await resolveToday()
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) redirect('/login')

  const cutoff = new Date()
  cutoff.setUTCDate(cutoff.getUTCDate() - 90)
  const cutoffDate = cutoff.toISOString().slice(0, 10)

  const [{ data: profile }, { data: weightLogs }, { data: foodRaw }, { data: activityRaw }] =
    await Promise.all([
      supabase.from('profiles').select('*').eq('id', user.id).single(),
      supabase
        .from('weight_logs')
        .select('logged_at, weight_kg')
        .eq('user_id', user.id)
        .gte('logged_at', cutoffDate)
        .order('logged_at', { ascending: true }),
      supabase
        .from('food_logs')
        .select('logged_at, calories, protein_g')
        .eq('user_id', user.id)
        .gte('logged_at', cutoff.toISOString())
        .order('logged_at', { ascending: true }),
      supabase
        .from('activity_logs')
        .select('logged_at, activity_type, calories_burned')
        .eq('user_id', user.id)
        .gte('logged_at', cutoffDate)
        .order('logged_at', { ascending: true }),
    ])

  const p = profile as Profile | null

  const latestWeight = (weightLogs as WeightLog[] | null)
    ?.slice()
    .reverse()
    .find((w) => w.weight_kg)?.weight_kg ?? null

  const outcome = calculateDailyTargets({
    sex: p?.sex,
    birthdate: p?.birthdate,
    height_cm: p?.height_cm,
    weight_kg: latestWeight,
    activity_multiplier: p?.activity_multiplier,
    weekly_loss_kg: p?.weekly_loss_kg,
    goal: p?.goal,
  })

  const proteinTarget = outcome.ok ? outcome.result.protein_g : 0
  // Sedentary maintenance (BMR × 1.2). Weight change is driven by intake vs.
  // maintenance — NOT vs. the target, which already embeds the goal's deficit.
  const maintenanceKcal = outcome.ok ? Math.round(outcome.result.breakdown.sedentaryBaseline) : 0

  return (
    <TrendsClient
      foodLogs={(foodRaw ?? []) as { logged_at: string; calories: number; protein_g: number }[]}
      activityLogs={
        (activityRaw ?? []) as { logged_at: string; activity_type: string; calories_burned: number }[]
      }
      weightLogs={
        (weightLogs ?? []) as { logged_at: string; weight_kg: number }[]
      }
      maintenanceKcal={maintenanceKcal}
      proteinTarget={proteinTarget}
      goal={p?.goal ?? 'lose'}
      tz={tz}
      today={todayStr}
    />
  )
}
