'use client'

import { useState, useEffect } from 'react'
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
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
import { addFoodLog, updateFoodLog, deleteFoodLog } from '@/app/actions/food-log'
import { toast } from 'sonner'
import type { FoodLog, MealType } from '@/lib/types'

const EMPTY_FORM = {
  description: '',
  meal_type: '',
  calories: '',
  protein_g: '',
  carbs_g: '',
  fat_g: '',
}

export function FoodLogSheet({
  isOpen,
  onOpenChange,
  editLog,
}: {
  isOpen: boolean
  onOpenChange: (open: boolean) => void
  editLog?: FoodLog | null
}) {
  const [form, setForm] = useState(EMPTY_FORM)
  const [saving, setSaving] = useState(false)
  const [deleting, setDeleting] = useState(false)

  const isEdit = !!editLog

  useEffect(() => {
    if (isOpen) {
      if (editLog) {
        setForm({
          description: editLog.description,
          meal_type: editLog.meal_type ?? '',
          calories: String(Math.round(Number(editLog.calories))),
          protein_g: String(Math.round(Number(editLog.protein_g) * 10) / 10),
          carbs_g: String(Math.round(Number(editLog.carbs_g) * 10) / 10),
          fat_g: String(Math.round(Number(editLog.fat_g) * 10) / 10),
        })
      } else {
        setForm(EMPTY_FORM)
      }
    }
  }, [editLog, isOpen])

  function set(field: keyof typeof EMPTY_FORM, value: string) {
    setForm((prev) => ({ ...prev, [field]: value }))
  }

  const payload = {
    description: form.description.trim(),
    meal_type: (form.meal_type as MealType) || null,
    calories: parseFloat(form.calories) || 0,
    protein_g: parseFloat(form.protein_g) || 0,
    carbs_g: parseFloat(form.carbs_g) || 0,
    fat_g: parseFloat(form.fat_g) || 0,
  }

  const canSave = payload.description.length > 0 && payload.calories > 0

  async function handleSave() {
    if (!canSave) return
    setSaving(true)
    try {
      if (isEdit && editLog) {
        await updateFoodLog(editLog.id, payload)
        toast.success('Entry updated')
      } else {
        const log = await addFoodLog(payload)
        toast.success(`${Math.round(payload.calories)} kcal logged`, {
          duration: 5000,
          action: {
            label: 'Undo',
            onClick: () => {
              deleteFoodLog(log.id)
            },
          },
        })
      }
      onOpenChange(false)
    } catch (err) {
      toast.error('Failed to save', { description: String(err) })
    }
    setSaving(false)
  }

  async function handleDelete() {
    if (!editLog) return
    setDeleting(true)
    try {
      await deleteFoodLog(editLog.id)
      toast.success('Entry deleted')
      onOpenChange(false)
    } catch (err) {
      toast.error('Failed to delete', { description: String(err) })
    }
    setDeleting(false)
  }

  return (
    <Sheet open={isOpen} onOpenChange={onOpenChange}>
      <SheetContent side="bottom" className="h-[90svh] rounded-t-2xl flex flex-col px-4 pb-0">
        <SheetHeader className="pt-2 pb-0 shrink-0">
          <SheetTitle className="text-base">{isEdit ? 'Edit entry' : 'Log food'}</SheetTitle>
        </SheetHeader>

        <Tabs defaultValue="manual" className="flex flex-col flex-1 overflow-hidden mt-3">
          <TabsList className="w-full shrink-0 mb-4">
            <TabsTrigger value="manual" className="flex-1">
              Manual
            </TabsTrigger>
            <TabsTrigger value="text" className="flex-1 opacity-40" disabled>
              AI Text
            </TabsTrigger>
            <TabsTrigger value="photo" className="flex-1 opacity-40" disabled>
              AI Photo
            </TabsTrigger>
            <TabsTrigger value="saved" className="flex-1 opacity-40" disabled>
              Saved
            </TabsTrigger>
          </TabsList>

          <TabsContent
            value="manual"
            className="flex-1 overflow-y-auto space-y-4 pb-8"
          >
            <div className="space-y-2">
              <Label htmlFor="log-description">What did you eat?</Label>
              <Input
                id="log-description"
                placeholder="e.g. Chicken breast, rice and broccoli"
                value={form.description}
                onChange={(e) => set('description', e.target.value)}
                autoComplete="off"
              />
            </div>

            <div className="space-y-2">
              <Label>Meal</Label>
              <Select
                value={form.meal_type || 'none'}
                onValueChange={(v) => set('meal_type', v === 'none' ? '' : v)}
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

            <div className="space-y-2">
              <Label htmlFor="log-calories">Calories (kcal)</Label>
              <Input
                id="log-calories"
                type="number"
                inputMode="numeric"
                min="0"
                step="1"
                placeholder="0"
                value={form.calories}
                onChange={(e) => set('calories', e.target.value)}
              />
            </div>

            <div className="grid grid-cols-3 gap-3">
              <div className="space-y-2">
                <Label htmlFor="log-protein">Protein (g)</Label>
                <Input
                  id="log-protein"
                  type="number"
                  inputMode="decimal"
                  min="0"
                  step="0.5"
                  placeholder="0"
                  value={form.protein_g}
                  onChange={(e) => set('protein_g', e.target.value)}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="log-carbs">Carbs (g)</Label>
                <Input
                  id="log-carbs"
                  type="number"
                  inputMode="decimal"
                  min="0"
                  step="0.5"
                  placeholder="0"
                  value={form.carbs_g}
                  onChange={(e) => set('carbs_g', e.target.value)}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="log-fat">Fat (g)</Label>
                <Input
                  id="log-fat"
                  type="number"
                  inputMode="decimal"
                  min="0"
                  step="0.5"
                  placeholder="0"
                  value={form.fat_g}
                  onChange={(e) => set('fat_g', e.target.value)}
                />
              </div>
            </div>

            <div className="space-y-2 pt-2">
              <Button
                className="w-full"
                size="lg"
                onClick={handleSave}
                disabled={saving || !canSave}
              >
                {saving ? 'Saving…' : isEdit ? 'Update entry' : 'Log it'}
              </Button>
              {isEdit && (
                <Button
                  variant="destructive"
                  className="w-full"
                  onClick={handleDelete}
                  disabled={deleting}
                >
                  {deleting ? 'Deleting…' : 'Delete entry'}
                </Button>
              )}
            </div>
          </TabsContent>
        </Tabs>
      </SheetContent>
    </Sheet>
  )
}
