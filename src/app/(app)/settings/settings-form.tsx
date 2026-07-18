'use client'

import { useState } from 'react'
import { Trash2 } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { calculateDailyTargets } from '@/lib/calc/tdee'
import { MET_VALUES, ACTIVITY_LABELS } from '@/lib/calc/activity'
import { addActivityPreset, deleteActivityPreset } from '@/app/actions/activity-log'
import { updateSavedMeal, deleteSavedMeal } from '@/app/actions/saved-meals'
import type { ActivityPreset, Profile, Sex, Goal, Intensity, SavedMeal } from '@/lib/types'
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
import { toast } from 'sonner'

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

function computeCalcs(form: FormState) {
  const outcome = calculateDailyTargets({
    sex: (form.sex as Sex) || null,
    birthdate: form.birthdate || null,
    height_cm: form.height_cm || null,
    weight_kg: form.current_weight_kg || null,
    activity_multiplier: form.activity_multiplier || null,
    weekly_loss_kg: form.weekly_loss_kg || null,
    goal: form.goal,
  })
  return outcome.ok ? outcome.result : null
}

const PRESET_ACTIVITY_OPTIONS = [
  ...Object.keys(MET_VALUES).map((key) => ({ value: key, label: ACTIVITY_LABELS[key] })),
  { value: 'steps', label: 'Steps' },
  { value: 'custom', label: 'Custom (manual calories)' },
]

const INTENSITY_OPTIONS = [
  { value: 'low', label: 'Low' },
  { value: 'moderate', label: 'Moderate' },
  { value: 'high', label: 'High' },
  { value: 'very_high', label: 'Very high' },
]

const EMPTY_PRESET = {
  label: '',
  activity_type: 'lifting_heavy',
  default_duration_min: '60',
  default_intensity: 'high',
}

