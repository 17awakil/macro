'use client'

import { useState, useEffect, useRef } from 'react'
import { Mic, MicOff } from 'lucide-react'
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { addActivityLog, updateActivityLog, deleteActivityLog } from '@/app/actions/activity-log'
import { toast } from 'sonner'
import {
  MET_VALUES,
  ACTIVITY_LABELS,
  calculateActivityCalories,
  estimateAmbulationCalories,
  calculatePaceCalories,
  formatPace,
  supportsPace,
} from '@/lib/calc/activity'
import type { ActivityPreset, ActivityLog } from '@/lib/types'
import type { ClaudeActivityResponse } from '@/lib/anthropic/prompts'

const INTENSITY_OPTIONS = [
  { value: 'low', label: 'Low' },
  { value: 'moderate', label: 'Moderate' },
  { value: 'high', label: 'High' },
  { value: 'very_high', label: 'Very high' },
]

const ACTIVITY_TYPE_OPTIONS = [
  ...Object.keys(MET_VALUES).map((key) => ({ value: key, label: ACTIVITY_LABELS[key] })),
  { value: 'steps', label: 'Steps' },
  { value: 'custom', label: 'Custom (manual calories)' },
]

const CONFIDENCE_STYLE: Record<string, string> = {
  high: 'bg-green-500/20 text-green-400 border-green-500/30',
  medium: 'bg-yellow-500/20 text-yellow-400 border-yellow-500/30',
  low: 'bg-red-500/20 text-red-400 border-red-500/30',
}

interface Form {
  activity_type: string
  duration_min: string
  distance_km: string
  steps: string
  flights: string
  intensity: string
  calories_burned: string
  note: string
}

const EMPTY: Form = {
  activity_type: 'lifting_heavy',
  duration_min: '60',
  distance_km: '',
  steps: '',
  flights: '',
  intensity: 'high',
  calories_burned: '',
  note: '',
}

