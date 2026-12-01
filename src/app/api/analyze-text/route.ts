import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { anthropic } from '@/lib/anthropic/client'
import { TEXT_MEAL_SYSTEM_PROMPT, LOG_MEAL_TOOL, type ClaudeMealResponse } from '@/lib/anthropic/prompts'

export async function POST(req: NextRequest) {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()

  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  let description: string
  let correction = ''
  let previous: Record<string, unknown> | null = null
  try {
    const body = await req.json()
    description = body.description?.trim()
    if (!description) {
      return NextResponse.json({ error: 'description is required' }, { status: 400 })
    }
    if (typeof body.correction === 'string') correction = body.correction.trim().slice(0, 1000)
    if (body.previous && typeof body.previous === 'object') previous = body.previous
  } catch {
    return NextResponse.json({ error: 'Invalid request body' }, { status: 400 })
  }

  try {
    const message = await anthropic.messages.create({
      model: 'claude-sonnet-5-5',
      max_tokens: 4096,
      output_config: { effort: 'low' },
      system: TEXT_MEAL_SYSTEM_PROMPT,
      tools: [LOG_MEAL_TOOL],
      tool_choice: { type: 'auto' },
      messages: [
        {
          role: 'user',
          content:
            correction && previous
              ? [
                  description,
                  `Your previous estimate was:\n${JSON.stringify(previous)}`,
                  `The user reviewed it and clarifies:\n${correction}`,
                  'Return a revised estimate that incorporates the clarification. Only adjust what the clarification affects; keep unaffected items unchanged.',
                ].join('\n\n')
              : description,
        },
      ],
    })

    const toolUse = message.content.find((b) => b.type === 'tool_use')
    if (!toolUse || toolUse.type !== 'tool_use') {
      return NextResponse.json({ error: 'No tool response from Claude' }, { status: 502 })
    }

    return NextResponse.json(toolUse.input as ClaudeMealResponse)
  } catch (err) {
    console.error('Claude API error:', err)
    return NextResponse.json(
      { error: 'Analysis failed. Please try rephrasing or enter values manually.' },
      { status: 502 }
    )
  }
}
