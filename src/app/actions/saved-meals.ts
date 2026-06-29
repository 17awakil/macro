'use server'

import { createClient } from '@/lib/supabase/server'
import { revalidatePath } from 'next/cache'
import { addFoodLog } from './food-log'

export async function createSavedMeal(meal: {
  name: string
  calories: number
  protein_g: number
  carbs_g: number
  fat_g: number
}) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) throw new Error('Not authenticated')

  const { error } = await supabase.from('saved_meals').insert({
    user_id: user.id,
    ...meal,
  })
  if (error) throw new Error(error.message)
  revalidatePath('/')
}

export async function logFromSaved(
  meal: { id: number; name: string; calories: number; protein_g: number; carbs_g: number; fat_g: number },
  servings: number,
  loggedAt: string,
) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) throw new Error('Not authenticated')

  const log = await addFoodLog({
    description: meal.name,
    meal_type: null,
    calories: Math.round(meal.calories * servings),
    protein_g: Math.round(meal.protein_g * servings * 10) / 10,
    carbs_g: Math.round(meal.carbs_g * servings * 10) / 10,
    fat_g: Math.round(meal.fat_g * servings * 10) / 10,
    source: 'saved',
    logged_at: loggedAt,
  })

  // Increment usage count (best-effort, don't fail the log if this errors)
  const { data: current } = await supabase
    .from('saved_meals')
    .select('times_logged')
    .eq('id', meal.id)
    .single()
  await supabase
    .from('saved_meals')
    .update({ times_logged: (current?.times_logged ?? 0) + 1, last_used_at: new Date().toISOString() })
    .eq('id', meal.id)
    .eq('user_id', user.id)

  return log
}

export async function updateSavedMeal(
  id: number,
  meal: {
    name: string
    calories: number
    protein_g: number
    carbs_g: number
    fat_g: number
  },
) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) throw new Error('Not authenticated')

  const { error } = await supabase
    .from('saved_meals')
    .update(meal)
    .eq('id', id)
    .eq('user_id', user.id)
  if (error) throw new Error(error.message)
  revalidatePath('/')
  revalidatePath('/settings')
}

export async function deleteSavedMeal(id: number) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) throw new Error('Not authenticated')

  const { error } = await supabase
    .from('saved_meals')
    .delete()
    .eq('id', id)
    .eq('user_id', user.id)
  if (error) throw new Error(error.message)
  revalidatePath('/')
  revalidatePath('/settings')
}
