import { createClient } from '@supabase/supabase-js'
import { NextResponse } from 'next/server'

// Pinged by Vercel Cron daily to keep the Supabase free-tier project from pausing
// (it auto-pauses after 7 days with no database activity). A trivial query counts as activity.
export async function GET(request: Request) {
  // If CRON_SECRET is set in Vercel, only allow authorized cron calls.
  const secret = process.env.CRON_SECRET
  if (secret) {
    const auth = request.headers.get('authorization')
    if (auth !== `Bearer ${secret}`) {
      return NextResponse.json({ error: 'unauthorized' }, { status: 401 })
    }
  }

  const supabase = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
  )

  const { error } = await supabase.from('profiles').select('id').limit(1)

  if (error) {
    return NextResponse.json({ ok: false, error: error.message }, { status: 500 })
  }
  return NextResponse.json({ ok: true, pingedAt: new Date().toISOString() })
}
