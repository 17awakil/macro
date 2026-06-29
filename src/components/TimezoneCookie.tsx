'use client'

import { useEffect } from 'react'

// Writes the browser's IANA timezone to a cookie so the server can compute
// "today" in the user's local time on the first render (no client-side correction flash).
export function TimezoneCookie() {
  useEffect(() => {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone
    if (!tz) return
    const existing = document.cookie.split('; ').find((c) => c.startsWith('tz='))
    if (existing === `tz=${tz}`) return
    document.cookie = `tz=${tz}; path=/; max-age=31536000; samesite=lax`
  }, [])

  return null
}