export function SettingsForm({
  profile,
  latestWeight,
  userId,
  presets: initialPresets,
  savedMeals: initialSavedMeals,
}: {
  profile: Profile | null
  latestWeight: number | null
  userId: string
  presets: ActivityPreset[]
  savedMeals: SavedMeal[]
}) {
  const [localPresets, setLocalPresets] = useState<ActivityPreset[]>(initialPresets)
  const [showAddPreset, setShowAddPreset] = useState(false)
  const [presetForm, setPresetForm] = useState(EMPTY_PRESET)
  const [addingPreset, setAddingPreset] = useState(false)
  const [localMeals, setLocalMeals] = useState<SavedMeal[]>(initialSavedMeals)
  const [editMealId, setEditMealId] = useState<number | null>(null)
  const [mealForm, setMealForm] = useState({ name: '', calories: '', protein_g: '', carbs_g: '', fat_g: '' })
  const [savingMeal, setSavingMeal] = useState(false)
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

  async function handleAddPreset() {
    if (!presetForm.label.trim()) return
    setAddingPreset(true)
    try {
      await addActivityPreset({
        label: presetForm.label.trim(),
        activity_type: presetForm.activity_type,
        default_duration_min: presetForm.default_duration_min
          ? parseInt(presetForm.default_duration_min)
          : null,
        default_intensity: (presetForm.default_intensity as Intensity) || null,
        met_value: MET_VALUES[presetForm.activity_type] ?? null,
      })
      setShowAddPreset(false)
      setPresetForm(EMPTY_PRESET)
      toast.success('Preset added')
      // Optimistically add to local list for immediate UI feedback
      setLocalPresets((prev) => [
        ...prev,
        {
          id: Date.now(),
          user_id: userId,
          label: presetForm.label.trim(),
          activity_type: presetForm.activity_type,
          default_duration_min: presetForm.default_duration_min
            ? parseInt(presetForm.default_duration_min)
            : null,
          default_intensity: (presetForm.default_intensity as Intensity) || null,
          met_value: MET_VALUES[presetForm.activity_type] ?? null,
          sort_order: prev.length,
          created_at: new Date().toISOString(),
        },
      ])
    } catch (err) {
      toast.error('Failed to add preset', { description: String(err) })
    }
    setAddingPreset(false)
  }

  async function handleDeletePreset(id: number) {
    try {
      await deleteActivityPreset(id)
      setLocalPresets((prev) => prev.filter((p) => p.id !== id))
      toast.success('Preset removed')
    } catch (err) {
      toast.error('Failed to remove preset', { description: String(err) })
    }
  }

  function startEditMeal(meal: SavedMeal) {
    setEditMealId(meal.id)
    setMealForm({
      name: meal.name,
      calories: String(Math.round(meal.calories)),
      protein_g: String(meal.protein_g),
      carbs_g: String(meal.carbs_g),
      fat_g: String(meal.fat_g),
    })
  }

  async function handleSaveMeal() {
    if (editMealId === null || !mealForm.name.trim()) return
    setSavingMeal(true)
    const updated = {
      name: mealForm.name.trim(),
      calories: parseFloat(mealForm.calories) || 0,
      protein_g: parseFloat(mealForm.protein_g) || 0,
      carbs_g: parseFloat(mealForm.carbs_g) || 0,
      fat_g: parseFloat(mealForm.fat_g) || 0,
    }
    try {
      await updateSavedMeal(editMealId, updated)
      setLocalMeals((prev) => prev.map((m) => (m.id === editMealId ? { ...m, ...updated } : m)))
      toast.success('Meal updated')
      setEditMealId(null)
    } catch (err) {
      toast.error('Failed to update meal', { description: String(err) })
    }
    setSavingMeal(false)
  }

  async function handleDeleteMeal(id: number) {
    try {
      await deleteSavedMeal(id)
      setLocalMeals((prev) => prev.filter((m) => m.id !== id))
      if (editMealId === id) setEditMealId(null)
      toast.success('Meal removed')
    } catch (err) {
      toast.error('Failed to remove meal', { description: String(err) })
    }
  }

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

    const { error: profileError } = await supabase.from('profiles').upsert(
      {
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
      },
      { onConflict: 'id' }
    )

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
          { user_id: userId, logged_at: today, weight_kg: parseFloat(form.current_weight_kg) },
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
    <form onSubmit={handleSave} className="space-y-6">
      <Card className="border-border/50">
        <CardHeader className="pb-4">
          <CardTitle className="text-xs font-medium text-muted-foreground uppercase tracking-wider">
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
                <SelectTrigger><SelectValue placeholder="Select…" /></SelectTrigger>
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
              <Label htmlFor="current_weight_kg">Weight (kg)</Label>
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

      <Card className="border-border/50">
        <CardHeader className="pb-4">
          <CardTitle className="text-xs font-medium text-muted-foreground uppercase tracking-wider">
            Activity
          </CardTitle>
        </CardHeader>
        <CardContent>
          <div className="space-y-2">
            <Label>Activity level</Label>
            <Select value={form.activity_multiplier} onValueChange={(v) => update('activity_multiplier', v)}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                {ACTIVITY_OPTIONS.map((opt) => (
                  <SelectItem key={opt.value} value={opt.value}>{opt.label}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            <p className="text-xs text-muted-foreground">
              Your daily target now starts from a <span className="font-medium">sedentary baseline</span>{' '}
              and adds the steps and workouts you log on the Activity tab — counted once, so exercise
              is never double-counted. This activity level is kept for reference only and no longer
              changes your target.
            </p>
          </div>
        </CardContent>
      </Card>

      <Card className="border-border/50">
        <CardHeader className="pb-4">
          <CardTitle className="text-xs font-medium text-muted-foreground uppercase tracking-wider">
            Goal
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-5">
          <div className="space-y-2">
            <Label>Goal</Label>
            <Select value={form.goal} onValueChange={(v) => update('goal', v as Goal)}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                {GOAL_OPTIONS.map((opt) => (
                  <SelectItem key={opt.value} value={opt.value}>{opt.label}</SelectItem>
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
            {form.goal !== 'maintain' && (
              <div className="space-y-2">
                <Label htmlFor="weekly_loss_kg">
                  {form.goal === 'gain' ? 'Weekly gain (kg)' : 'Weekly loss (kg)'}
                </Label>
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
            )}
          </div>
        </CardContent>
      </Card>

      {calcs && (
        <Card className="border-border/50">
          <CardHeader className="pb-4">
            <CardTitle className="text-xs font-medium text-muted-foreground uppercase tracking-wider">
              Your numbers
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid grid-cols-3 gap-4">
              <CalcStat label="BMR" value={calcs.bmr} unit="kcal" />
              <CalcStat label="Baseline" value={Math.round(calcs.breakdown.sedentaryBaseline)} unit="kcal" />
              <CalcStat label="Base target" value={calcs.target} unit="kcal" accent />
            </div>
            <p className="text-xs text-muted-foreground">
              Baseline is your sedentary maintenance (BMR × 1.2). Your daily target starts here and
              rises as you log steps and workouts on the Activity tab — so no exercise is counted
              twice.{' '}
              {calcs.breakdown.dailyDeficit > 0
                ? `Then a ${Math.round(calcs.breakdown.dailyDeficit)} kcal/day deficit for fat loss.`
                : calcs.breakdown.dailySurplus > 0
                  ? `Then a ${Math.round(calcs.breakdown.dailySurplus)} kcal/day surplus to build muscle.`
                  : 'No deficit or surplus — you’re eating at maintenance.'}
            </p>
            {calcs.floorHit && (
              <p className="text-xs text-destructive">
                Timeline is aggressive — base target is at the safe minimum
                ({Math.round(calcs.breakdown.minimumCalorieTarget)} kcal). Consider a slower rate.
              </p>
            )}
            <Separator />
            <div>
              <p className="text-xs text-muted-foreground uppercase tracking-wider mb-3">Macro targets</p>
              <div className="grid grid-cols-3 gap-4">
                <CalcStat label="Protein" value={calcs.protein_g} unit="g" accent />
                <CalcStat label="Carbs" value={calcs.carbs_g} unit="g" />
                <CalcStat label="Fat" value={calcs.fat_g} unit="g" />
              </div>
            </div>
          </CardContent>
        </Card>
      )}

      {error && <p className="text-destructive text-sm">{error}</p>}

      <Button type="submit" className="w-full" size="lg" disabled={saving}>
        {saving ? 'Saving…' : saved ? 'Saved ✓' : 'Save settings'}
      </Button>

      {/* Activity presets — separate from the profile form */}
      <Card className="border-border/50">
        <CardHeader className="pb-4">
          <CardTitle className="text-xs font-medium text-muted-foreground uppercase tracking-wider">
            Activity presets
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          {localPresets.length > 0 && (
            <div className="space-y-2">
              {localPresets.map((p) => (
                <div
                  key={p.id}
                  className="flex items-center justify-between rounded-lg border border-border/40 bg-muted/30 px-3 py-2.5"
                >
                  <div>
                    <p className="text-sm font-medium">{p.label}</p>
                    <p className="text-xs text-muted-foreground">
                      {ACTIVITY_LABELS[p.activity_type] ?? p.activity_type}
                      {p.default_duration_min ? ` · ${p.default_duration_min} min` : ''}
                      {p.default_intensity ? ` · ${p.default_intensity.replace('_', ' ')}` : ''}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleDeletePreset(p.id)}
                    className="text-muted-foreground/50 hover:text-destructive transition-colors p-1"
                    aria-label="Remove preset"
                  >
                    <Trash2 className="size-4" />
                  </button>
                </div>
              ))}
            </div>
          )}

          {showAddPreset ? (
            <div className="rounded-xl border border-border/50 p-4 space-y-3">
              <p className="text-sm font-medium">New preset</p>
              <div className="space-y-2">
                <Label htmlFor="preset-label">Label</Label>
                <Input
                  id="preset-label"
                  placeholder="e.g. Soccer game"
                  value={presetForm.label}
                  onChange={(e) => setPresetForm((p) => ({ ...p, label: e.target.value }))}
                />
              </div>
              <div className="space-y-2">
                <Label>Activity type</Label>
                <Select
                  value={presetForm.activity_type}
                  onValueChange={(v) => setPresetForm((p) => ({ ...p, activity_type: v }))}
                >
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {PRESET_ACTIVITY_OPTIONS.map((opt) => (
                      <SelectItem key={opt.value} value={opt.value}>{opt.label}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-2">
                  <Label htmlFor="preset-duration">Duration (min)</Label>
                  <Input
                    id="preset-duration"
                    type="number"
                    inputMode="numeric"
                    min="1"
                    step="5"
                    placeholder="60"
                    value={presetForm.default_duration_min}
                    onChange={(e) =>
                      setPresetForm((p) => ({ ...p, default_duration_min: e.target.value }))
                    }
                  />
                </div>
                <div className="space-y-2">
                  <Label>Intensity</Label>
                  <Select
                    value={presetForm.default_intensity}
                    onValueChange={(v) => setPresetForm((p) => ({ ...p, default_intensity: v }))}
                  >
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {INTENSITY_OPTIONS.map((opt) => (
                        <SelectItem key={opt.value} value={opt.value}>{opt.label}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>
              <div className="flex gap-2 pt-1">
                <Button
                  type="button"
                  size="sm"
                  onClick={handleAddPreset}
                  disabled={addingPreset || !presetForm.label.trim()}
                >
                  {addingPreset ? 'Adding…' : 'Add preset'}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() => { setShowAddPreset(false); setPresetForm(EMPTY_PRESET) }}
                >
                  Cancel
                </Button>
              </div>
            </div>
          ) : (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="w-full"
              onClick={() => setShowAddPreset(true)}
            >
              + Add preset
            </Button>
          )}
        </CardContent>
      </Card>

      <Card className="border-border/50">
        <CardHeader className="pb-4">
          <CardTitle className="text-xs font-medium text-muted-foreground uppercase tracking-wider">
            Saved meals
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          {localMeals.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No saved meals yet. After analyzing a meal in the log sheet, tap “Save to my meals” to build your library.
            </p>
          ) : (
            <div className="space-y-2">
              {localMeals.map((meal) =>
                editMealId === meal.id ? (
                  <div key={meal.id} className="rounded-xl border border-border/50 p-4 space-y-3">
                    <div className="space-y-2">
                      <Label htmlFor="meal-name">Name</Label>
                      <Input
                        id="meal-name"
                        value={mealForm.name}
                        onChange={(e) => setMealForm((m) => ({ ...m, name: e.target.value }))}
                      />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="meal-calories">Calories (kcal)</Label>
                      <Input
                        id="meal-calories"
                        type="number"
                        inputMode="numeric"
                        min="0"
                        step="1"
                        value={mealForm.calories}
                        onChange={(e) => setMealForm((m) => ({ ...m, calories: e.target.value }))}
                      />
                    </div>
                    <div className="grid grid-cols-3 gap-3">
                      <div className="space-y-2">
                        <Label htmlFor="meal-protein">Protein</Label>
                        <Input
                          id="meal-protein"
                          type="number"
                          inputMode="decimal"
                          min="0"
                          step="0.5"
                          value={mealForm.protein_g}
                          onChange={(e) => setMealForm((m) => ({ ...m, protein_g: e.target.value }))}
                        />
                      </div>
                      <div className="space-y-2">
                        <Label htmlFor="meal-carbs">Carbs</Label>
                        <Input
                          id="meal-carbs"
                          type="number"
                          inputMode="decimal"
                          min="0"
                          step="0.5"
                          value={mealForm.carbs_g}
                          onChange={(e) => setMealForm((m) => ({ ...m, carbs_g: e.target.value }))}
                        />
                      </div>
                      <div className="space-y-2">
                        <Label htmlFor="meal-fat">Fat</Label>
                        <Input
                          id="meal-fat"
                          type="number"
                          inputMode="decimal"
                          min="0"
                          step="0.5"
                          value={mealForm.fat_g}
                          onChange={(e) => setMealForm((m) => ({ ...m, fat_g: e.target.value }))}
                        />
                      </div>
                    </div>
                    <div className="flex gap-2 pt-1">
                      <Button
                        type="button"
                        size="sm"
                        onClick={handleSaveMeal}
                        disabled={savingMeal || !mealForm.name.trim()}
                      >
                        {savingMeal ? 'Saving…' : 'Save'}
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        onClick={() => setEditMealId(null)}
                      >
                        Cancel
                      </Button>
                    </div>
                  </div>
                ) : (
                  <div
                    key={meal.id}
                    className="flex items-center justify-between rounded-lg border border-border/40 bg-muted/30 px-3 py-2.5"
                  >
                    <button
                      type="button"
                      onClick={() => startEditMeal(meal)}
                      className="text-left min-w-0 flex-1"
                    >
                      <p className="text-sm font-medium truncate">{meal.name}</p>
                      <p className="text-xs text-muted-foreground tabular-nums">
                        {Math.round(meal.calories)} kcal · P {Math.round(meal.protein_g)}g · C {Math.round(meal.carbs_g)}g · F {Math.round(meal.fat_g)}g
                      </p>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteMeal(meal.id)}
                      className="text-muted-foreground/50 hover:text-destructive transition-colors p-1 shrink-0 ml-2"
                      aria-label="Remove meal"
                    >
                      <Trash2 className="size-4" />
                    </button>
                  </div>
                ),
              )}
            </div>
          )}
        </CardContent>
      </Card>
    </form>
  )
}

function CalcStat({ label, value, unit, accent }: { label: string; value: number; unit: string; accent?: boolean }) {
  return (
    <div className="space-y-1">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p
        className="text-2xl font-mono font-bold leading-none tabular-nums"
        style={accent ? { color: 'oklch(0.78 0.15 75)' } : undefined}
      >
        {Math.round(value)}
      </p>
      <p className="text-xs text-muted-foreground">{unit}</p>
    </div>
  )
}
