import { createClient } from '@/lib/supabase/server'
import { redirect } from 'next/navigation'
import { headers } from 'next/headers'
import { SettingsForm } from './settings-form'
import { StepSyncCard } from './step-sync-card'
import type { ActivityPreset, Profile, WeightLog, SavedMeal } from '@/lib/types'
import { Button } from '@/components/ui/button'

export default async function SettingsPage() {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) redirect('/login')

  const [{ data: profile }, { data: weightLogs }, { data: presets }, { data: savedMeals }] = await Promise.all([
    supabase.from('profiles').select('*').eq('id', user.id).single(),
    supabase
      .from('weight_logs')
      .select('*')
      .eq('user_id', user.id)
      .order('logged_at', { ascending: false })
      .limit(1),
    supabase
      .from('activity_presets')
      .select('*')
      .eq('user_id', user.id)
      .order('sort_order', { ascending: true })
      .order('created_at', { ascending: true }),
    supabase
      .from('saved_meals')
      .select('*')
      .eq('user_id', user.id)
      .order('times_logged', { ascending: false }),
  ])

  const latestWeight = (weightLogs as WeightLog[] | null)?.[0]?.weight_kg ?? null

  const p = profile as Profile | null
  const h = await headers()
  const host = h.get('x-forwarded-host') ?? h.get('host') ?? ''
  const proto = h.get('x-forwarded-proto') ?? 'https'
  const ingestUrl = host ? `${proto}://${host}/api/ingest-steps` : '/api/ingest-steps'

  async function signOut() {
    'use server'
    const supabase = await createClient()
    await supabase.auth.signOut()
    redirect('/login')
  }

  return (
    <div className="bg-background min-h-screen">
      <div className="max-w-lg mx-auto px-4 pt-6 pb-8 space-y-6">
        <div>
          <h1 className="text-2xl font-semibold">Settings</h1>
          <p className="text-muted-foreground text-sm mt-1">
            {user.email}
          </p>
        </div>

        <SettingsForm
          profile={p}
          latestWeight={latestWeight ? Number(latestWeight) : null}
          userId={user.id}
          presets={(presets as ActivityPreset[]) ?? []}
          savedMeals={(savedMeals as SavedMeal[]) ?? []}
        />

        {p?.ingest_token && <StepSyncCard token={p.ingest_token} url={ingestUrl} />}

        <form action={signOut} className="pt-4">
          <Button variant="ghost" type="submit" className="w-full text-muted-foreground">
            Sign out
          </Button>
        </form>
      </div>
    </div>
  )
}
