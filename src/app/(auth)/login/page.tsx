'use client'

import { useState, useEffect, useRef } from 'react'
import { useRouter } from 'next/navigation'
import { createClient } from '@/lib/supabase/client'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'

const AMBER = 'oklch(0.78 0.15 75)'

export default function LoginPage() {
  const router = useRouter()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [resetSent, setResetSent] = useState(false)
  const [signupSent, setSignupSent] = useState(false)
  const [mode, setMode] = useState<'login' | 'reset' | 'signup'>('login')
  const [cooldown, setCooldown] = useState(0)
  const cooldownRef = useRef<ReturnType<typeof setInterval> | null>(null)

  useEffect(() => {
    return () => { if (cooldownRef.current) clearInterval(cooldownRef.current) }
  }, [])

  function switchMode(next: 'login' | 'reset' | 'signup') {
    setMode(next)
    setError(null)
    setConfirm('')
  }

  async function handleSignIn(e: React.FormEvent) {
    e.preventDefault()
    setLoading(true)
    setError(null)

    const supabase = createClient()
    const { error } = await supabase.auth.signInWithPassword({ email, password })

    if (error) {
      setError(
        error.message === 'Invalid login credentials'
          ? 'Wrong email or password.'
          : error.message,
      )
    } else {
      router.push('/')
      router.refresh()
    }
    setLoading(false)
  }

  async function handleSignUp(e: React.FormEvent) {
    e.preventDefault()
    if (password.length < 8) {
      setError('Password must be at least 8 characters.')
      return
    }
    if (password !== confirm) {
      setError('Passwords do not match.')
      return
    }
    setLoading(true)
    setError(null)

    const supabase = createClient()
    const { error } = await supabase.auth.signUp({
      email,
      password,
      options: {
        emailRedirectTo: `${window.location.origin}/auth/callback`,
      },
    })

    if (error) {
      setError(error.message)
    } else {
      setSignupSent(true)
    }
    setLoading(false)
  }

  async function handleResetPassword(e: React.FormEvent) {
    e.preventDefault()
    if (!email) {
      setError('Enter your email address first.')
      return
    }
    setLoading(true)
    setError(null)

    const supabase = createClient()
    const { error } = await supabase.auth.resetPasswordForEmail(email, {
      redirectTo: `${window.location.origin}/auth/callback?next=/auth/update-password`,
    })

    if (error) {
      setError(error.message)
    } else {
      setResetSent(true)
      setCooldown(60)
      cooldownRef.current = setInterval(() => {
        setCooldown((s) => {
          if (s <= 1) { clearInterval(cooldownRef.current!); return 0 }
          return s - 1
        })
      }, 1000)
    }
    setLoading(false)
  }

  const cardTitle = mode === 'login' ? 'Sign in' : mode === 'signup' ? 'Create account' : 'Reset password'

  return (
    <div className="min-h-screen flex items-center justify-center bg-background p-4">
      <div className="w-full max-w-sm space-y-8">
        <div className="text-center">
          <h1
            className="text-5xl font-mono font-bold tracking-tight"
            style={{ color: AMBER }}
          >
            CalSnap
          </h1>
          <p className="text-muted-foreground mt-2 text-sm tracking-wide uppercase">
            Personal calorie tracker
          </p>
        </div>

        <Card className="border-border/50">
          <CardHeader className="pb-4">
            <CardTitle className="text-lg">{cardTitle}</CardTitle>
          </CardHeader>
          <CardContent>
            {signupSent ? (
              <div className="text-center py-6 space-y-2">
                <p className="text-foreground font-medium">Check your email</p>
                <p className="text-muted-foreground text-sm">
                  We sent a confirmation link to{' '}
                  <span className="font-mono text-foreground">{email}</span>.
                  Click it to activate your account.
                </p>
                <button
                  className="text-xs text-muted-foreground underline underline-offset-2 mt-4"
                  onClick={() => { setSignupSent(false); switchMode('login') }}
                >
                  Back to sign in
                </button>
              </div>
            ) : resetSent ? (
              <div className="text-center py-6 space-y-2">
                <p className="text-foreground font-medium">Check your email</p>
                <p className="text-muted-foreground text-sm">
                  We sent a reset link to{' '}
                  <span className="font-mono text-foreground">{email}</span>.
                  Click it to set a new password.
                </p>
                <button
                  className="text-xs text-muted-foreground underline underline-offset-2 mt-4"
                  onClick={() => { setResetSent(false); switchMode('login') }}
                >
                  Back to sign in
                </button>
              </div>
            ) : mode === 'login' ? (
              <form onSubmit={handleSignIn} className="space-y-4">
                <div className="space-y-2">
                  <Label htmlFor="email">Email</Label>
                  <Input
                    id="email"
                    type="email"
                    placeholder="you@example.com"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    required
                    autoFocus
                    autoComplete="email"
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="password">Password</Label>
                  <Input
                    id="password"
                    type="password"
                    placeholder="••••••••"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    required
                    autoComplete="current-password"
                  />
                </div>
                {error && <p className="text-destructive text-sm">{error}</p>}
                <Button
                  type="submit"
                  className="w-full"
                  disabled={loading}
                  size="lg"
                  style={{ backgroundColor: AMBER, color: '#111' }}
                >
                  {loading ? 'Signing in…' : 'Sign in'}
                </Button>
                <div className="flex justify-between pt-1">
                  <button
                    type="button"
                    className="text-xs text-muted-foreground hover:text-foreground transition-colors"
                    onClick={() => switchMode('signup')}
                  >
                    Create account
                  </button>
                  <button
                    type="button"
                    className="text-xs text-muted-foreground hover:text-foreground transition-colors"
                    onClick={() => switchMode('reset')}
                  >
                    Forgot password?
                  </button>
                </div>
              </form>
            ) : mode === 'signup' ? (
              <form onSubmit={handleSignUp} className="space-y-4">
                <div className="space-y-2">
                  <Label htmlFor="signup-email">Email</Label>
                  <Input
                    id="signup-email"
                    type="email"
                    placeholder="you@example.com"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    required
                    autoFocus
                    autoComplete="email"
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="signup-password">Password</Label>
                  <Input
                    id="signup-password"
                    type="password"
                    placeholder="At least 8 characters"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    required
                    autoComplete="new-password"
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="signup-confirm">Confirm password</Label>
                  <Input
                    id="signup-confirm"
                    type="password"
                    placeholder="Same password again"
                    value={confirm}
                    onChange={(e) => setConfirm(e.target.value)}
                    required
                    autoComplete="new-password"
                  />
                </div>
                {error && <p className="text-destructive text-sm">{error}</p>}
                <Button
                  type="submit"
                  className="w-full"
                  disabled={loading}
                  size="lg"
                  style={{ backgroundColor: AMBER, color: '#111' }}
                >
                  {loading ? 'Creating account…' : 'Create account'}
                </Button>
                <button
                  type="button"
                  className="w-full text-xs text-muted-foreground hover:text-foreground transition-colors pt-1"
                  onClick={() => switchMode('login')}
                >
                  Already have an account? Sign in
                </button>
              </form>
            ) : (
              <form onSubmit={handleResetPassword} className="space-y-4">
                <p className="text-sm text-muted-foreground">
                  Enter your email and we&apos;ll send a link to set a new password.
                </p>
                <div className="space-y-2">
                  <Label htmlFor="reset-email">Email</Label>
                  <Input
                    id="reset-email"
                    type="email"
                    placeholder="you@example.com"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    required
                    autoFocus
                    autoComplete="email"
                  />
                </div>
                {error && <p className="text-destructive text-sm">{error}</p>}
                <Button type="submit" className="w-full" disabled={loading || cooldown > 0} size="lg">
                  {loading ? 'Sending…' : cooldown > 0 ? `Resend in ${cooldown}s` : 'Send reset link'}
                </Button>
                <button
                  type="button"
                  className="w-full text-xs text-muted-foreground hover:text-foreground transition-colors pt-1"
                  onClick={() => switchMode('login')}
                >
                  Back to sign in
                </button>
              </form>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  )
}
