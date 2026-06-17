'use client'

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
import type { ClaudeMealResponse } from '@/lib/anthropic/prompts'

const CONFIDENCE_STYLE: Record<string, string> = {
  high: 'bg-green-500/20 text-green-400 border-green-500/30',
  medium: 'bg-yellow-500/20 text-yellow-400 border-yellow-500/30',
  low: 'bg-red-500/20 text-red-400 border-red-500/30',
}

export interface AiForm {
  calories: string
  protein_g: string
  carbs_g: string
  fat_g: string
  meal_type: string
}

export const EMPTY_AI_FORM: AiForm = {
  calories: '',
  protein_g: '',
  carbs_g: '',
  fat_g: '',
  meal_type: '',
}

// Editable review card shown after an AI (text or photo) analysis, before saving.
export function MealReview({
  result,
  form,
  onChange,
  saving,
  onSave,
  onDiscard,
  discardLabel = 'Discard',
  photoPreview,
}: {
  result: ClaudeMealResponse
  form: AiForm
  onChange: (field: keyof AiForm, value: string) => void
  saving: boolean
  onSave: () => void
  onDiscard: () => void
  discardLabel?: string
  photoPreview?: string | null
}) {
  return (
    <div className="space-y-4">
      {photoPreview && (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={photoPreview}
          alt="Meal"
          className="w-full h-40 object-cover rounded-md border border-border"
        />
      )}

      {/* Confidence + notes */}
      <div className="flex items-center gap-2 flex-wrap">
        <Badge variant="outline" className={CONFIDENCE_STYLE[result.confidence]}>
          {result.confidence} confidence
        </Badge>
        {result.notes && <p className="text-xs text-muted-foreground">{result.notes}</p>}
      </div>

      {/* Items list */}
      <div className="rounded-md border border-border bg-muted/30 divide-y divide-border text-sm">
        {result.items.map((item, i) => (
          <div key={i} className="flex justify-between items-center px-3 py-2">
            <div>
              <p className="font-medium">{item.name}</p>
              <p className="text-xs text-muted-foreground">{item.quantity}</p>
            </div>
            <div className="text-right tabular-nums">
              <p className="font-medium">{item.calories} kcal</p>
              <p className="text-xs text-muted-foreground">
                P {item.protein_g}g · C {item.carbs_g}g · F {item.fat_g}g
              </p>
            </div>
          </div>
        ))}
      </div>

      {/* Editable totals */}
      <div className="space-y-3">
        <p className="text-xs font-medium text-muted-foreground uppercase tracking-wide">
          Adjust totals before saving
        </p>

        <div className="space-y-2">
          <Label htmlFor="ai-calories">Calories (kcal)</Label>
          <Input
            id="ai-calories"
            type="number"
            inputMode="numeric"
            min="0"
            step="1"
            value={form.calories}
            onChange={(e) => onChange('calories', e.target.value)}
          />
        </div>

        <div className="grid grid-cols-3 gap-3">
          <div className="space-y-2">
            <Label htmlFor="ai-protein">Protein (g)</Label>
            <Input
              id="ai-protein"
              type="number"
              inputMode="decimal"
              min="0"
              step="0.5"
              value={form.protein_g}
              onChange={(e) => onChange('protein_g', e.target.value)}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="ai-carbs">Carbs (g)</Label>
            <Input
              id="ai-carbs"
              type="number"
              inputMode="decimal"
              min="0"
              step="0.5"
              value={form.carbs_g}
              onChange={(e) => onChange('carbs_g', e.target.value)}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="ai-fat">Fat (g)</Label>
            <Input
              id="ai-fat"
              type="number"
              inputMode="decimal"
              min="0"
              step="0.5"
              value={form.fat_g}
              onChange={(e) => onChange('fat_g', e.target.value)}
            />
          </div>
        </div>

        <div className="space-y-2">
          <Label>Meal</Label>
          <Select
            value={form.meal_type || 'none'}
            onValueChange={(v) => onChange('meal_type', v === 'none' ? '' : v)}
          >
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="none">
                <span className="text-muted-foreground">No meal type</span>
              </SelectItem>
              <SelectItem value="breakfast">Breakfast</SelectItem>
              <SelectItem value="lunch">Lunch</SelectItem>
              <SelectItem value="dinner">Dinner</SelectItem>
              <SelectItem value="snack">Snack</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>

      <div className="space-y-2 pt-2">
        <Button
          className="w-full"
          size="lg"
          onClick={onSave}
          disabled={saving || !form.calories || parseFloat(form.calories) <= 0}
        >
          {saving ? 'Saving…' : `Log ${Math.round(parseFloat(form.calories) || 0)} kcal`}
        </Button>
        <Button variant="ghost" className="w-full" onClick={onDiscard} disabled={saving}>
          {discardLabel}
        </Button>
      </div>
    </div>
  )
}
