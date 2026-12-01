import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { getUserTimeZone } from '@/lib/date'
import { anthropic } from '@/lib/anthropic/client'
import { COACH_SYSTEM_PROMPT } from '@/lib/anthropic/prompts'
import { buildCoachContext } from '@/lib/coach/context'

// Streaming responses need the Node runtime and no static optimization.
export const dynamic = 'force-dynamic'
export const maxDuration = 60

const MAX_TURNS = 20
const MAX_MESSAGE_CHARS = 2000

interface CoachTurn {
  role: 'user' | 'assistant'
  content: string
}

export async function POST(req: NextRequest) {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()

  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  let date: string
  let turns: CoachTurn[]
  try {
    const body = await req.json()
    date = typeof body.date === 'string' ? body.date : ''
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      return NextResponse.json({ error: 'A valid date is required' }, { status: 400 })
    }
    if (!Array.isArray(body.messages) || body.messages.length === 0) {
      return NextResponse.json({ error: 'messages is required' }, { status: 400 })
    }
    turns = body.messages
      .slice(-MAX_TURNS)
      .filter((m: unknown): m is CoachTurn => {
        if (!m || typeof m !== 'object') return false
        const turn = m as Partial<CoachTurn>
        if (turn.role !== 'user' && turn.role !== 'assistant') return false
        return typeof turn.content === 'string' && turn.content.trim().length > 0
      })
      .map((m: CoachTurn) => ({ role: m.role, content: m.content.trim().slice(0, MAX_MESSAGE_CHARS) }))
    if (turns.length === 0 || turns[turns.length - 1].role !== 'user') {
      return NextResponse.json({ error: 'The last message must come from the user' }, { status: 400 })
    }
  } catch {
    return NextResponse.json({ error: 'Invalid request body' }, { status: 400 })
  }

  const tz = await getUserTimeZone()
  const context = await buildCoachContext(supabase, user.id, date, tz)

  if (!context.ok) {
    return NextResponse.json(
      {
        error: `Add your ${context.missing.join(', ')} in Settings first — the coach needs your targets to suggest anything useful.`,
      },
      { status: 422 },
    )
  }

  try {
    const stream = anthropic.messages.stream({
      model: 'claude-sonnet-5-5',
      max_tokens: 2000,
      // Adaptive thinking at low effort: enough reasoning to make the numbers add
      // up, without the latency of a deep think on a phone.
      thinking: { type: 'adaptive' },
      output_config: { effort: 'low' },
      system: [
        { type: 'text', text: COACH_SYSTEM_PROMPT },
        { type: 'text', text: `Here is the day's data.\n\n${context.text}` },
      ],
      messages: turns,
    })

    const encoder = new TextEncoder()
    const body = new ReadableStream<Uint8Array>({
      async start(controller) {
        try {
          for await (const event of stream) {
            if (event.type === 'content_block_delta' && event.delta.type === 'text_delta') {
              controller.enqueue(encoder.encode(event.delta.text))
            }
          }
          const final = await stream.finalMessage()
          if (final.stop_reason === 'refusal') {
            controller.enqueue(encoder.encode("\n\nI can't help with that one — ask me about your food for the day."))
          }
        } catch (err) {
          console.error('Coach stream error:', err)
          controller.enqueue(encoder.encode('\n\n[The connection dropped mid-answer. Try again.]'))
        } finally {
          controller.close()
        }
      },
      cancel() {
        stream.abort()
      },
    })

    return new Response(body, {
      headers: {
        'Content-Type': 'text/plain; charset=utf-8',
        'Cache-Control': 'no-store',
        'X-Accel-Buffering': 'no',
      },
    })
  } catch (err) {
    console.error('Coach API error:', err)
    return NextResponse.json({ error: 'The coach is unavailable right now. Try again in a moment.' }, { status: 502 })
  }
}
