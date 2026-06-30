'use client'

import { useState, useEffect } from 'react'
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { addActivityLog, deleteActivityLog } from '@/app/actions/activity-log'
import { toast } from 'sonner'
import {
  MET_VALUES,
  ACTIVITY_LABELS,
  calculateActivityCalories,
  calculateStepCalories,
  calculatePaceCalories,
  formatPace,
  supportsPace,
} from '@/lib/calc/activity'
import type { ActivityPreset } from '@/lib/types'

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

interface Form {
  activity_type: string
  duration_min: string
  distance_km: string
  steps: string
  intensity: string
  calories_burned: string
  note: string
}

const EMPTY: Form = {
  activity_type: 'lifting_heavy',
  duration_min: '60',
  distance_km: '',
  steps: '',
  intensity: 'high',
  calories_burned: '',
  note: '',
}

export function ActivityLogSheet({
  isOpen,
  onOpenChange,
  preset,
  weightKg,
  logDate,
}: {
  isOpen: boolean
  onOpenChange: (open: boolean) => void
  preset?: ActivityPreset | null
  weightKg: number | null
  logDate?: string
}) {
  const [form, setForm] = useState<Form>(EMPTY)
  const [saving, setSaving] = useState(false)
  const [caloriesManual, setCaloriesManual] = useState(false)

  const isSteps = form.activity_type === 'steps'
  const isCustom = form.activity_type === 'custom'
  const isPace = supportsPace(form.activity_type)

  function autoCalc(f: Form): number {
    if (!weightKg) return 0
    if (f.activity_type === 'steps') {
      const s = parseInt(f.steps, 10)
      return isNaN(s) ? 0 : calculateStepCalories(s, weightKg)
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

    if (preset) {
      const base: Form = {
        activity_type: preset.activity_type,
        duration_min: preset.default_duration_min?.toString() ?? '60',
        distance_km: '',
        steps: '',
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
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, preset])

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

  const calories = Math.round(parseFloat(form.calories_burned) || 0)
  const canSave = calories > 0
  const pace = isPace
    ? formatPace(parseFloat(form.distance_km), parseFloat(form.duration_min))
    : null

  async function handleSave() {
    if (!canSave) return
    setSaving(true)
    try {
      const log = await addActivityLog({
        activity_type: form.activity_type,
        duration_min: !isSteps && !isCustom && form.duration_min ? parseInt(form.duration_min) : null,
        distance_km: isPace && form.distance_km ? parseFloat(form.distance_km) : null,
        steps: isSteps && form.steps ? parseInt(form.steps) : null,
        calories_burned: calories,
        intensity: (!isSteps && form.intensity) ? (form.intensity as 'low' | 'moderate' | 'high' | 'very_high') : null,
        note: form.note.trim() || null,
        logged_at: logDate,
      })
      const label = preset?.label ?? ACTIVITY_LABELS[form.activity_type] ?? form.activity_type
      toast.success(`${label} — ${calories} kcal burned`, {
        duration: 5000,
        action: { label: 'Undo', onClick: () => deleteActivityLog(log.id) },
      })
      onOpenChange(false)
    } catch (err) {
      toast.error('Failed to save', { description: String(err) })
    }
    setSaving(false)
  }

  const title = preset?.label ?? 'Log activity'

  return (
    <Sheet open={isOpen} onOpenChange={onOpenChange}>
      <SheetContent side="bottom" className="h-[85svh] rounded-t-2xl flex flex-col px-4 pb-0">
        <SheetHeader className="pt-2 pb-0 shrink-0">
          <SheetTitle className="text-base">{title}</SheetTitle>
        </SheetHeader>

        <div className="flex-1 overflow-y-auto space-y-4 pt-4 pb-8">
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
              <p className="text-xs text-muted-foreground">
                Only steps above 3,000 count toward burn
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
                : calories > 0
                  ? `Log ${calories} kcal burned`
                  : 'Enter calories to log'}
            </Button>
          </div>
        </div>
      </SheetContent>
    </Sheet>
  )
}
