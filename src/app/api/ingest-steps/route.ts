import { NextRequest, NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { recalculateStepEntry } from '@/lib/activity/recalculate'
import { revalidatePath } from 'next/cache'

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/
const MAX_STEPS = 200_000
const MAX_DISTANCE_KM = 500
const MAX_FLIGHTS = 1_000

// POST /api/ingest-steps
// Auth: per-user ingest token, sent as `Authorization: Bearer <token>` or in
// the JSON body as `token`.
// Body: { steps: number, distance_km?: number, flights?: number, date?: "YYYY-MM-DD" }
//
// distance_km and flights are optional but strongly recommended: step count
// alone can't distinguish a run from a walk (a run covers more ground in fewer
// steps), and stairs cost energy that no step count reflects. Without them the
// day is costed as if it were all walking.
//
// Idempotent — re-running for the same day overwrites that day's step entry,
// so an Apple Shortcut can safely post the running daily totals repeatedly.
export async function POST(req: NextRequest) {
  let body: {
    token?: unknown
    steps?: unknown
    distance_km?: unknown
    flights?: unknown
    date?: unknown
  }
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

  // Optional richer signals. Absent (or null) means "not reported" — distinct
  // from zero, which is a real measurement of no movement.
  const distanceKm = optionalNumber(body.distance_km, MAX_DISTANCE_KM)
  if (distanceKm === INVALID) {
    return NextResponse.json(
      { error: `distance_km must be a number between 0 and ${MAX_DISTANCE_KM}` },
      { status: 400 },
    )
  }
  const flights = optionalNumber(body.flights, MAX_FLIGHTS)
  if (flights === INVALID) {
    return NextResponse.json(
      { error: `flights must be a number between 0 and ${MAX_FLIGHTS}` },
      { status: 400 },
    )
  }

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

  // Store the raw sensor values; the burn is computed afterwards by
  // recalculateStepEntry, which also nets out any hand-logged run or walk for
  // the day so the same kilometres aren't paid for twice.
  const sensorFields = {
    steps: stepsInt,
    distance_km: distanceKm === UNSET ? null : distanceKm,
    flights: flights === UNSET ? null : flights,
  }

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
      .update({ ...sensorFields, note: 'Synced from iPhone' })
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
      ...sensorFields,
      calories_burned: 0,
      note: 'Synced from iPhone',
    })
    if (error) {
      console.error('ingest-steps insert failed:', error.message)
      return NextResponse.json({ error: 'Save failed' }, { status: 500 })
    }
  }

  const caloriesBurned = await recalculateStepEntry(supabase, userId, date)

  revalidatePath('/')
  revalidatePath('/activity')

  return NextResponse.json({
    ok: true,
    date,
    ...sensorFields,
    calories_burned: caloriesBurned ?? 0,
    // false means no current weight on file, so the burn could not be computed.
    weight_used: caloriesBurned !== null,
  })
}

/**
 * Parse an optional numeric field. Returns UNSET when the caller omitted it,
 * INVALID when present but unusable — the two need different handling, since a
 * missing distance falls back to the step-only estimate while a bad one is a
 * client bug worth reporting.
 */
const UNSET = Symbol('unset')
const INVALID = Symbol('invalid')

function optionalNumber(value: unknown, max: number): number | typeof UNSET | typeof INVALID {
  if (value == null || value === '') return UNSET
  const n = Number(value)
  if (!Number.isFinite(n) || n < 0 || n > max) return INVALID
  return n
}
