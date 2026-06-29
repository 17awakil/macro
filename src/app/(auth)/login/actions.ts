'use server'

import { createClient } from '@/lib/supabase/server'

/**
 * Sign in on the server so Supabase's session cookies are written via HTTP
 * Set-Cookie response headers rather than document.cookie. JS-written cookies
 * are capped to ~7 days by Safari/iOS ITP (and purged aggressively for
 * installed PWAs), which is what forces the repeated re-logins on mobile.
 * Server-set cookies are exempt from that cap.
 */
export async function signInWithPassword(
  email: string,
  password: string,
): Promise<{ error: string | null }> {
  const supabase = await createClient()
  const { error } = await supabase.auth.signInWithPassword({ email, password })
  return { error: error?.message ?? null }
}
