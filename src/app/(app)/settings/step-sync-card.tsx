'use client'

import { useState } from 'react'
import { Copy, Check, RefreshCw, Smartphone, ChevronDown } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { toast } from 'sonner'
import { regenerateIngestToken } from '@/app/actions/profile'

export function StepSyncCard({ token: initialToken, url }: { token: string; url: string }) {
  const [token, setToken] = useState(initialToken)
  const [regenerating, setRegenerating] = useState(false)
  const [revealed, setRevealed] = useState(false)
  const [copied, setCopied] = useState<'url' | 'token' | null>(null)
  const [showSetup, setShowSetup] = useState(false)

  async function copy(value: string, which: 'url' | 'token') {
    try {
      await navigator.clipboard.writeText(value)
      setCopied(which)
      setTimeout(() => setCopied(null), 1500)
    } catch {
      toast.error('Could not copy')
    }
  }

  async function handleRegenerate() {
    if (
      !confirm(
        'Generate a new token? Your existing Shortcut will stop working until you update it with the new token.',
      )
    ) {
      return
    }
    setRegenerating(true)
    try {
      const next = await regenerateIngestToken()
      setToken(next)
      setRevealed(true)
      toast.success('New token generated')
    } catch (err) {
      toast.error('Failed to regenerate', { description: String(err) })
    }
    setRegenerating(false)
  }

  const maskedToken = revealed ? token : `${token.slice(0, 8)}••••••••••••••••••••••••`

  return (
    <section className="rounded-xl border border-border/50 bg-card p-4 space-y-4">
      <div className="flex items-start gap-3">
        <div className="rounded-full bg-muted w-9 h-9 flex items-center justify-center shrink-0">
          <Smartphone className="size-4 text-muted-foreground" />
        </div>
        <div>
          <h2 className="font-medium text-sm">iPhone activity sync</h2>
          <p className="text-xs text-muted-foreground mt-0.5">
            Use an Apple Shortcut to post your steps, distance, and flights climbed
            automatically.
          </p>
        </div>
      </div>

      {/* Endpoint URL */}
      <div className="space-y-1.5">
        <label className="text-xs font-medium text-muted-foreground">Endpoint URL</label>
        <div className="flex items-center gap-2">
          <code className="flex-1 min-w-0 truncate rounded-md border border-border bg-background px-2.5 py-2 text-xs font-mono">
            {url}
          </code>
          <Button variant="outline" size="icon" className="shrink-0 h-9 w-9" onClick={() => copy(url, 'url')}>
            {copied === 'url' ? <Check className="size-4 text-green-500" /> : <Copy className="size-4" />}
          </Button>
        </div>
      </div>

      {/* Token */}
      <div className="space-y-1.5">
        <label className="text-xs font-medium text-muted-foreground">Your token</label>
        <div className="flex items-center gap-2">
          <code
            className="flex-1 min-w-0 truncate rounded-md border border-border bg-background px-2.5 py-2 text-xs font-mono cursor-pointer"
            onClick={() => setRevealed((v) => !v)}
            title={revealed ? 'Tap to hide' : 'Tap to reveal'}
          >
            {maskedToken}
          </code>
          <Button variant="outline" size="icon" className="shrink-0 h-9 w-9" onClick={() => copy(token, 'token')}>
            {copied === 'token' ? <Check className="size-4 text-green-500" /> : <Copy className="size-4" />}
          </Button>
        </div>
        <p className="text-[11px] text-muted-foreground/70">
          Treat this like a password — anyone with it can write activity to your account.
        </p>
      </div>

      <p className="text-[11px] text-muted-foreground/70 leading-relaxed">
        Send <span className="font-mono">distance_km</span> and{' '}
        <span className="font-mono">flights</span> alongside{' '}
        <span className="font-mono">steps</span> if you can. Step count alone can&rsquo;t tell a run
        from a walk — a 6&nbsp;km run covers more ground in fewer steps than a 6&nbsp;km stroll — so
        without distance the day is costed as if you walked all of it.
      </p>

      <button
        type="button"
        onClick={() => setShowSetup((v) => !v)}
        className="flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground transition-colors"
      >
        <ChevronDown className={`size-3.5 transition-transform ${showSetup ? 'rotate-180' : ''}`} />
        How to set up the Shortcut
      </button>

      {showSetup && (
        <ol className="text-xs text-muted-foreground space-y-2 list-decimal pl-4 leading-relaxed">
          <li>Open the <span className="text-foreground">Shortcuts</span> app → <span className="text-foreground">Automation</span> tab → <span className="text-foreground">+</span> → <span className="text-foreground">Create Personal Automation</span>.</li>
          <li>Pick <span className="text-foreground">Time of Day</span>, set it to ~11:00 PM, <span className="text-foreground">Daily</span>, and turn off &ldquo;Ask Before Running&rdquo;.</li>
          <li>Add a <span className="text-foreground">Find Health Samples</span> action. Set Sample type <span className="text-foreground">Steps</span>, <span className="text-foreground">Statistic: Sum</span>, date range <span className="text-foreground">Today</span>. Directly below it add <span className="text-foreground">Set Variable</span> → name it <span className="font-mono text-foreground">Steps</span>.</li>
          <li>Repeat that pair twice more — the three actions look identical in the variable picker, so naming each result is what keeps them apart:
            <ul className="list-disc pl-4 mt-1 space-y-0.5">
              <li><span className="text-foreground">Walking + Running Distance</span> → variable <span className="font-mono text-foreground">Distance</span></li>
              <li><span className="text-foreground">Flights Climbed</span> → variable <span className="font-mono text-foreground">Flights</span></li>
            </ul>
          </li>
          <li>After the Distance action, add <span className="text-foreground">Convert Measurement</span> → to <span className="text-foreground">Kilometers</span>, then set the <span className="font-mono text-foreground">Distance</span> variable from <em>that</em> result. Without it the number follows your Health units, and miles sent as km overstate every run by 60%.</li>
          <li>Add action <span className="text-foreground">Get Contents of URL</span> with:
            <ul className="list-disc pl-4 mt-1 space-y-0.5">
              <li>URL: the endpoint above</li>
              <li>Method: <span className="text-foreground">POST</span></li>
              <li>Headers: <span className="font-mono text-foreground">Authorization</span> = <span className="font-mono text-foreground">Bearer {revealed ? token : 'YOUR_TOKEN'}</span></li>
              <li>Request Body: <span className="text-foreground">JSON</span>, three <span className="text-foreground">Number</span> fields — <span className="font-mono text-foreground">steps</span> = <span className="font-mono text-foreground">Steps</span>, <span className="font-mono text-foreground">distance_km</span> = <span className="font-mono text-foreground">Distance</span>, <span className="font-mono text-foreground">flights</span> = <span className="font-mono text-foreground">Flights</span></li>
            </ul>
          </li>
          <li>Run it once to authorize Health access. Your activity will appear in Activity for that day.</li>
        </ol>
      )}

      <div className="pt-1">
        <Button variant="ghost" size="sm" onClick={handleRegenerate} disabled={regenerating} className="text-xs text-muted-foreground">
          <RefreshCw className={`size-3.5 mr-1.5 ${regenerating ? 'animate-spin' : ''}`} />
          {regenerating ? 'Generating…' : 'Generate new token'}
        </Button>
      </div>
    </section>
  )
}
