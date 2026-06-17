'use server'

import { createClient } from '@/lib/supabase/server'
import { revalidatePath } from 'next/cache'

interface FoodLogData {
  description: string
  meal_type: string | null
  calories: number
  protein_g: number
  carbs_g: number
  fat_g: number
  fiber_g?: number
  source?: 'manual' | 'text' | 'photo' | 'saved'
  photo_url?: string | null // supabase storage path when source='photo'
  ai_confidence?: 'high' | 'medium' | 'low'
  ai_raw_response?: Record<string, unknown>
  logged_at?: string // ISO timestamp override; defaults to now
}

export async function addFoodLog(data: FoodLogData) {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) throw new Error('Not authenticated')

  const { data: log, error } = await supabase
    .from('food_logs')
    .insert({
      user_id: user.id,
      source: data.source ?? 'manual',
      logged_at: data.logged_at ?? new Date().toISOString(),
      description: data.description,
      photo_url: data.photo_url ?? null,
      meal_type: data.meal_type,
      calories: data.calories,
      protein_g: data.protein_g,
      carbs_g: data.carbs_g,
      fat_g: data.fat_g,
      fiber_g: data.fiber_g ?? 0,
      ai_confidence: data.ai_confidence ?? null,
      ai_raw_response: data.ai_raw_response ?? null,
    })
    .select()
    .single()

  if (error) throw new Error(error.message)
  revalidatePath('/')
  return log as { id: number; calories: number; description: string }
}

export async function updateFoodLog(id: number, data: Partial<FoodLogData>) {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) throw new Error('Not authenticated')

  const { error } = await supabase
    .from('food_logs')
    .update({ ...data, edited: true })
    .eq('id', id)
    .eq('user_id', user.id)

  if (error) throw new Error(error.message)
  revalidatePath('/')
}

export async function deleteFoodLog(id: number) {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) throw new Error('Not authenticated')

  // Fetch the photo path first so we can clean up storage after deleting the row.
  const { data: existing } = await supabase
    .from('food_logs')
    .select('photo_url')
    .eq('id', id)
    .eq('user_id', user.id)
    .single()

  const { error } = await supabase
    .from('food_logs')
    .delete()
    .eq('id', id)
    .eq('user_id', user.id)

  if (error) throw new Error(error.message)

  const photoUrl = (existing as { photo_url: string | null } | null)?.photo_url
  if (photoUrl) {
    await supabase.storage.from('meal-photos').remove([photoUrl])
  }

  revalidatePath('/')
}
