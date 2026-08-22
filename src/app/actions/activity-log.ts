'use server'

import { createClient } from '@/lib/supabase/server'
import { revalidatePath } from 'next/cache'
import { recalculateStepEntry } from '@/lib/activity/recalculate'
import type { Intensity } from '@/lib/types'

interface ActivityLogData {
  activity_type: string
  duration_min?: number | null
  distance_km?: number | null
  steps?: number | null
  flights?: number | null
  calories_burned: number
  intensity?: Intensity | null
  note?: string | null
  logged_at?: string
}

export async function addActivityLog(data: ActivityLogData) {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) throw new Error('Not authenticated')

  const loggedAt = data.logged_at ?? new Date().toISOString().slice(0, 10)

  const { data: log, error } = await supabase
    .from('activity_logs')
    .insert({
      user_id: user.id,
      logged_at: loggedAt,
      activity_type: data.activity_type,
      duration_min: data.duration_min ?? null,
      distance_km: data.distance_km ?? null,
      steps: data.steps ?? null,
      flights: data.flights ?? null,
      calories_burned: data.calories_burned,
      intensity: data.intensity ?? null,
      note: data.note ?? null,
    })
    .select()
    .single()

  if (error) throw new Error(error.message)
  // A hand-logged run covers kilometres the phone also counted, so the day's
  // synced step entry has to be re-costed with those netted out.
  await recalculateStepEntry(supabase, user.id, loggedAt)
  revalidatePath('/')
  revalidatePath('/activity')
  return log as { id: number; calories_burned: number; activity_type: string }
}

export async function updateActivityLog(id: number, data: ActivityLogData) {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) throw new Error('Not authenticated')

  const { data: before } = await supabase
    .from('activity_logs')
    .select('logged_at')
    .eq('id', id)
    .eq('user_id', user.id)
    .maybeSingle()

  const { error } = await supabase
    .from('activity_logs')
    .update({
      activity_type: data.activity_type,
      duration_min: data.duration_min ?? null,
      distance_km: data.distance_km ?? null,
      steps: data.steps ?? null,
      flights: data.flights ?? null,
      calories_burned: data.calories_burned,
      intensity: data.intensity ?? null,
      note: data.note ?? null,
    })
    .eq('id', id)
    .eq('user_id', user.id)

  if (error) throw new Error(error.message)
  const day = (before?.logged_at as string | undefined) ?? data.logged_at
  if (day) await recalculateStepEntry(supabase, user.id, day)
  revalidatePath('/')
  revalidatePath('/activity')
}

export async function deleteActivityLog(id: number) {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) throw new Error('Not authenticated')

  // Read the day before deleting — afterwards there's no row to read it from,
  // and the day's step entry needs re-costing without this workout's distance.
  const { data: before } = await supabase
    .from('activity_logs')
    .select('logged_at')
    .eq('id', id)
    .eq('user_id', user.id)
    .maybeSingle()

  const { error } = await supabase
    .from('activity_logs')
    .delete()
    .eq('id', id)
    .eq('user_id', user.id)

  if (error) throw new Error(error.message)
  const day = before?.logged_at as string | undefined
  if (day) await recalculateStepEntry(supabase, user.id, day)
  revalidatePath('/')
  revalidatePath('/activity')
}

interface ActivityPresetData {
  label: string
  activity_type: string
  default_duration_min?: number | null
  default_intensity?: Intensity | null
  met_value?: number | null
  sort_order?: number
}

export async function addActivityPreset(data: ActivityPresetData) {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) throw new Error('Not authenticated')

  const { error } = await supabase.from('activity_presets').insert({
    user_id: user.id,
    label: data.label,
    activity_type: data.activity_type,
    default_duration_min: data.default_duration_min ?? null,
    default_intensity: data.default_intensity ?? null,
    met_value: data.met_value ?? null,
    sort_order: data.sort_order ?? 0,
  })
  if (error) throw new Error(error.message)
  revalidatePath('/activity')
  revalidatePath('/settings')
}

export async function deleteActivityPreset(id: number) {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) throw new Error('Not authenticated')

  const { error } = await supabase
    .from('activity_presets')
    .delete()
    .eq('id', id)
    .eq('user_id', user.id)
  if (error) throw new Error(error.message)
  revalidatePath('/activity')
  revalidatePath('/settings')
}
