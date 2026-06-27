import { createClient } from '@/lib/supabase/server'
import { redirect } from 'next/navigation'
import type { Profile, WeightLog } from '@/lib/types'
import { WeightClient } from './weight-client'

export default async function WeightPage() {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) redirect('/login')

  const [{ data: profile }, { data: weightLogs }] = await Promise.all([
    supabase.from('profiles').select('*').eq('id', user.id).single(),
    supabase
      .from('weight_logs')
      .select('*')
      .eq('user_id', user.id)
      .order('logged_at', { ascending: true }),
  ])

  return (
    <WeightClient
      logs={(weightLogs as WeightLog[]) ?? []}
      profile={profile as Profile | null}
    />
  )
}
