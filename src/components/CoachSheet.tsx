'use client'

import { useEffect, useRef, useState } from 'react'
import { Sparkles, ArrowUp, RotateCcw, Square } from 'lucide-react'
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet'

interface CoachMessage {
  role: 'user' | 'assistant'
  content: string
}

interface CoachSheetProps {
  isOpen: boolean
  onOpenChange: (open: boolean) => void
  /** The day being asked about, YYYY-MM-DD. */
  date: string
  isToday: boolean
}

const OPENING_PROMPT = 'What should I eat next?'

const TODAY_CHIPS = [
  'Something quick',
  "I'm eating out",
  'High-protein snack',
  'Plan the rest of my day',
  'I want something sweet',
]

const PAST_CHIPS = ['How did this day go?', 'What should I change tomorrow?']

export function CoachSheet({ isOpen, onOpenChange, date, isToday }: CoachSheetProps) {
  const [messages, setMessages] = useState<CoachMessage[]>([])
  const [input, setInput] = useState('')
  const [streaming, setStreaming] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const abortRef = useRef<AbortController | null>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  // Conversations are per-day: switching the date starts a fresh thread.
  const threadDate = useRef(date)

  // Kick off with a suggestion the first time the sheet opens for a given day,
  // so the common case costs zero taps.
  useEffect(() => {
    if (!isOpen) return
    if (threadDate.current !== date) {
      threadDate.current = date
      setMessages([])
      setError(null)
    }
    if (messages.length === 0 && !streaming) {
      send(isToday ? OPENING_PROMPT : 'How did this day go?')
    }
    // Only react to the sheet opening or the day changing.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, date])

  // Abort any in-flight request when the sheet closes.
  useEffect(() => {
    if (!isOpen) abortRef.current?.abort()
  }, [isOpen])

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' })
  }, [messages, streaming])

  async function send(text: string) {
    const trimmed = text.trim()
    if (!trimmed || streaming) return

    const history: CoachMessage[] = [...messages, { role: 'user', content: trimmed }]
    setMessages([...history, { role: 'assistant', content: '' }])
    setInput('')
    setError(null)
    setStreaming(true)

    const controller = new AbortController()
    abortRef.current = controller

    try {
      const res = await fetch('/api/coach', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ date, messages: history }),
        signal: controller.signal,
      })

      if (!res.ok || !res.body) {
        const data = await res.json().catch(() => null)
        // Drop the empty assistant placeholder and surface the failure instead.
        setMessages(history)
        setError(data?.error ?? 'The coach is unavailable right now. Try again in a moment.')
        return
      }

      const reader = res.body.getReader()
      const decoder = new TextDecoder()
      let acc = ''
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        acc += decoder.decode(value, { stream: true })
        setMessages([...history, { role: 'assistant', content: acc }])
      }
      if (!acc.trim()) {
        setMessages(history)
        setError('The coach returned an empty answer. Try again.')
      }
    } catch (err) {
      if ((err as Error)?.name === 'AbortError') {
        // Keep whatever streamed in before the user stopped it.
        setMessages((prev) => prev.filter((m) => m.content.trim().length > 0))
        return
      }
      setMessages(history)
      setError('Could not reach the coach. Check your connection and try again.')
    } finally {
      setStreaming(false)
      abortRef.current = null
    }
  }

  function reset() {
    abortRef.current?.abort()
    setMessages([])
    setError(null)
    send(isToday ? OPENING_PROMPT : 'How did this day go?')
  }

  const chips = isToday ? TODAY_CHIPS : PAST_CHIPS
  const lastIsEmptyAssistant =
    messages.length > 0 &&
    messages[messages.length - 1].role === 'assistant' &&
    messages[messages.length - 1].content === ''

  return (
    <Sheet open={isOpen} onOpenChange={onOpenChange}>
      <SheetContent
        side="bottom"
        className="data-[side=bottom]:h-[88svh] rounded-t-2xl flex flex-col px-4 pb-0"
      >
        <SheetHeader className="pt-2 pb-0 shrink-0">
          <SheetTitle className="text-base flex items-center gap-2">
            <Sparkles className="size-4" style={{ color: 'oklch(0.78 0.15 75)' }} />
            Meal coach
          </SheetTitle>
        </SheetHeader>

        <div ref={scrollRef} className="flex-1 overflow-y-auto mt-3 space-y-3 pb-2">
          {messages.map((m, i) =>
            m.role === 'user' ? (
              <div key={i} className="flex justify-end">
                <p className="max-w-[85%] rounded-2xl rounded-br-sm bg-muted px-3 py-2 text-sm">
                  {m.content}
                </p>
              </div>
            ) : (
              <div key={i} className="text-sm leading-relaxed whitespace-pre-wrap">
                {m.content || (
                  <span className="flex items-center gap-2 text-muted-foreground">
                    <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-current border-t-transparent" />
                    Looking at your day…
                  </span>
                )}
              </div>
            ),
          )}

          {error && (
            <div className="rounded-md border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-400">
              {error}
            </div>
          )}

          {/* Follow-up chips, once the first answer has landed. */}
          {!streaming && messages.length > 0 && !lastIsEmptyAssistant && (
            <div className="flex flex-wrap gap-2 pt-1">
              {chips.map((chip) => (
                <button
                  key={chip}
                  type="button"
                  onClick={() => send(chip)}
                  className="rounded-full border border-border/60 px-3 py-1.5 text-xs text-muted-foreground hover:text-foreground hover:bg-muted transition-colors active:scale-95"
                >
                  {chip}
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="shrink-0 border-t border-border/40 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] bg-popover">
          <div className="flex items-end gap-2">
            <textarea
              className="flex-1 min-h-[42px] max-h-28 rounded-2xl border border-input bg-background px-3 py-2.5 text-sm ring-offset-background placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring resize-none"
              rows={1}
              placeholder="Ask a follow-up…"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault()
                  send(input)
                }
              }}
            />
            {streaming ? (
              <button
                type="button"
                onClick={() => abortRef.current?.abort()}
                className="h-[42px] w-[42px] shrink-0 rounded-full flex items-center justify-center border border-border/60 text-muted-foreground active:scale-95 transition-transform"
                aria-label="Stop"
              >
                <Square className="size-4" fill="currentColor" />
              </button>
            ) : (
              <button
                type="button"
                onClick={() => send(input)}
                disabled={!input.trim()}
                className="h-[42px] w-[42px] shrink-0 rounded-full flex items-center justify-center disabled:opacity-40 active:scale-95 transition-transform"
                style={{ backgroundColor: 'oklch(0.78 0.15 75)' }}
                aria-label="Send"
              >
                <ArrowUp className="size-5" style={{ color: '#111' }} strokeWidth={2.5} />
              </button>
            )}
          </div>
          <div className="flex items-center justify-between mt-2">
            <p className="text-[10px] text-muted-foreground/60">Estimates only — adjust to taste.</p>
            {messages.length > 0 && !streaming && (
              <button
                type="button"
                onClick={reset}
                className="flex items-center gap-1 text-[10px] text-muted-foreground/60 hover:text-foreground transition-colors"
              >
                <RotateCcw className="size-3" />
                Start over
              </button>
            )}
          </div>
        </div>
      </SheetContent>
    </Sheet>
  )
}
