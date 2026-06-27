'use server'

import { createClient } from '@/lib/supabase/server'
import { revalidatePath } from 'next/cache'

export async function logWeight(weight_kg: number, date?: string) {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) throw new Error('Not authenticated')

  const logged_at = date ?? new Date().toISOString().slice(0, 10)

  const { error } = await supabase
    .from('weight_logs')
    .upsert(
      { user_id: user.id, logged_at, weight_kg },
      { onConflict: 'user_id,logged_at' },
    )

  if (error) throw new Error(error.message)
  revalidatePath('/weight')
  revalidatePath('/')
}

export async function deleteWeightLog(id: number) {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) throw new Error('Not authenticated')

  const { error } = await supabase
    .from('weight_logs')
    .delete()
    .eq('id', id)
    .eq('user_id', user.id)

  if (error) throw new Error(error.message)
  revalidatePath('/weight')
  revalidatePath('/')
}
