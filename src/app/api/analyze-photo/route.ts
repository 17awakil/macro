import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { anthropic } from '@/lib/anthropic/client'
import { PHOTO_MEAL_SYSTEM_PROMPT, LOG_MEAL_TOOL, type ClaudeMealResponse } from '@/lib/anthropic/prompts'

const ACCEPTED_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'] as const
type AcceptedType = (typeof ACCEPTED_TYPES)[number]
const MAX_BYTES = 5 * 1024 * 1024 // Anthropic per-image limit

export async function POST(req: NextRequest) {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()

  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  let image: File
  try {
    const form = await req.formData()
    const file = form.get('image')
    if (!(file instanceof File)) {
      return NextResponse.json({ error: 'image is required' }, { status: 400 })
    }
    image = file
  } catch {
    return NextResponse.json({ error: 'Invalid request body' }, { status: 400 })
  }

  if (!ACCEPTED_TYPES.includes(image.type as AcceptedType)) {
    return NextResponse.json({ error: 'Unsupported image format' }, { status: 400 })
  }
  if (image.size > MAX_BYTES) {
    return NextResponse.json({ error: 'Image is too large' }, { status: 413 })
  }

  const base64 = Buffer.from(await image.arrayBuffer()).toString('base64')

  try {
    const message = await anthropic.messages.create({
      model: 'claude-sonnet-4-5',
      max_tokens: 1024,
      system: PHOTO_MEAL_SYSTEM_PROMPT,
      tools: [LOG_MEAL_TOOL],
      tool_choice: { type: 'tool', name: 'log_meal' },
      messages: [
        {
          role: 'user',
          content: [
            {
              type: 'image',
              source: {
                type: 'base64',
                media_type: image.type as AcceptedType,
                data: base64,
              },
            },
            { type: 'text', text: 'Analyze this meal photo.' },
          ],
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
      { error: 'Analysis failed. Please retake the photo or enter values manually.' },
      { status: 502 }
    )
  }
}