export function ActivityLogSheet({
  isOpen,
  onOpenChange,
  preset,
  editActivity,
  weightKg,
  logDate,
}: {
  isOpen: boolean
  onOpenChange: (open: boolean) => void
  preset?: ActivityPreset | null
  editActivity?: ActivityLog | null
  weightKg: number | null
  logDate?: string
}) {
  const [form, setForm] = useState<Form>(EMPTY)
  const [saving, setSaving] = useState(false)
  const [caloriesManual, setCaloriesManual] = useState(false)

  // AI tab state
  const [textInput, setTextInput] = useState('')
  const [analyzing, setAnalyzing] = useState(false)
  const [aiResult, setAiResult] = useState<ClaudeActivityResponse | null>(null)
  const [aiError, setAiError] = useState<string | null>(null)
  const [aiForm, setAiForm] = useState({ calories: '', note: '' })
  const textAreaRef = useRef<HTMLTextAreaElement>(null)
  const [isRecording, setIsRecording] = useState(false)
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const recognitionRef = useRef<any>(null)

  const isSteps = form.activity_type === 'steps'
  const isCustom = form.activity_type === 'custom'
  const isPace = supportsPace(form.activity_type)

  function autoCalc(f: Form): number {
    if (!weightKg) return 0
    if (f.activity_type === 'steps') {
      // Distance and flights are what actually set the cost; steps alone can't
      // tell a run from a walk. Both are optional — without distance this falls
      // back to costing the day as walking.
      return estimateAmbulationCalories({
        steps: parseInt(f.steps, 10),
        distanceKm: parseFloat(f.distance_km),
        flights: parseInt(f.flights, 10),
        weightKg,
      }).calories
    }
    if (f.activity_type === 'custom') return 0
    const dur = parseFloat(f.duration_min)
    // Pace-aware estimate when distance is supplied (running/walking)
    if (supportsPace(f.activity_type)) {
      const dist = parseFloat(f.distance_km)
      const paceCal = calculatePaceCalories(f.activity_type, dist, dur, weightKg)
      if (paceCal !== null) return paceCal
    }
    const met = MET_VALUES[f.activity_type]
    if (!met || isNaN(dur) || dur <= 0) return 0
    return calculateActivityCalories(met, weightKg, dur)
  }

  useEffect(() => {
    if (!isOpen) return

    if (editActivity) {
      // Prefill from the existing log; keep its stored calories as-is.
      setForm({
        activity_type: editActivity.activity_type,
        duration_min: editActivity.duration_min?.toString() ?? '',
        distance_km: editActivity.distance_km?.toString() ?? '',
        steps: editActivity.steps?.toString() ?? '',
        flights: editActivity.flights?.toString() ?? '',
        intensity: editActivity.intensity ?? 'moderate',
        calories_burned: String(Math.round(Number(editActivity.calories_burned))),
        note: editActivity.note ?? '',
      })
      // Treat the stored value as manual so editing a field doesn't silently
      // overwrite it; the user can still retype to recalculate.
      setCaloriesManual(true)
    } else if (preset) {
      const base: Form = {
        activity_type: preset.activity_type,
        duration_min: preset.default_duration_min?.toString() ?? '60',
        distance_km: '',
        steps: '',
        flights: '',
        intensity: preset.default_intensity ?? 'moderate',
        calories_burned: '',
        note: '',
      }
      const calc = autoCalc(base)
      setForm({ ...base, calories_burned: calc > 0 ? String(calc) : '' })
      setCaloriesManual(false)
    } else {
      setForm(EMPTY)
      setCaloriesManual(false)
    }
    // Reset AI state
    setTextInput('')
    setAnalyzing(false)
    setAiResult(null)
    setAiError(null)
    setAiForm({ calories: '', note: '' })
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, preset, editActivity])

  // Stop recording when the sheet closes
  useEffect(() => {
    if (!isOpen && isRecording) {
      recognitionRef.current?.stop()
      setIsRecording(false)
    }
  }, [isOpen, isRecording])

  function toggleDictation() {
    if (isRecording) {
      recognitionRef.current?.stop()
      setIsRecording(false)
      return
    }

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const SpeechRecognitionAPI = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition
    if (!SpeechRecognitionAPI) {
      toast.error('Voice dictation is not supported on this browser')
      return
    }

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const recognition: any = new SpeechRecognitionAPI()
    recognition.lang = navigator.language || 'en-US'
    recognition.continuous = false // iOS Safari doesn't support continuous mode
    recognition.interimResults = false

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    recognition.onresult = (event: any) => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const transcript = Array.from(event.results as any[])
        .slice(event.resultIndex)
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        .filter((r: any) => r.isFinal)
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        .map((r: any) => r[0].transcript)
        .join(' ')
        .trim()
      if (transcript) {
        setTextInput((prev) => (prev ? `${prev} ${transcript}` : transcript))
      }
    }

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    recognition.onerror = (event: any) => {
      setIsRecording(false)
      if (event.error !== 'no-speech') {
        toast.error(`Mic error: ${event.error}`)
      }
    }

    recognition.onend = () => setIsRecording(false)

    recognitionRef.current = recognition
    recognition.start()
    setIsRecording(true)
  }

  function set<K extends keyof Form>(field: K, value: string) {
    setForm((prev) => {
      const next = { ...prev, [field]: value }
      if (!caloriesManual && field !== 'calories_burned' && field !== 'note' && field !== 'intensity') {
        const calc = autoCalc(next)
        if (calc > 0) next.calories_burned = String(calc)
      }
      return next
    })
  }

  function handleCaloriesChange(value: string) {
    setCaloriesManual(true)
    setForm((prev) => ({ ...prev, calories_burned: value }))
  }

  // Same computation autoCalc runs, kept around so the hint can explain how the
  // day was costed rather than just showing a number.
  const ambulation =
    isSteps && weightKg
      ? estimateAmbulationCalories({
          steps: parseInt(form.steps, 10),
          distanceKm: parseFloat(form.distance_km),
          flights: parseInt(form.flights, 10),
          weightKg,
        })
      : null

  const calories = Math.round(parseFloat(form.calories_burned) || 0)
  const canSave = calories > 0
  const pace = isPace
    ? formatPace(parseFloat(form.distance_km), parseFloat(form.duration_min))
    : null

  async function handleSave() {
    if (!canSave) return
    setSaving(true)
    const payload = {
      activity_type: form.activity_type,
      duration_min: !isSteps && !isCustom && form.duration_min ? parseInt(form.duration_min) : null,
      distance_km: (isPace || isSteps) && form.distance_km ? parseFloat(form.distance_km) : null,
      steps: isSteps && form.steps ? parseInt(form.steps) : null,
      flights: isSteps && form.flights ? parseInt(form.flights) : null,
      calories_burned: calories,
      intensity: (!isSteps && form.intensity) ? (form.intensity as 'low' | 'moderate' | 'high' | 'very_high') : null,
      note: form.note.trim() || null,
    }
    const label = preset?.label ?? ACTIVITY_LABELS[form.activity_type] ?? form.activity_type
    try {
      if (editActivity) {
        await updateActivityLog(editActivity.id, payload)
        toast.success(`Updated — ${label} · ${calories} kcal`)
      } else {
        const log = await addActivityLog({ ...payload, logged_at: logDate })
        toast.success(`${label} — ${calories} kcal burned`, {
          duration: 5000,
          action: { label: 'Undo', onClick: () => deleteActivityLog(log.id) },
        })
      }
      onOpenChange(false)
    } catch (err) {
      toast.error('Failed to save', { description: String(err) })
    }
    setSaving(false)
  }

  async function handleAnalyze() {
    if (!textInput.trim()) return
    setAnalyzing(true)
    setAiResult(null)
    setAiError(null)

    try {
      const res = await fetch('/api/analyze-activity', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ description: textInput.trim(), weightKg }),
      })
      const data = await res.json()

      if (!res.ok) {
        setAiError(data.error ?? 'Analysis failed')
      } else {
        const result = data as ClaudeActivityResponse
        setAiResult(result)
        setAiForm({
          calories: String(Math.round(result.calories_burned)),
          note: textInput.trim(),
        })
      }
    } catch {
      setAiError('Network error. Check your connection and try again.')
    }
    setAnalyzing(false)
  }

  async function handleSaveAi() {
    if (!aiResult) return
    const cals = Math.round(parseFloat(aiForm.calories) || 0)
    if (cals <= 0) return
    setSaving(true)
    try {
      const log = await addActivityLog({
        activity_type: aiResult.activity_type,
        duration_min: aiResult.activity_type !== 'steps' ? aiResult.duration_min ?? null : null,
        distance_km: aiResult.distance_km ?? null,
        steps: aiResult.activity_type === 'steps' ? aiResult.steps ?? null : null,
        calories_burned: cals,
        intensity: aiResult.activity_type !== 'steps' ? aiResult.intensity ?? null : null,
        note: aiForm.note.trim() || null,
        logged_at: logDate,
      })
      const label = ACTIVITY_LABELS[aiResult.activity_type] ?? aiResult.summary ?? aiResult.activity_type
      toast.success(`${label} — ${cals} kcal burned`, {
        duration: 5000,
        action: { label: 'Undo', onClick: () => deleteActivityLog(log.id) },
      })
      onOpenChange(false)
    } catch (err) {
      toast.error('Failed to save', { description: String(err) })
    }
    setSaving(false)
  }

  function handleDiscardAi() {
    setAiResult(null)
    setAiError(null)
    setTextInput('')
    setTimeout(() => textAreaRef.current?.focus(), 50)
  }

  const title = editActivity ? 'Edit activity' : preset?.label ?? 'Log activity'

  const aiTab = (
    <>
      {!aiResult && (
        <div className="space-y-4">
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <Label htmlFor="ai-activity-input">What did you do?</Label>
              <button
                type="button"
                onClick={toggleDictation}
                className={[
                  'flex items-center gap-1 text-xs px-2 py-1 rounded-md transition-colors',
                  isRecording
                    ? 'text-red-400 bg-red-500/10'
                    : 'text-muted-foreground hover:text-foreground hover:bg-muted',
                ].join(' ')}
              >
                {isRecording ? (
                  <>
                    <MicOff className="w-3.5 h-3.5" />
                    Stop
                  </>
                ) : (
                  <>
                    <Mic className="w-3.5 h-3.5" />
                    Dictate
                  </>
                )}
              </button>
            </div>
            <textarea
              ref={textAreaRef}
              id="ai-activity-input"
              className={[
                'w-full min-h-[120px] rounded-md border bg-background px-3 py-2 text-sm ring-offset-background placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 resize-none transition-colors',
                isRecording ? 'border-red-500/50' : 'border-input',
              ].join(' ')}
              placeholder={isRecording ? 'Listening…' : 'e.g. played competitive soccer for about 90 minutes, then a 20 min cooldown walk'}
              value={textInput}
              onChange={(e) => setTextInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) handleAnalyze()
              }}
            />
            <p className="text-xs text-muted-foreground">
              {isRecording ? 'Speak now — tap Stop when done' : '⌘↵ to analyze'}
            </p>
          </div>

          {aiError && (
            <div className="rounded-md border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-400">
              {aiError}
            </div>
          )}

          <Button
            className="w-full"
            size="lg"
            onClick={handleAnalyze}
            disabled={analyzing || !textInput.trim()}
          >
            {analyzing ? (
              <span className="flex items-center gap-2">
                <span className="h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent" />
                Analyzing…
              </span>
            ) : (
              'Analyze'
            )}
          </Button>
        </div>
      )}

      {aiResult && (
        <div className="space-y-4">
          <div className="flex items-center gap-2 flex-wrap">
            <Badge variant="outline" className={CONFIDENCE_STYLE[aiResult.confidence]}>
              {aiResult.confidence} confidence
            </Badge>
            {aiResult.notes && (
              <p className="text-xs text-muted-foreground">{aiResult.notes}</p>
            )}
          </div>

          {/* Detected activity summary */}
          <div className="rounded-md border border-border bg-muted/30 px-3 py-2.5 text-sm">
            <p className="font-medium">
              {ACTIVITY_LABELS[aiResult.activity_type] ?? aiResult.summary}
            </p>
            {(() => {
              const meta: string[] = []
              if (aiResult.duration_min) meta.push(`${aiResult.duration_min} min`)
              if (aiResult.distance_km) meta.push(`${aiResult.distance_km} km`)
              if (aiResult.steps) meta.push(`${aiResult.steps.toLocaleString()} steps`)
              if (aiResult.activity_type !== 'steps' && aiResult.intensity)
                meta.push(aiResult.intensity.replace('_', ' '))
              return meta.length > 0 ? (
                <p className="text-xs text-muted-foreground mt-0.5">{meta.join(' · ')}</p>
              ) : null
            })()}
          </div>

          <div className="space-y-3">
            <p className="text-xs font-medium text-muted-foreground uppercase tracking-wide">
              Adjust before saving
            </p>

            <div className="space-y-2">
              <Label htmlFor="ai-act-calories">Calories burned (kcal)</Label>
              <Input
                id="ai-act-calories"
                type="number"
                inputMode="numeric"
                min="0"
                step="1"
                value={aiForm.calories}
                onChange={(e) => setAiForm((prev) => ({ ...prev, calories: e.target.value }))}
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="ai-act-note">Note (optional)</Label>
              <Input
                id="ai-act-note"
                placeholder="e.g. felt strong today"
                value={aiForm.note}
                onChange={(e) => setAiForm((prev) => ({ ...prev, note: e.target.value }))}
              />
            </div>
          </div>

          <div className="space-y-2 pt-2">
            <Button
              className="w-full"
              size="lg"
              onClick={handleSaveAi}
              disabled={saving || !aiForm.calories || parseFloat(aiForm.calories) <= 0}
            >
              {saving ? 'Saving…' : `Log ${Math.round(parseFloat(aiForm.calories) || 0)} kcal burned`}
            </Button>
            <Button variant="ghost" className="w-full" onClick={handleDiscardAi} disabled={saving}>
              Discard
            </Button>
          </div>
        </div>
      )}
    </>
  )

  const manualForm = (
    <>
      {/* Activity type — only shown for custom (non-preset) */}
      {!preset && (
        <div className="space-y-2">
          <Label>Activity type</Label>
          <Select
            value={form.activity_type}
            onValueChange={(v) => {
              setCaloriesManual(false)
              set('activity_type', v)
            }}
          >
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {ACTIVITY_TYPE_OPTIONS.map((opt) => (
                <SelectItem key={opt.value} value={opt.value}>
                  {opt.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      )}

      {/* Steps input */}
      {isSteps ? (
        <div className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="act-steps">Steps</Label>
            <Input
              id="act-steps"
              type="number"
              inputMode="numeric"
              min="0"
              step="100"
              placeholder="e.g. 10000"
              value={form.steps}
              onChange={(e) => set('steps', e.target.value)}
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-2">
              <Label htmlFor="act-steps-distance">
                Distance (km) <span className="text-muted-foreground font-normal">(optional)</span>
              </Label>
              <Input
                id="act-steps-distance"
                type="number"
                inputMode="decimal"
                min="0"
                step="0.1"
                placeholder="e.g. 8.4"
                value={form.distance_km}
                onChange={(e) => set('distance_km', e.target.value)}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="act-flights">
                Flights <span className="text-muted-foreground font-normal">(optional)</span>
              </Label>
              <Input
                id="act-flights"
                type="number"
                inputMode="numeric"
                min="0"
                step="1"
                placeholder="e.g. 12"
                value={form.flights}
                onChange={(e) => set('flights', e.target.value)}
              />
            </div>
          </div>
          <p className="text-xs text-muted-foreground">
            {ambulation && ambulation.activeDistanceKm > 0 ? (
              <>
                {ambulation.activeDistanceKm} km credited
                {ambulation.stepsPerKm
                  ? ` at ${ambulation.stepsPerKm} steps/km — costed as ${
                      ambulation.runBlend > 0.66
                        ? 'running'
                        : ambulation.runBlend > 0.33
                          ? 'a run/walk mix'
                          : 'walking'
                    }`
                  : ''}
                {ambulation.flightCalories > 0 ? `, +${ambulation.flightCalories} kcal of stairs` : ''}
                {ambulation.distanceEstimated ? '. Add distance for a sharper estimate.' : '.'}
              </>
            ) : (
              'The first 3,000 steps are already in your baseline. Distance separates a run from a walk.'
            )}
          </p>
        </div>
      ) : !isCustom ? (
        /* Duration (+ distance for running/walking) */
        <>
          <div className="space-y-2">
            <Label htmlFor="act-duration">Duration (minutes)</Label>
            <Input
              id="act-duration"
              type="number"
              inputMode="numeric"
              min="1"
              step="5"
              placeholder="60"
              value={form.duration_min}
              onChange={(e) => set('duration_min', e.target.value)}
            />
          </div>

          {isPace && (
            <div className="space-y-2">
              <Label htmlFor="act-distance">
                Distance (km) <span className="text-muted-foreground font-normal">(optional)</span>
              </Label>
              <Input
                id="act-distance"
                type="number"
                inputMode="decimal"
                min="0"
                step="0.1"
                placeholder="e.g. 5"
                value={form.distance_km}
                onChange={(e) => set('distance_km', e.target.value)}
              />
              {pace ? (
                <p className="text-xs text-muted-foreground">
                  Pace {pace} · estimate uses your actual speed
                </p>
              ) : (
                <p className="text-xs text-muted-foreground">
                  Add distance for a pace-based calorie estimate
                </p>
              )}
            </div>
          )}
        </>
      ) : null}

      {/* Intensity — not shown for steps or custom */}
      {!isSteps && !isCustom && (
        <div className="space-y-2">
          <Label>Intensity</Label>
          <Select value={form.intensity} onValueChange={(v) => set('intensity', v)}>
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {INTENSITY_OPTIONS.map((opt) => (
                <SelectItem key={opt.value} value={opt.value}>
                  {opt.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      )}

      {/* Calories burned */}
      <div className="space-y-2">
        <Label htmlFor="act-calories">Calories burned (kcal)</Label>
        <Input
          id="act-calories"
          type="number"
          inputMode="numeric"
          min="0"
          step="1"
          placeholder="0"
          value={form.calories_burned}
          onChange={(e) => handleCaloriesChange(e.target.value)}
        />
        {!caloriesManual && !isCustom && weightKg && calories > 0 && (
          <p className="text-xs text-muted-foreground">
            Auto-calculated · edit to override
          </p>
        )}
        {!weightKg && (
          <p className="text-xs text-amber-500/80">
            Set your weight in Settings for auto-calculation
          </p>
        )}
      </div>

      {/* Note */}
      <div className="space-y-2">
        <Label htmlFor="act-note">Note (optional)</Label>
        <Input
          id="act-note"
          placeholder="e.g. felt strong today"
          value={form.note}
          onChange={(e) => set('note', e.target.value)}
        />
      </div>

      <div className="pt-2">
        <Button
          className="w-full"
          size="lg"
          onClick={handleSave}
          disabled={saving || !canSave}
        >
          {saving
            ? 'Saving…'
            : editActivity
              ? calories > 0
                ? `Save changes · ${calories} kcal`
                : 'Enter calories'
              : calories > 0
                ? `Log ${calories} kcal burned`
                : 'Enter calories to log'}
        </Button>
      </div>
    </>
  )

  return (
    <Sheet open={isOpen} onOpenChange={onOpenChange}>
      <SheetContent
        side="bottom"
        className="data-[side=bottom]:h-[85svh] rounded-t-2xl flex flex-col px-4 pb-0"
      >
        <SheetHeader className="pt-2 pb-0 shrink-0">
          <SheetTitle className="text-base">{title}</SheetTitle>
        </SheetHeader>

        {preset || editActivity ? (
          <div className="flex-1 overflow-y-auto space-y-4 pt-4 pb-8">{manualForm}</div>
        ) : (
          <Tabs defaultValue="ai" className="flex flex-col flex-1 overflow-hidden mt-3">
            <TabsList className="w-full shrink-0 mb-4">
              <TabsTrigger value="ai" className="flex-1">
                AI
              </TabsTrigger>
              <TabsTrigger value="manual" className="flex-1">
                Manual
              </TabsTrigger>
            </TabsList>

            <TabsContent value="ai" className="flex-1 overflow-y-auto pb-8">
              {aiTab}
            </TabsContent>

            <TabsContent value="manual" className="flex-1 overflow-y-auto space-y-4 pb-8">
              {manualForm}
            </TabsContent>
          </Tabs>
        )}
      </SheetContent>
    </Sheet>
  )
}
