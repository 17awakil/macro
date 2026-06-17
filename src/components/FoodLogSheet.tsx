'use client'

import { useState, useEffect, useRef } from 'react'
import { Camera, ImageIcon, RotateCcw } from 'lucide-react'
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
import { MealReview, EMPTY_AI_FORM, type AiForm } from '@/components/MealReview'
import { addFoodLog, updateFoodLog, deleteFoodLog } from '@/app/actions/food-log'
import { createClient } from '@/lib/supabase/client'
import { compressImage } from '@/lib/image'
import { toast } from 'sonner'
import type { FoodLog, MealType } from '@/lib/types'
import type { ClaudeMealResponse } from '@/lib/anthropic/prompts'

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
  logDate,
}: {
  isOpen: boolean
  onOpenChange: (open: boolean) => void
  editLog?: FoodLog | null
  logDate?: string // ISO date "YYYY-MM-DD"; if absent, defaults to today
}) {
  const [form, setForm] = useState(EMPTY_FORM)
  const [saving, setSaving] = useState(false)
  const [deleting, setDeleting] = useState(false)

  // Shared AI review state (fed by either the text or photo tab)
  const [aiSource, setAiSource] = useState<'text' | 'photo' | null>(null)
  const [analyzing, setAnalyzing] = useState(false)
  const [aiResult, setAiResult] = useState<ClaudeMealResponse | null>(null)
  const [aiError, setAiError] = useState<string | null>(null)
  const [aiForm, setAiForm] = useState<AiForm>(EMPTY_AI_FORM)

  // Text tab
  const [textInput, setTextInput] = useState('')
  const textAreaRef = useRef<HTMLTextAreaElement>(null)

  // Photo tab
  const [photoBlob, setPhotoBlob] = useState<Blob | null>(null)
  const [photoPreview, setPhotoPreview] = useState<string | null>(null)
  const [photoProcessing, setPhotoProcessing] = useState(false)
  const fileInputRef = useRef<HTMLInputElement>(null)

  const isEdit = !!editLog

  // Noon UTC on the target date to avoid timezone edge cases
  function resolveLoggedAt(): string {
    if (isEdit) return new Date().toISOString() // editing uses now; server ignores this anyway
    if (!logDate) return new Date().toISOString()
    const todayStr = new Date().toISOString().slice(0, 10)
    if (logDate === todayStr) return new Date().toISOString()
    return `${logDate}T12:00:00.000Z`
  }

  function clearPhoto() {
    setPhotoBlob(null)
    setPhotoPreview((prev) => {
      if (prev) URL.revokeObjectURL(prev)
      return null
    })
  }

  function resetAi() {
    setAiSource(null)
    setAiResult(null)
    setAiError(null)
    setAiForm(EMPTY_AI_FORM)
  }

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
      // Reset AI + input state on open
      setTextInput('')
      resetAi()
      clearPhoto()
    }
  }, [editLog, isOpen])

  // Revoke any lingering object URL on unmount
  useEffect(() => {
    return () => {
      if (photoPreview) URL.revokeObjectURL(photoPreview)
    }
  }, [photoPreview])

  function set(field: keyof typeof EMPTY_FORM, value: string) {
    setForm((prev) => ({ ...prev, [field]: value }))
  }

  function setAi(field: keyof AiForm, value: string) {
    setAiForm((prev) => ({ ...prev, [field]: value }))
  }

  // Manual tab save
  const manualPayload = {
    description: form.description.trim(),
    meal_type: (form.meal_type as MealType) || null,
    calories: parseFloat(form.calories) || 0,
    protein_g: parseFloat(form.protein_g) || 0,
    carbs_g: parseFloat(form.carbs_g) || 0,
    fat_g: parseFloat(form.fat_g) || 0,
  }
  const canSaveManual = manualPayload.description.length > 0 && manualPayload.calories > 0

  async function handleSaveManual() {
    if (!canSaveManual) return
    setSaving(true)
    try {
      if (isEdit && editLog) {
        await updateFoodLog(editLog.id, manualPayload)
        toast.success('Entry updated')
      } else {
        const log = await addFoodLog({ ...manualPayload, source: 'manual', logged_at: resolveLoggedAt() })
        toast.success(`${Math.round(manualPayload.calories)} kcal logged`, {
          duration: 5000,
          action: { label: 'Undo', onClick: () => deleteFoodLog(log.id) },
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

  function applyAiTotals(data: ClaudeMealResponse, source: 'text' | 'photo') {
    setAiSource(source)
    setAiResult(data)
    setAiForm({
      calories: String(Math.round(data.total.calories)),
      protein_g: String(data.total.protein_g),
      carbs_g: String(data.total.carbs_g),
      fat_g: String(data.total.fat_g),
      meal_type: '',
    })
  }

  async function handleAnalyzeText() {
    if (!textInput.trim()) return
    setAnalyzing(true)
    resetAi()

    try {
      const res = await fetch('/api/analyze-text', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ description: textInput.trim() }),
      })
      const data = await res.json()
      if (!res.ok) setAiError(data.error ?? 'Analysis failed')
      else applyAiTotals(data as ClaudeMealResponse, 'text')
    } catch {
      setAiError('Network error. Check your connection and try again.')
    }
    setAnalyzing(false)
  }

  async function handlePickPhoto(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    e.target.value = '' // allow re-picking the same file
    if (!file) return
    setPhotoProcessing(true)
    setAiError(null)
    resetAi()
    try {
      const blob = await compressImage(file)
      clearPhoto()
      setPhotoBlob(blob)
      setPhotoPreview(URL.createObjectURL(blob))
    } catch {
      setAiError('Could not read that image. Try another photo.')
    }
    setPhotoProcessing(false)
  }

  async function handleAnalyzePhoto() {
    if (!photoBlob) return
    setAnalyzing(true)
    setAiError(null)
    try {
      const fd = new FormData()
      fd.append('image', photoBlob, 'meal.jpg')
      const res = await fetch('/api/analyze-photo', { method: 'POST', body: fd })
      const data = await res.json()
      if (!res.ok) setAiError(data.error ?? 'Analysis failed')
      else applyAiTotals(data as ClaudeMealResponse, 'photo')
    } catch {
      setAiError('Network error. Check your connection and try again.')
    }
    setAnalyzing(false)
  }

  async function handleSaveAi() {
    if (!aiResult) return
    setSaving(true)
    try {
      let photo_url: string | null = null
      let description: string

      if (aiSource === 'photo') {
        if (!photoBlob) throw new Error('No photo to upload')
        const supabase = createClient()
        const {
          data: { user },
        } = await supabase.auth.getUser()
        if (!user) throw new Error('Not signed in')

        const path = `${user.id}/${Date.now()}.jpg`
        const { error: upErr } = await supabase.storage
          .from('meal-photos')
          .upload(path, photoBlob, { contentType: 'image/jpeg', upsert: false })
        if (upErr) throw new Error(upErr.message)

        photo_url = path
        description =
          aiResult.items
            .map((i) => i.name)
            .join(', ')
            .slice(0, 200) || 'Meal photo'
      } else {
        description = textInput.trim()
      }

      const log = await addFoodLog({
        description,
        meal_type: (aiForm.meal_type as MealType) || null,
        calories: parseFloat(aiForm.calories) || 0,
        protein_g: parseFloat(aiForm.protein_g) || 0,
        carbs_g: parseFloat(aiForm.carbs_g) || 0,
        fat_g: parseFloat(aiForm.fat_g) || 0,
        fiber_g: aiResult.total.fiber_g,
        source: aiSource === 'photo' ? 'photo' : 'text',
        photo_url,
        ai_confidence: aiResult.confidence,
        ai_raw_response: aiResult as unknown as Record<string, unknown>,
        logged_at: resolveLoggedAt(),
      })

      toast.success(`${Math.round(parseFloat(aiForm.calories) || 0)} kcal logged`, {
        duration: 5000,
        action: { label: 'Undo', onClick: () => deleteFoodLog(log.id) },
      })
      onOpenChange(false)
    } catch (err) {
      toast.error('Failed to save', { description: String(err) })
    }
    setSaving(false)
  }

  function handleDiscardText() {
    resetAi()
    setTextInput('')
    setTimeout(() => textAreaRef.current?.focus(), 50)
  }

  function handleDiscardPhoto() {
    resetAi()
    clearPhoto()
  }

  const defaultTab = isEdit ? 'manual' : 'text'

  return (
    <Sheet open={isOpen} onOpenChange={onOpenChange}>
      <SheetContent side="bottom" className="h-[90svh] rounded-t-2xl flex flex-col px-4 pb-0">
        <SheetHeader className="pt-2 pb-0 shrink-0">
          <SheetTitle className="text-base">{isEdit ? 'Edit entry' : 'Log food'}</SheetTitle>
        </SheetHeader>

        <Tabs defaultValue={defaultTab} className="flex flex-col flex-1 overflow-hidden mt-3">
          <TabsList className="w-full shrink-0 mb-4">
            {!isEdit && (
              <TabsTrigger value="text" className="flex-1">
                AI Text
              </TabsTrigger>
            )}
            {!isEdit && (
              <TabsTrigger value="photo" className="flex-1">
                AI Photo
              </TabsTrigger>
            )}
            <TabsTrigger value="manual" className="flex-1">
              Manual
            </TabsTrigger>
            <TabsTrigger value="saved" className="flex-1 opacity-40" disabled>
              Saved
            </TabsTrigger>
          </TabsList>

          {/* AI TEXT TAB */}
          {!isEdit && (
            <TabsContent value="text" className="flex-1 overflow-y-auto pb-8">
              {aiResult && aiSource === 'text' ? (
                <MealReview
                  result={aiResult}
                  form={aiForm}
                  onChange={setAi}
                  saving={saving}
                  onSave={handleSaveAi}
                  onDiscard={handleDiscardText}
                />
              ) : (
                <div className="space-y-4">
                  <div className="space-y-2">
                    <Label htmlFor="ai-text-input">What did you eat?</Label>
                    <textarea
                      ref={textAreaRef}
                      id="ai-text-input"
                      className="w-full min-h-[120px] rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 resize-none"
                      placeholder="e.g. 2 eggs scrambled with toast and butter, a glass of OJ"
                      value={textInput}
                      onChange={(e) => setTextInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) handleAnalyzeText()
                      }}
                    />
                    <p className="text-xs text-muted-foreground">⌘↵ to analyze</p>
                  </div>

                  {aiError && (
                    <div className="rounded-md border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-400">
                      {aiError}
                      <div className="mt-2">
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => {
                            setAiError(null)
                            set('description', textInput)
                          }}
                        >
                          Enter values manually
                        </Button>
                      </div>
                    </div>
                  )}

                  <Button
                    className="w-full"
                    size="lg"
                    onClick={handleAnalyzeText}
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
            </TabsContent>
          )}

          {/* AI PHOTO TAB */}
          {!isEdit && (
            <TabsContent value="photo" className="flex-1 overflow-y-auto pb-8">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                capture="environment"
                className="hidden"
                onChange={handlePickPhoto}
              />

              {aiResult && aiSource === 'photo' ? (
                <MealReview
                  result={aiResult}
                  form={aiForm}
                  onChange={setAi}
                  saving={saving}
                  onSave={handleSaveAi}
                  onDiscard={handleDiscardPhoto}
                  discardLabel="Start over"
                  photoPreview={photoPreview}
                />
              ) : (
                <div className="space-y-4">
                  {!photoPreview ? (
                    <button
                      onClick={() => fileInputRef.current?.click()}
                      disabled={photoProcessing}
                      className="w-full aspect-[4/3] rounded-xl border-2 border-dashed border-border/60 hover:border-border bg-muted/20 flex flex-col items-center justify-center gap-3 text-muted-foreground transition-colors disabled:opacity-60"
                    >
                      {photoProcessing ? (
                        <>
                          <span className="h-6 w-6 animate-spin rounded-full border-2 border-current border-t-transparent" />
                          <span className="text-sm">Processing…</span>
                        </>
                      ) : (
                        <>
                          <Camera className="size-8" />
                          <span className="text-sm font-medium">Take or choose a photo</span>
                          <span className="text-xs text-muted-foreground/70 flex items-center gap-1">
                            <ImageIcon className="size-3" /> JPG, PNG or WebP
                          </span>
                        </>
                      )}
                    </button>
                  ) : (
                    <div className="space-y-3">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={photoPreview}
                        alt="Meal to analyze"
                        className="w-full aspect-[4/3] object-cover rounded-xl border border-border"
                      />
                      <Button
                        variant="outline"
                        size="sm"
                        className="w-full"
                        onClick={() => fileInputRef.current?.click()}
                        disabled={analyzing}
                      >
                        <RotateCcw className="size-4" /> Retake
                      </Button>
                    </div>
                  )}

                  {aiError && (
                    <div className="rounded-md border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-400">
                      {aiError}
                    </div>
                  )}

                  {photoPreview && (
                    <Button
                      className="w-full"
                      size="lg"
                      onClick={handleAnalyzePhoto}
                      disabled={analyzing}
                    >
                      {analyzing ? (
                        <span className="flex items-center gap-2">
                          <span className="h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent" />
                          Analyzing…
                        </span>
                      ) : (
                        'Analyze photo'
                      )}
                    </Button>
                  )}
                </div>
              )}
            </TabsContent>
          )}

          {/* MANUAL TAB */}
          <TabsContent value="manual" className="flex-1 overflow-y-auto space-y-4 pb-8">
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
                onClick={handleSaveManual}
                disabled={saving || !canSaveManual}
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
