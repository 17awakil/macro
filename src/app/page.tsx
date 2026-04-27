import { createClient } from '@/lib/supabase/server'
import { redirect } from 'next/navigation'
import { Button } from '@/components/ui/button'
import Link from 'next/link'

export default async function HomePage() {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()

  if (!user) {
    redirect('/login')
  }

  async function signOut() {
    'use server'
    const supabase = await createClient()
    await supabase.auth.signOut()
    redirect('/login')
  }

  return (
    <div className="min-h-screen flex flex-col items-center justify-center bg-background p-6">
      <div className="w-full max-w-sm space-y-8 text-center">
        <div>
          <h1
            className="text-5xl font-mono font-bold tracking-tight"
            style={{ color: 'oklch(0.78 0.15 75)' }}
          >
            CalSnap
          </h1>
          <p className="text-muted-foreground mt-3">
            Hello,{' '}
            <span className="text-foreground font-mono text-sm">{user.email}</span>
          </p>
        </div>

        <div className="space-y-3">
          <Link href="/settings" className="block">
            <Button variant="outline" className="w-full">
              Set up your profile
            </Button>
          </Link>
          <form action={signOut}>
            <Button variant="ghost" type="submit" className="w-full text-muted-foreground">
              Sign out
            </Button>
          </form>
        </div>

        <p className="text-muted-foreground text-xs">
          Dashboard coming in milestone 2. Set up your profile first.
        </p>
      </div>
    </div>
  )
}
