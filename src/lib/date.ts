import { cookies } from 'next/headers'

// Returns YYYY-MM-DD for "today" in the given IANA timezone (e.g. "America/Montreal").
// en-CA locale formats as YYYY-MM-DD. Works in both Node (server) and browser.
export function todayInTimeZone(tz?: string | null): string {
  try {
    return new Date().toLocaleDateString('en-CA', tz ? { timeZone: tz } : undefined)
  } catch {
    // Invalid tz string — fall back to the server's local date
    return new Date().toLocaleDateString('en-CA')
  }
}

// Server-side: read the user's IANA timezone from the `tz` cookie (set by the client).
export async function getUserTimeZone(): Promise<string | null> {
  return (await cookies()).get('tz')?.value ?? null
}

// Server-side: resolve the user's "today" from the `tz` cookie set by the client.
// Falls back to UTC if the cookie isn't present yet (only on the very first visit).
export async function resolveToday(): Promise<string> {
  const tz = await getUserTimeZone()
  if (tz) return todayInTimeZone(tz)
  return new Date().toISOString().slice(0, 10)
}

// Offset (ms) of a timezone at a given instant: (wall-clock-as-UTC) - (actual UTC).
function tzOffsetMs(date: Date, tz: string): number {
  const dtf = new Intl.DateTimeFormat('en-US', {
    timeZone: tz,
    hour12: false,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  })
  const parts: Record<string, number> = {}
  for (const p of dtf.formatToParts(date)) {
    if (p.type !== 'literal') parts[p.type] = Number(p.value)
  }
  const asUTC = Date.UTC(
    parts.year,
    parts.month - 1,
    parts.day,
    parts.hour === 24 ? 0 : parts.hour,
    parts.minute,
    parts.second,
  )
  return asUTC - date.getTime()
}

// Returns the [start, end) UTC ISO bounds for a local calendar day (YYYY-MM-DD) in tz.
// If tz is null, falls back to a plain UTC day window.
export function localDayRangeUTC(dayStr: string, tz: string | null): { startISO: string; endISO: string } {
  if (!tz) {
    const start = new Date(dayStr + 'T00:00:00.000Z')
    const end = new Date(start)
    end.setUTCDate(end.getUTCDate() + 1)
    return { startISO: start.toISOString(), endISO: end.toISOString() }
  }
  // Local midnight expressed as if it were UTC, then shifted by the zone offset.
  const naiveMidnight = new Date(dayStr + 'T00:00:00.000Z')
  const offset = tzOffsetMs(naiveMidnight, tz)
  const start = new Date(naiveMidnight.getTime() - offset)
  const end = new Date(start)
  end.setUTCDate(end.getUTCDate() + 1)
  return { startISO: start.toISOString(), endISO: end.toISOString() }
}
