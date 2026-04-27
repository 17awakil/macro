import { createClient } from '@/lib/supabase/server'
import { redirect } from 'next/navigation'
import { SettingsForm } from './settings-form'
import type { Profile, WeightLog } from '@/lib/types'
import Link from 'next/link'
import { Button } from '@/components/ui/button'

export default async function SettingsPage() {
  const supabase = await createClient()

  const {
    data: { user },
  } = await supabase.auth.getUser()

  if (!user) {
    redirect('/login')
  }

  const [{ data: profile }, { data: weightLogs }] = await Promise.all([
    supabase.from('profiles').select('*').eq('id', user.id).single(),
    supabase
      .from('weight_logs')
      .select('*')
      .eq('user_id', user.id)
      .order('logged_at', { ascending: false })
      .limit(1),
  ])

  const latestWeight = (weightLogs as WeightLog[] | null)?.[0]?.weight_kg ?? null

  return (
    <div className="min-h-screen bg-background">
      <header className="sticky top-0 z-10 bg-background/80 backdrop-blur border-b border-border/50 px-4 py-3 flex items-center justify-between">
        <Link href="/">
          <Button variant="ghost" size="sm" className="text-muted-foreground -ml-1">
            ← Home
          </Button>
        </Link>
        <h1
          className="text-xl font-mono font-bold"
          style={{ color: 'oklch(0.78 0.15 75)' }}
        >
          CalSnap
        </h1>
        <div className="w-16" />
      </header>

      <main className="max-w-lg mx-auto px-4 py-6 space-y-2">
        <div className="mb-6">
          <h2 className="text-2xl font-semibold">Settings</h2>
          <p className="text-muted-foreground text-sm mt-1">
            Your profile and calorie targets
          </p>
        </div>

        <SettingsForm
          profile={profile as Profile | null}
          latestWeight={latestWeight}
          userId={user.id}
        />
      </main>
    </div>
  )
}
