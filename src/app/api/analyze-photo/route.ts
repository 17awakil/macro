import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { anthropic } from '@/lib/anthropic/client'
import { PHOTO_MEAL_SYSTEM_PROMPT, LOG_MEAL_TOOL, type ClaudeMealResponse } from '@/lib/anthropic/prompts'

const ALLOWED_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'] as const
type AllowedMediaType = (typeof ALLOWED_TYPES)[number]

export async function POST(req: NextRequest) {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  let file: File
  let note = ''
  let correction = ''
  let previous: Record<string, unknown> | null = null
  let existingPhotoPath: string | null = null
  try {
    const formData = await req.formData()
    const f = formData.get('photo')
    if (!f || typeof f === 'string') {
      return NextResponse.json({ error: 'No photo provided' }, { status: 400 })
    }
    file = f as File
    const n = formData.get('note')
    if (typeof n === 'string') note = n.trim().slice(0, 1000)
    const c = formData.get('correction')
    if (typeof c === 'string') correction = c.trim().slice(0, 1000)
    const p = formData.get('previous')
    if (typeof p === 'string' && p) {
      try {
        previous = JSON.parse(p)
      } catch {
        previous = null
      }
    }
    const ep = formData.get('existing_photo_path')
    if (typeof ep === 'string' && ep) existingPhotoPath = ep
  } catch {
    return NextResponse.json({ error: 'Invalid request' }, { status: 400 })
  }

  if (!ALLOWED_TYPES.includes(file.type as AllowedMediaType)) {
    return NextResponse.json(
      { error: 'Unsupported file type. Use JPEG, PNG, or WebP.' },
      { status: 400 }
    )
  }

  const bytes = await file.arrayBuffer()
  const buffer = Buffer.from(bytes)

  // Upload to Supabase Storage (best-effort — analysis proceeds even if this fails).
  // Refinements reuse the photo already uploaded on the first analysis.
  let photo_url: string | null = existingPhotoPath
  if (!existingPhotoPath) {
    const ext = file.type.split('/')[1] || 'jpg'
    const storagePath = `${user.id}/${Date.now()}.${ext}`

    const { data: uploadData, error: uploadError } = await supabase.storage
      .from('meal-photos')
      .upload(storagePath, buffer, { contentType: file.type, upsert: false })

    if (uploadError) {
      console.error('Storage upload failed:', uploadError.message)
    } else {
      photo_url = uploadData.path
    }
  }

  try {
    const base64 = buffer.toString('base64')

    const message = await anthropic.messages.create({
      model: 'claude-sonnet-5-5',
      max_tokens: 4096,
      output_config: { effort: 'low' },
      system: PHOTO_MEAL_SYSTEM_PROMPT,
      tools: [LOG_MEAL_TOOL],
      tool_choice: { type: 'auto' },
      messages: [
        {
          role: 'user',
          content: [
            {
              type: 'image',
              source: {
                type: 'base64',
                media_type: file.type as AllowedMediaType,
                data: base64,
              },
            },
            {
              type: 'text',
              text: [
                note
                  ? `Analyze this meal and estimate its nutritional content.\n\nThe user provided these additional details about the meal — treat them as authoritative and use them to resolve anything ambiguous in the photo (ingredients, portion sizes, cooking method, brands):\n${note}`
                  : 'Analyze this meal and estimate its nutritional content.',
                ...(correction && previous
                  ? [
                      `Your previous estimate for this photo was:\n${JSON.stringify(previous)}`,
                      `The user reviewed it and clarifies:\n${correction}`,
                      'Return a revised estimate that incorporates the clarification. Only adjust what the clarification affects; keep unaffected items unchanged.',
                    ]
                  : []),
              ].join('\n\n'),
            },
          ],
        },
      ],
    })

    const toolUse = message.content.find((b) => b.type === 'tool_use')
    if (!toolUse || toolUse.type !== 'tool_use') {
      return NextResponse.json({ error: 'No tool response from Claude' }, { status: 502 })
    }

    return NextResponse.json({ ...(toolUse.input as ClaudeMealResponse), photo_url })
  } catch (err) {
    console.error('Claude API error:', err)
    return NextResponse.json(
      { error: 'Analysis failed. Please try entering values manually.' },
      { status: 502 }
    )
  }
}
