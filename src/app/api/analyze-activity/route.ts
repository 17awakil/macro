import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { anthropic } from '@/lib/anthropic/client'
import {
  TEXT_ACTIVITY_SYSTEM_PROMPT,
  LOG_ACTIVITY_TOOL,
  type ClaudeActivityResponse,
} from '@/lib/anthropic/prompts'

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
      model: 'claude-sonnet-4-5',
      max_tokens: 1024,
      system: TEXT_ACTIVITY_SYSTEM_PROMPT,
      tools: [LOG_ACTIVITY_TOOL],
      tool_choice: { type: 'tool', name: 'log_activity' },
      messages: [{ role: 'user', content: `${weightLine}\n\nActivity: ${description}` }],
    })

    const toolUse = message.content.find((b) => b.type === 'tool_use')
    if (!toolUse || toolUse.type !== 'tool_use') {
      return NextResponse.json({ error: 'No tool response from Claude' }, { status: 502 })
    }

    return NextResponse.json(toolUse.input as ClaudeActivityResponse)
  } catch (err) {
    console.error('Claude API error:', err)
    return NextResponse.json(
      { error: 'Analysis failed. Please try rephrasing or enter values manually.' },
      { status: 502 }
    )
  }
}
