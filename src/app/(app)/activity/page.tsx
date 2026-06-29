import { createClient } from '@/lib/supabase/server'
import { redirect } from 'next/navigation'
import { resolveToday } from '@/lib/date'
import type { ActivityLog, ActivityPreset, WeightLog } from '@/lib/types'
import { ActivityClient } from './activity-client'

export default async function ActivityPage({
  searchParams,
}: {
  searchParams: Promise<{ date?: string }>
}) {
  const { date } = await searchParams
  const todayStr = await resolveToday()
  const selectedDate =
    date && /^\d{4}-\d{2}-\d{2}$/.test(date) && date <= todayStr ? date : todayStr

  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) redirect('/login')

  const [{ data: activities }, { data: presets }, { data: weightLogs }] = await Promise.all([
    supabase
      .from('activity_logs')
      .select('*')
      .eq('user_id', user.id)
      .eq('logged_at', selectedDate)
      .order('created_at', { ascending: true }),
    supabase
      .from('activity_presets')
      .select('*')
      .eq('user_id', user.id)
      .order('sort_order', { ascending: true })
      .order('created_at', { ascending: true }),
    supabase
      .from('weight_logs')
      .select('weight_kg')
      .eq('user_id', user.id)
      .order('logged_at', { ascending: false })
      .limit(1),
  ])

  const latestWeight = (weightLogs as WeightLog[] | null)?.[0]?.weight_kg ?? null

  return (
    <ActivityClient
      activities={(activities as ActivityLog[]) ?? []}
      presets={(presets as ActivityPreset[]) ?? []}
      weightKg={latestWeight}
      selectedDate={selectedDate}
    />
  )
}
