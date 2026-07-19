'use server'

import { createClient } from '@/lib/supabase/server'
import { revalidatePath } from 'next/cache'
import type { Intensity } from '@/lib/types'

interface ActivityLogData {
  activity_type: string
  duration_min?: number | null
  distance_km?: number | null
  steps?: number | null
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

  const { data: log, error } = await supabase
    .from('activity_logs')
    .insert({
      user_id: user.id,
      logged_at: data.logged_at ?? new Date().toISOString().slice(0, 10),
      activity_type: data.activity_type,
      duration_min: data.duration_min ?? null,
      distance_km: data.distance_km ?? null,
      steps: data.steps ?? null,
      calories_burned: data.calories_burned,
      intensity: data.intensity ?? null,
      note: data.note ?? null,
    })
    .select()
    .single()

  if (error) throw new Error(error.message)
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

  const { error } = await supabase
    .from('activity_logs')
    .update({
      activity_type: data.activity_type,
      duration_min: data.duration_min ?? null,
      distance_km: data.distance_km ?? null,
      steps: data.steps ?? null,
      calories_burned: data.calories_burned,
      intensity: data.intensity ?? null,
      note: data.note ?? null,
    })
    .eq('id', id)
    .eq('user_id', user.id)

  if (error) throw new Error(error.message)
  revalidatePath('/')
  revalidatePath('/activity')
}

export async function deleteActivityLog(id: number) {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) throw new Error('Not authenticated')

  const { error } = await supabase
    .from('activity_logs')
    .delete()
    .eq('id', id)
    .eq('user_id', user.id)

  if (error) throw new Error(error.message)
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
