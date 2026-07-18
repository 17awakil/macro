// Shared cookie options for Supabase auth cookies.
//
// Why this exists: on an installed iOS home-screen PWA the session was being
// dropped on every launch. The @supabase/ssr default already uses a 400-day
// Max-Age (so these aren't session cookies), but iOS/WebKit retains first-party
// auth cookies far more reliably when they are explicitly `Secure`. Setting the
// options explicitly also documents intent in one place.
//
// - secure: production only — left off in dev so testing the PWA over plain
//   http on the local network (see allowedDevOrigins in next.config) still works.
// - Written server-side (sign-in action + proxy), which also exempts them from
//   Safari's 7-day cap on script-written cookies.
export const AUTH_COOKIE_OPTIONS = {
  path: '/',
  sameSite: 'lax' as const,
  secure: process.env.NODE_ENV === 'production',
  maxAge: 400 * 24 * 60 * 60, // 400 days (matches the library default, made explicit)
}
