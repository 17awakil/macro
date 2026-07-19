import { createClient } from '@/lib/supabase/server'
import { redirect } from 'next/navigation'
import { resolveToday, getUserTimeZone } from '@/lib/date'
import { calculateDailyTargets } from '@/lib/calc/tdee'
import { calculateRemainingCalories, calculateMacroProgress, getDailySummary } from '@/lib/calc/macros'
import type { Profile, WeightLog, SavedMeal, ActivityLog } from '@/lib/types'
import { DashboardClient } from './dashboard-client'

export default async function TodayPage({
  searchParams,
}: {
  searchParams: Promise<{ date?: string }>
}) {
  const { date } = await searchParams
  const tz = await getUserTimeZone()
  const todayStr = await resolveToday()
  // Reject future dates or malformed params
  const selectedDate =
    date && /^\d{4}-\d{2}-\d{2}$/.test(date) && date <= todayStr ? date : todayStr

  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) redirect('/login')

  const [{ data: profile }, summary, { data: weightLogs }, { data: activityLogs }, { data: savedMeals }] =
    await Promise.all([
      supabase.from('profiles').select('*').eq('id', user.id).single(),
      getDailySummary(supabase, user.id, selectedDate, tz),
      supabase
        .from('weight_logs')
        .select('weight_kg')
        .eq('user_id', user.id)
        .order('logged_at', { ascending: false })
        .limit(1),
      supabase
        .from('activity_logs')
        .select('*')
        .eq('user_id', user.id)
        .eq('logged_at', selectedDate)
        .order('created_at', { ascending: true }),
      supabase
        .from('saved_meals')
        .select('*')
        .eq('user_id', user.id)
        .order('times_logged', { ascending: false }),
    ])

  const p = profile as Profile | null
  const latestWeight = (weightLogs as WeightLog[] | null)?.[0]?.weight_kg ?? null

  // Split the day's activity into steps vs. workouts so the dynamic model can
  // apply its per-source confidence factors. Activity is counted exactly ONCE
  // here — it feeds the daily target and is NOT also subtracted from intake.
  const acts = (activityLogs as ActivityLog[] | null) ?? []
  const stepCalories = acts
    .filter((a) => a.activity_type === 'steps')
    .reduce((sum, a) => sum + Number(a.calories_burned), 0)
  const workoutCalories = acts
    .filter((a) => a.activity_type !== 'steps')
    .reduce((sum, a) => sum + Number(a.calories_burned), 0)
  const caloriesOut = stepCalories + workoutCalories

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

  // Sign photo paths (private bucket) so the client can render thumbnails.
  const photoPaths = summary.logs
    .map((l) => l.photo_url)
    .filter((p): p is string => !!p)
  if (photoPaths.length > 0) {
    const { data: signed } = await supabase.storage
      .from('meal-photos')
      .createSignedUrls(photoPaths, 60 * 60)
    const urlByPath = new Map(
      (signed ?? []).map((s) => [s.path, s.signedUrl]),
    )
    for (const log of summary.logs) {
      if (log.photo_url) log.photo_signed_url = urlByPath.get(log.photo_url) ?? null
    }
  }

  const dailyTarget = outcome.ok ? outcome.result.target : 0
  const macroTargets = outcome.ok
    ? { protein_g: outcome.result.protein_g, fat_g: outcome.result.fat_g, carbs_g: outcome.result.carbs_g }
    : { protein_g: 0, fat_g: 0, carbs_g: 0 }

  // Break the target into its two visible parts so the dashboard can explain it:
  //   target = base (zero-activity) + today's confidence-adjusted activity credit.
  // Derive base by subtraction so the shown numbers always sum exactly.
  const activityCredit = outcome.ok
    ? Math.round(
        outcome.result.breakdown.adjustedStepCalories +
          outcome.result.breakdown.adjustedWorkoutCalories,
      )
    : 0
  const baseTarget = dailyTarget - activityCredit
  // Today's total energy expenditure (TDEE) = maintenance including activity.
  // Eating below this is a real deficit regardless of the (deficit-embedded) target.
  const maintenanceKcal = outcome.ok ? Math.round(outcome.result.breakdown.dailyMaintenance) : 0

  return (
    <DashboardClient
      savedMeals={(savedMeals as SavedMeal[]) ?? []}
      logs={summary.logs}
      remaining={calculateRemainingCalories(dailyTarget, summary.calories_in)}
      dailyTarget={dailyTarget}
      baseTarget={baseTarget}
      activityCredit={activityCredit}
      maintenanceKcal={maintenanceKcal}
      bmr={outcome.ok ? outcome.result.bmr : 0}
      goal={p?.goal ?? 'lose'}
      activityLogs={acts}
      caloriesIn={summary.calories_in}
      caloriesOut={caloriesOut}
      proteinProgress={calculateMacroProgress(summary.protein_g, macroTargets.protein_g)}
      carbsProgress={calculateMacroProgress(summary.carbs_g, macroTargets.carbs_g)}
      fatProgress={calculateMacroProgress(summary.fat_g, macroTargets.fat_g)}
      missingFields={outcome.ok ? [] : outcome.missing}
      selectedDate={selectedDate}
    />
  )
}
