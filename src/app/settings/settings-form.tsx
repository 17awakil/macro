'use client'

import { useState } from 'react'
import { createClient } from '@/lib/supabase/client'
import { calculateBMR, calculateTDEE, calculateDailyTarget, calculateMacroTargets, calculateAge } from '@/lib/calc/tdee'
import type { Profile, Sex, Goal } from '@/lib/types'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Separator } from '@/components/ui/separator'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'

const ACTIVITY_OPTIONS = [
  { value: '1.2', label: 'Sedentary — desk job, no exercise' },
  { value: '1.375', label: 'Light — 1–3 workouts/week' },
  { value: '1.55', label: 'Moderate — 3–5 workouts/week' },
  { value: '1.725', label: 'Active — 6–7 workouts/week' },
  { value: '1.9', label: 'Very active — 2×/day or physical job' },
]

const GOAL_OPTIONS = [
  { value: 'lose', label: 'Lose fat' },
  { value: 'maintain', label: 'Maintain weight' },
  { value: 'gain', label: 'Gain muscle' },
]

interface FormState {
  display_name: string
  sex: Sex | ''
  birthdate: string
  height_cm: string
  current_weight_kg: string
  activity_multiplier: string
  goal: Goal
  goal_weight_kg: string
  weekly_loss_kg: string
}

interface CalcResult {
  bmr: number
  tdee: number
  target: number
  floorHit: boolean
  protein_g: number
  fat_g: number
  carbs_g: number
}

function computeCalcs(form: FormState): CalcResult | null {
  const weight = parseFloat(form.current_weight_kg)
  const height = parseFloat(form.height_cm)
  const multiplier = parseFloat(form.activity_multiplier)
  const weeklyLoss = parseFloat(form.weekly_loss_kg)

  if (!weight || !height || !multiplier || !form.birthdate || !form.sex) return null

  const age = calculateAge(form.birthdate)
  if (age <= 0 || age > 120) return null

  const bmr = calculateBMR({ weight_kg: weight, height_cm: height, age, sex: form.sex as Sex })
  const tdee = calculateTDEE(bmr, multiplier)
  const { target, floorHit } = calculateDailyTarget({
    tdee,
    weekly_loss_kg: weeklyLoss || 0.5,
    bmr,
    sex: form.sex as Sex,
  })
  const { protein_g, fat_g, carbs_g } = calculateMacroTargets({ target_calories: target, weight_kg: weight })

  return { bmr: Math.round(bmr), tdee: Math.round(tdee), target, floorHit, protein_g, fat_g, carbs_g }
}

