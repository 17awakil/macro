import { createClient } from '@supabase/supabase-js'

// Service-role client that bypasses RLS. SERVER-ONLY — never import into a
// client component or expose the key. Used for token-authenticated endpoints
// (e.g. /api/ingest-steps) where there is no Supabase user session.
export function createAdminClient() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { persistSession: false, autoRefreshToken: false } },
  )
}
