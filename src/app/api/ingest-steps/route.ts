import { NextRequest, NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { calculateStepCalories } from '@/lib/calc/activity'
import { revalidatePath } from 'next/cache'

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/
const MAX_STEPS = 200_000

// POST /api/ingest-steps
// Auth: per-user ingest token, sent as `Authorization: Bearer <token>` or in
// the JSON body as `token`. Body: { steps: number, date?: "YYYY-MM-DD" }.
// Idempotent — re-running for the same day overwrites that day's step entry,
// so an Apple Shortcut can safely post the running daily total repeatedly.
export async function POST(req: NextRequest) {
  let body: { token?: unknown; steps?: unknown; date?: unknown }
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ error: 'Expected a JSON body' }, { status: 400 })
  }

  // Token from header (preferred) or body
  const authHeader = req.headers.get('authorization') ?? ''
  const headerToken = authHeader.toLowerCase().startsWith('bearer ')
    ? authHeader.slice(7).trim()
    : ''
  const token = headerToken || (typeof body.token === 'string' ? body.token.trim() : '')

  if (!UUID_RE.test(token)) {
    return NextResponse.json({ error: 'Missing or malformed token' }, { status: 401 })
  }

  // Validate steps
  const steps = Number(body.steps)
  if (!Number.isFinite(steps) || steps < 0 || steps > MAX_STEPS) {
    return NextResponse.json(
      { error: `steps must be a number between 0 and ${MAX_STEPS}` },
      { status: 400 },
    )
  }
  const stepsInt = Math.round(steps)

  // Validate / default date
  let date: string
  if (body.date == null) {
    date = new Date().toISOString().slice(0, 10)
  } else if (typeof body.date === 'string' && DATE_RE.test(body.date)) {
    date = body.date
  } else {
    return NextResponse.json({ error: 'date must be YYYY-MM-DD' }, { status: 400 })
  }

  const supabase = createAdminClient()

  // Resolve the user from the token
  const { data: profile, error: profileErr } = await supabase
    .from('profiles')
    .select('id')
    .eq('ingest_token', token)
    .maybeSingle()

  if (profileErr) {
    console.error('ingest-steps profile lookup failed:', profileErr.message)
    return NextResponse.json({ error: 'Lookup failed' }, { status: 500 })
  }
  if (!profile) {
    return NextResponse.json({ error: 'Invalid token' }, { status: 401 })
  }

  const userId = profile.id as string

  // Latest weight for the calorie estimate
  const { data: weightRows } = await supabase
    .from('weight_logs')
    .select('weight_kg')
    .eq('user_id', userId)
    .order('logged_at', { ascending: false })
    .limit(1)

  const weightKg = weightRows?.[0]?.weight_kg ? Number(weightRows[0].weight_kg) : null
  const caloriesBurned = weightKg ? calculateStepCalories(stepsInt, weightKg) : 0

  // Upsert the single "steps" entry for that day
  const { data: existing } = await supabase
    .from('activity_logs')
    .select('id')
    .eq('user_id', userId)
    .eq('logged_at', date)
    .eq('activity_type', 'steps')
    .maybeSingle()

  if (existing) {
    const { error } = await supabase
      .from('activity_logs')
      .update({ steps: stepsInt, calories_burned: caloriesBurned, note: 'Synced from iPhone' })
      .eq('id', existing.id)
    if (error) {
      console.error('ingest-steps update failed:', error.message)
      return NextResponse.json({ error: 'Save failed' }, { status: 500 })
    }
  } else {
    const { error } = await supabase.from('activity_logs').insert({
      user_id: userId,
      logged_at: date,
      activity_type: 'steps',
      steps: stepsInt,
      calories_burned: caloriesBurned,
      note: 'Synced from iPhone',
    })
    if (error) {
      console.error('ingest-steps insert failed:', error.message)
      return NextResponse.json({ error: 'Save failed' }, { status: 500 })
    }
  }

  revalidatePath('/')
  revalidatePath('/activity')

  return NextResponse.json({
    ok: true,
    date,
    steps: stepsInt,
    calories_burned: caloriesBurned,
    weight_used: !!weightKg,
  })
}
