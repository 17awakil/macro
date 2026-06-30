'use server'

import { createClient } from '@/lib/supabase/server'
import { revalidatePath } from 'next/cache'

// Issues a fresh ingest token, invalidating the old one. Runs as the signed-in
// user (RLS "own profile update"), so it can only rotate the caller's token.
export async function regenerateIngestToken(): Promise<string> {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) throw new Error('Not authenticated')

  const token = crypto.randomUUID()
  const { error } = await supabase
    .from('profiles')
    .update({ ingest_token: token })
    .eq('id', user.id)

  if (error) throw new Error(error.message)
  revalidatePath('/settings')
  return token
}
