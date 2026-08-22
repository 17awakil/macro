import type { SupabaseClient } from '@supabase/supabase-js'
import { estimateAmbulationCalories, loggedAmbulationOverlap } from '@/lib/calc/activity'
import type { ActivityLog } from '@/lib/types'

/**
 * Recompute the stored burn for a day's synced "steps" entry.
 *
 * The number depends on more than the steps row itself: a run logged by hand
 * covers kilometres that are ALSO inside the phone's whole-day distance, and
 * body weight can change. So the entry is recomputed from its raw sensor values
 * (steps / distance / flights, stored as reported) plus whatever else is logged
 * that day — both when the phone syncs and whenever another activity for that
 * day is added, edited, or deleted.
 *
 * No-ops when there is no steps entry for the day. Never throws: a failed
 * recompute must not fail the caller's own write.
 */
export async function recalculateStepEntry(
  supabase: SupabaseClient,
  userId: string,
  date: string,
): Promise<number | null> {
  try {
    const [{ data: logs }, { data: weightRows }] = await Promise.all([
      supabase
        .from('activity_logs')
        .select('id, activity_type, distance_km, steps, flights')
        .eq('user_id', userId)
        .eq('logged_at', date),
      supabase
        .from('weight_logs')
        .select('weight_kg')
        .eq('user_id', userId)
        .order('logged_at', { ascending: false })
        .limit(1),
    ])

    const rows = (logs ?? []) as Pick<
      ActivityLog,
      'id' | 'activity_type' | 'distance_km' | 'steps' | 'flights'
    >[]
    const stepEntry = rows.find((r) => r.activity_type === 'steps')
    if (!stepEntry) return null

    const weightKg = weightRows?.[0]?.weight_kg ? Number(weightRows[0].weight_kg) : null
    if (!weightKg) return null

    const overlap = loggedAmbulationOverlap(rows)
    const { calories } = estimateAmbulationCalories({
      steps: stepEntry.steps,
      distanceKm: stepEntry.distance_km,
      flights: stepEntry.flights,
      weightKg,
      excludedDistanceKm: overlap.distanceKm,
      excludedSteps: overlap.steps,
    })

    await supabase.from('activity_logs').update({ calories_burned: calories }).eq('id', stepEntry.id)
    return calories
  } catch (err) {
    console.error('recalculateStepEntry failed:', err)
    return null
  }
}
