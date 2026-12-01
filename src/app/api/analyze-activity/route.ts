import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { anthropic } from '@/lib/anthropic/client'
import {
  TEXT_ACTIVITY_SYSTEM_PROMPT,
  LOG_ACTIVITY_TOOL,
  type ClaudeActivityResponse,
} from '@/lib/anthropic/prompts'
import {
  calculateActivityCalories,
  calculateStepCalories,
  calculatePaceCalories,
  MET_VALUES,
} from '@/lib/calc/activity'

// Recompute calories in code rather than trusting Claude's arithmetic (LLMs are
// unreliable at math — e.g. it would state "6 MET × 79.7 kg × 1 h ≈ 285" when the
// answer is 478). Uses the SAME formulas as the manual/preset path so the two
// entry points always agree. Returns null when there isn't enough to compute,
// so the caller can fall back to Claude's rough estimate.
function recomputeBurn(a: ClaudeActivityResponse, weightKg: number): number | null {
  // Steps: only the portion above the sedentary baseline counts.
  if (a.activity_type === 'steps' && a.steps && a.steps > 0) {
    return calculateStepCalories(a.steps, weightKg)
  }
  // Distance efforts (run/walk): pace-aware estimate beats a fixed MET.
  if (a.distance_km && a.duration_min) {
    const pace = calculatePaceCalories(a.activity_type, a.distance_km, a.duration_min, weightKg)
    if (pace !== null) return pace
  }
  // MET-based: prefer Claude's chosen MET, fall back to the app's table.
  const met = Number(a.met_value) > 0 ? Number(a.met_value) : MET_VALUES[a.activity_type]
  if (met && a.duration_min && a.duration_min > 0) {
    return calculateActivityCalories(met, weightKg, a.duration_min)
  }
  return null
}

export async function POST(req: NextRequest) {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()

  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  let description: string
  let weightKg: number | null = null
  try {
    const body = await req.json()
    description = body.description?.trim()
    if (!description) {
      return NextResponse.json({ error: 'description is required' }, { status: 400 })
    }
    const w = Number(body.weightKg)
    if (Number.isFinite(w) && w > 0) weightKg = w
  } catch {
    return NextResponse.json({ error: 'Invalid request body' }, { status: 400 })
  }

  const weightLine = weightKg
    ? `Body weight: ${weightKg} kg`
    : 'Body weight: unknown (assume an average 70 kg adult and note it)'

  try {
    const message = await anthropic.messages.create({
      model: 'claude-sonnet-5-5',
      max_tokens: 4096,
      output_config: { effort: 'low' },
      system: TEXT_ACTIVITY_SYSTEM_PROMPT,
      tools: [LOG_ACTIVITY_TOOL],
      tool_choice: { type: 'auto' },
      messages: [{ role: 'user', content: `${weightLine}\n\nActivity: ${description}` }],
    })

    const toolUse = message.content.find((b) => b.type === 'tool_use')
    if (!toolUse || toolUse.type !== 'tool_use') {
      return NextResponse.json({ error: 'No tool response from Claude' }, { status: 502 })
    }

    const result = toolUse.input as ClaudeActivityResponse

    // Override Claude's calorie arithmetic with the app's own formula so the
    // number is always correct and matches the manual/preset entry point.
    const recomputed = recomputeBurn(result, weightKg ?? 70)
    if (recomputed !== null) {
      result.calories_burned = Math.round(recomputed / 5) * 5 // nearest 5, as before
    }

    return NextResponse.json(result)
  } catch (err) {
    console.error('Claude API error:', err)
    return NextResponse.json(
      { error: 'Analysis failed. Please try rephrasing or enter values manually.' },
      { status: 502 }
    )
  }
}