export function SettingsForm({
  profile,
  latestWeight,
  userId,
}: {
  profile: Profile | null
  latestWeight: number | null
  userId: string
}) {
  const [form, setForm] = useState<FormState>({
    display_name: profile?.display_name ?? '',
    sex: (profile?.sex as Sex) ?? '',
    birthdate: profile?.birthdate ?? '',
    height_cm: profile?.height_cm?.toString() ?? '',
    current_weight_kg: latestWeight?.toString() ?? '',
    activity_multiplier: profile?.activity_multiplier?.toString() ?? '1.375',
    goal: profile?.goal ?? 'lose',
    goal_weight_kg: profile?.goal_weight_kg?.toString() ?? '',
    weekly_loss_kg: profile?.weekly_loss_kg?.toString() ?? '0.5',
  })
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const calcs = computeCalcs(form)

  function update(field: keyof FormState, value: string) {
    setForm((prev) => ({ ...prev, [field]: value }))
    setSaved(false)
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault()
    setSaving(true)
    setError(null)

    const supabase = createClient()
    const now = new Date().toISOString()

    const profilePayload = {
      id: userId,
      display_name: form.display_name || null,
      sex: (form.sex as Sex) || null,
      birthdate: form.birthdate || null,
      height_cm: form.height_cm ? parseFloat(form.height_cm) : null,
      activity_multiplier: parseFloat(form.activity_multiplier) || 1.375,
      goal: form.goal,
      goal_weight_kg: form.goal_weight_kg ? parseFloat(form.goal_weight_kg) : null,
      weekly_loss_kg: parseFloat(form.weekly_loss_kg) || 0.5,
      updated_at: now,
    }

    const { error: profileError } = await supabase
      .from('profiles')
      .upsert(profilePayload, { onConflict: 'id' })

    if (profileError) {
      setError(profileError.message)
      setSaving(false)
      return
    }

    if (form.current_weight_kg) {
      const today = new Date().toISOString().slice(0, 10)
      const { error: weightError } = await supabase
        .from('weight_logs')
        .upsert(
          {
            user_id: userId,
            logged_at: today,
            weight_kg: parseFloat(form.current_weight_kg),
          },
          { onConflict: 'user_id,logged_at' }
        )

      if (weightError) {
        setError(weightError.message)
        setSaving(false)
        return
      }
    }

    setSaved(true)
    setSaving(false)
  }

  return (
    <form onSubmit={handleSave} className="space-y-8">
      {/* Profile */}
      <Card className="border-border/50">
        <CardHeader className="pb-4">
          <CardTitle className="text-base font-medium text-muted-foreground uppercase tracking-wider">
            Profile
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-5">
          <div className="space-y-2">
            <Label htmlFor="display_name">Name</Label>
            <Input
              id="display_name"
              value={form.display_name}
              onChange={(e) => update('display_name', e.target.value)}
              placeholder="André"
            />
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label>Sex</Label>
              <Select value={form.sex} onValueChange={(v) => update('sex', v)}>
                <SelectTrigger>
                  <SelectValue placeholder="Select…" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="male">Male</SelectItem>
                  <SelectItem value="female">Female</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2">
              <Label htmlFor="birthdate">Date of birth</Label>
              <Input
                id="birthdate"
                type="date"
                value={form.birthdate}
                onChange={(e) => update('birthdate', e.target.value)}
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label htmlFor="height_cm">Height (cm)</Label>
              <Input
                id="height_cm"
                type="number"
                step="0.1"
                min="100"
                max="250"
                placeholder="178"
                value={form.height_cm}
                onChange={(e) => update('height_cm', e.target.value)}
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="current_weight_kg">Current weight (kg)</Label>
              <Input
                id="current_weight_kg"
                type="number"
                step="0.1"
                min="30"
                max="300"
                placeholder="82.5"
                value={form.current_weight_kg}
                onChange={(e) => update('current_weight_kg', e.target.value)}
              />
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Activity */}
      <Card className="border-border/50">
        <CardHeader className="pb-4">
          <CardTitle className="text-base font-medium text-muted-foreground uppercase tracking-wider">
            Activity
          </CardTitle>
        </CardHeader>
        <CardContent>
          <div className="space-y-2">
            <Label>Activity level</Label>
            <Select
              value={form.activity_multiplier}
              onValueChange={(v) => update('activity_multiplier', v)}
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {ACTIVITY_OPTIONS.map((opt) => (
                  <SelectItem key={opt.value} value={opt.value}>
                    {opt.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </CardContent>
      </Card>

      {/* Goal */}
      <Card className="border-border/50">
        <CardHeader className="pb-4">
          <CardTitle className="text-base font-medium text-muted-foreground uppercase tracking-wider">
            Goal
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-5">
          <div className="space-y-2">
            <Label>Goal</Label>
            <Select value={form.goal} onValueChange={(v) => update('goal', v as Goal)}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {GOAL_OPTIONS.map((opt) => (
                  <SelectItem key={opt.value} value={opt.value}>
                    {opt.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label htmlFor="goal_weight_kg">Target weight (kg)</Label>
              <Input
                id="goal_weight_kg"
                type="number"
                step="0.1"
                min="30"
                max="300"
                placeholder="75"
                value={form.goal_weight_kg}
                onChange={(e) => update('goal_weight_kg', e.target.value)}
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="weekly_loss_kg">Weekly loss target (kg)</Label>
              <Input
                id="weekly_loss_kg"
                type="number"
                step="0.1"
                min="0.1"
                max="1.5"
                value={form.weekly_loss_kg}
                onChange={(e) => update('weekly_loss_kg', e.target.value)}
              />
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Calculated values */}
      {calcs && (
        <Card className="border-border/50">
          <CardHeader className="pb-4">
            <CardTitle className="text-base font-medium text-muted-foreground uppercase tracking-wider">
              Your numbers
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid grid-cols-3 gap-4">
              <Stat label="BMR" value={calcs.bmr} unit="kcal" />
              <Stat label="TDEE" value={calcs.tdee} unit="kcal" />
              <Stat label="Daily target" value={calcs.target} unit="kcal" accent />
            </div>

            {calcs.floorHit && (
              <p className="text-xs text-destructive">
                Your goal timeline is aggressive — target is floored at the safe minimum. Consider
                a slower weekly loss rate.
              </p>
            )}

            <Separator className="my-2" />

            <div>
              <p className="text-xs text-muted-foreground uppercase tracking-wider mb-3">
                Macro targets
              </p>
              <div className="grid grid-cols-3 gap-4">
                <Stat label="Protein" value={calcs.protein_g} unit="g" accent />
                <Stat label="Carbs" value={calcs.carbs_g} unit="g" />
                <Stat label="Fat" value={calcs.fat_g} unit="g" />
              </div>
            </div>
          </CardContent>
        </Card>
      )}

      {error && (
        <p className="text-destructive text-sm">{error}</p>
      )}

      <Button type="submit" className="w-full" size="lg" disabled={saving}>
        {saving ? 'Saving…' : saved ? 'Saved ✓' : 'Save settings'}
      </Button>
    </form>
  )
}

function Stat({
  label,
  value,
  unit,
  accent,
}: {
  label: string
  value: number
  unit: string
  accent?: boolean
}) {
  return (
    <div className="space-y-1">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p
        className="text-2xl font-mono font-bold leading-none"
        style={accent ? { color: 'oklch(0.78 0.15 75)' } : undefined}
      >
        {Math.round(value)}
      </p>
      <p className="text-xs text-muted-foreground">{unit}</p>
    </div>
  )
}
