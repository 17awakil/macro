'use client'

import { useState, useEffect } from 'react'
import { useRouter } from 'next/navigation'
import { ChevronLeft, ChevronRight, CalendarIcon } from 'lucide-react'
import { format } from 'date-fns'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Calendar } from '@/components/ui/calendar'

// Use the device's local calendar date, not UTC
function todayLocal(): string {
  return new Date().toLocaleDateString('en-CA') // YYYY-MM-DD in local timezone
}

function shiftDay(dateStr: string, delta: number): string {
  const d = new Date(dateStr + 'T12:00:00.000Z')
  d.setUTCDate(d.getUTCDate() + delta)
  return d.toISOString().slice(0, 10)
}

function formatLabel(dateStr: string): string {
  const today = todayLocal()
  const yesterday = shiftDay(today, -1)
  // Parse at noon UTC so the day doesn't flip for any reasonable timezone
  const d = new Date(dateStr + 'T12:00:00.000Z')
  const formatted = format(d, 'EEE, MMM d')
  if (dateStr === today) return `Today · ${formatted}`
  if (dateStr === yesterday) return `Yesterday · ${formatted}`
  return formatted
}

export function DateNav({
  selectedDate,
  basePath = '/',
}: {
  selectedDate: string
  basePath?: string
}) {
  const router = useRouter()
  const [calOpen, setCalOpen] = useState(false)

  const today = todayLocal()
  const isToday = selectedDate === today

  function navigate(dateStr: string) {
    const base = basePath.replace(/\/$/, '')
    // Always keep the date in the URL — without it the server defaults to UTC "today"
    // which is wrong for users behind UTC (e.g. 9pm ET = next calendar day in UTC)
    router.push(`${base || ''}?date=${dateStr}`)
  }

  // If the server defaulted to UTC tomorrow (e.g. 9pm ET = 1am UTC next day),
  // correct to the device's local date on first render.
  useEffect(() => {
    const localToday = todayLocal()
    const hasDateParam = window.location.search.includes('date=')
    if (!hasDateParam && selectedDate !== localToday) {
      navigate(localToday)
    }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  function handleCalSelect(date: Date | undefined) {
    if (!date) return
    // date from react-day-picker is local midnight; read it as local to get the picked calendar day
    const y = date.getFullYear()
    const m = String(date.getMonth() + 1).padStart(2, '0')
    const d = String(date.getDate()).padStart(2, '0')
    navigate(`${y}-${m}-${d}`)
    setCalOpen(false)
  }

  // For the Calendar selected prop: parse as local midnight so the picker highlights the right day
  const [y, mo, d] = selectedDate.split('-').map(Number)
  const calSelected = new Date(y, mo - 1, d)
  const calDisabledAfter = new Date()
  calDisabledAfter.setHours(23, 59, 59, 999)

  return (
    <div className="flex items-center gap-0.5">
      <Button
        variant="ghost"
        size="icon"
        className="h-8 w-8 text-muted-foreground"
        onClick={() => navigate(shiftDay(selectedDate, -1))}
        aria-label="Previous day"
      >
        <ChevronLeft className="size-4" />
      </Button>

      <Popover open={calOpen} onOpenChange={setCalOpen}>
        <PopoverTrigger asChild>
          <Button variant="ghost" className="h-8 px-2 gap-1.5 text-sm font-medium">
            <CalendarIcon className="size-3.5 text-muted-foreground" />
            {formatLabel(selectedDate)}
          </Button>
        </PopoverTrigger>
        <PopoverContent className="w-auto p-0" align="center">
          <Calendar
            mode="single"
            selected={calSelected}
            onSelect={handleCalSelect}
            disabled={(date) => date > calDisabledAfter}
            initialFocus
          />
        </PopoverContent>
      </Popover>

      <Button
        variant="ghost"
        size="icon"
        className="h-8 w-8 text-muted-foreground"
        onClick={() => navigate(shiftDay(selectedDate, 1))}
        disabled={isToday}
        aria-label="Next day"
      >
        <ChevronRight className="size-4" />
      </Button>
    </div>
  )
}
