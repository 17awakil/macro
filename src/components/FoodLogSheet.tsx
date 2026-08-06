'use client'

import { useState, useEffect, useRef } from 'react'
import { Camera, Mic, MicOff } from 'lucide-react'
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
import { addFoodLog, updateFoodLog, deleteFoodLog } from '@/app/actions/food-log'
import { createSavedMeal, logFromSaved, deleteSavedMeal } from '@/app/actions/saved-meals'
import { toast } from 'sonner'
import type { FoodLog, MealType, SavedMeal } from '@/lib/types'
import type { ClaudeMealResponse } from '@/lib/anthropic/prompts'

const EMPTY_FORM = {
  description: '',
  meal_type: '',
  calories: '',
  protein_g: '',
  carbs_g: '',
  fat_g: '',
}

const CONFIDENCE_STYLE: Record<string, string> = {
  high: 'bg-green-500/20 text-green-400 border-green-500/30',
  medium: 'bg-yellow-500/20 text-yellow-400 border-yellow-500/30',
  low: 'bg-red-500/20 text-red-400 border-red-500/30',
}

type PhotoResult = ClaudeMealResponse & { photo_url?: string | null }

// Recover a stored AI breakdown from a food log's ai_raw_response, if it has the expected shape.
function parseMealBreakdown(raw: Record<string, unknown> | null): ClaudeMealResponse | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Partial<ClaudeMealResponse>
  if (Array.isArray(r.items) && r.items.length > 0 && r.total && typeof r.total === 'object') {
    return raw as unknown as ClaudeMealResponse
  }
  return null
}

export function FoodLogSheet({
  isOpen,
  onOpenChange,
  editLog,
  logDate,
  savedMeals = [],
}: {
  isOpen: boolean
  onOpenChange: (open: boolean) => void
  editLog?: FoodLog | null
  logDate?: string
  savedMeals?: SavedMeal[]
}) {
  const [form, setForm] = useState(EMPTY_FORM)
  const [saving, setSaving] = useState(false)
  const [deleting, setDeleting] = useState(false)

  // Edit tab: existing breakdown + prompt-based refinement
  const [editResult, setEditResult] = useState<ClaudeMealResponse | null>(null)
  const [editRefine, setEditRefine] = useState('')
  const [editRefining, setEditRefining] = useState(false)
  const [editCorrections, setEditCorrections] = useState<string[]>([])

  // AI Text tab state
  const [textInput, setTextInput] = useState('')
  const [analyzing, setAnalyzing] = useState(false)
  const [aiResult, setAiResult] = useState<ClaudeMealResponse | null>(null)
  const [aiError, setAiError] = useState<string | null>(null)
  const [aiForm, setAiForm] = useState({ calories: '', protein_g: '', carbs_g: '', fat_g: '', meal_type: '' })
  const [aiRefine, setAiRefine] = useState('')
  const [aiRefining, setAiRefining] = useState(false)
  const [aiCorrections, setAiCorrections] = useState<string[]>([])
  const textAreaRef = useRef<HTMLTextAreaElement>(null)
  const [isRecording, setIsRecording] = useState(false)
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const recognitionRef = useRef<any>(null)

  // Saved tab state
  const [savedServings, setSavedServings] = useState('1')
  const [savedLogging, setSavedLogging] = useState<number | null>(null)

  // Save-to-library state (shown after AI analysis)
  const [showSaveToLib, setShowSaveToLib] = useState(false)
  const [saveLibName, setSaveLibName] = useState('')
  const [savingToLib, setSavingToLib] = useState(false)

  // Second photo file input ref (library)
  const libraryInputRef = useRef<HTMLInputElement>(null)

  // AI Photo tab state
  const photoInputRef = useRef<HTMLInputElement>(null)
  const [photoFile, setPhotoFile] = useState<File | null>(null)
  const [photoPreview, setPhotoPreview] = useState<string | null>(null)
  const [photoAnalyzing, setPhotoAnalyzing] = useState(false)
  const [photoResult, setPhotoResult] = useState<PhotoResult | null>(null)
  const [photoError, setPhotoError] = useState<string | null>(null)
  const [photoNote, setPhotoNote] = useState('')
  const [photoForm, setPhotoForm] = useState({ calories: '', protein_g: '', carbs_g: '', fat_g: '', meal_type: '' })
  const [photoRefine, setPhotoRefine] = useState('')
  const [photoRefining, setPhotoRefining] = useState(false)
  const [photoCorrections, setPhotoCorrections] = useState<string[]>([])

  // Revoke object URL when it changes or on unmount
  useEffect(() => {
    return () => {
      if (photoPreview) URL.revokeObjectURL(photoPreview)
    }
  }, [photoPreview])

  // Stop recording when sheet closes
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

  const isEdit = !!editLog

  // Noon UTC on the target date to avoid timezone edge cases
  function resolveLoggedAt(): string {
    if (isEdit) return new Date().toISOString()
    if (!logDate) return new Date().toISOString()
    const todayStr = new Date().toLocaleDateString('en-CA')
    if (logDate === todayStr) return new Date().toISOString()
    return `${logDate}T12:00:00.000Z`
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
        setEditResult(parseMealBreakdown(editLog.ai_raw_response))
      } else {
        setForm(EMPTY_FORM)
        setEditResult(null)
      }
      setEditRefine('')
      setEditCorrections([])
      // Reset AI text state
      setTextInput('')
      setAiResult(null)
      setAiError(null)
      setAiForm({ calories: '', protein_g: '', carbs_g: '', fat_g: '', meal_type: '' })
      setAiRefine('')
      setAiCorrections([])
      // Reset photo state
      setPhotoFile(null)
      setPhotoPreview(null)
      setPhotoResult(null)
      setPhotoError(null)
      setPhotoNote('')
      setPhotoForm({ calories: '', protein_g: '', carbs_g: '', fat_g: '', meal_type: '' })
      setPhotoRefine('')
      setPhotoCorrections([])
      // Reset save-to-library state
      setShowSaveToLib(false)
      setSaveLibName('')
      setSavedServings('1')
    }
  }, [editLog, isOpen])

  function set(field: keyof typeof EMPTY_FORM, value: string) {
    setForm((prev) => ({ ...prev, [field]: value }))
  }

  function setAi(field: keyof typeof aiForm, value: string) {
    setAiForm((prev) => ({ ...prev, [field]: value }))
  }

  function setPhotoF(field: keyof typeof photoForm, value: string) {
    setPhotoForm((prev) => ({ ...prev, [field]: value }))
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
        // Keep the stored breakdown's total in sync with the edited totals so
        // future previews and refinements start from the real numbers.
        const syncedResult = editResult
          ? {
              ...editResult,
              total: {
                calories: manualPayload.calories,
                protein_g: manualPayload.protein_g,
                carbs_g: manualPayload.carbs_g,
                fat_g: manualPayload.fat_g,
                fiber_g: editResult.total.fiber_g,
              },
            }
          : null
        await updateFoodLog(editLog.id, {
          ...manualPayload,
          ...(syncedResult
            ? {
                ai_raw_response: syncedResult as unknown as Record<string, unknown>,
                ai_confidence: syncedResult.confidence,
                fiber_g: syncedResult.total.fiber_g,
              }
            : {}),
        })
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

  async function handleRefineEdit() {
    if (!editRefine.trim()) return
    // For manual logs with no stored breakdown, anchor the re-estimate on the current totals.
    const previous: ClaudeMealResponse =
      editResult ?? {
        items: [],
        total: {
          calories: parseFloat(form.calories) || 0,
          protein_g: parseFloat(form.protein_g) || 0,
          carbs_g: parseFloat(form.carbs_g) || 0,
          fat_g: parseFloat(form.fat_g) || 0,
          fiber_g: 0,
        },
        confidence: 'medium',
        notes: '',
      }
    setEditRefining(true)
    try {
      const res = await fetch('/api/analyze-text', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          description: form.description.trim(),
          previous,
          correction: [...editCorrections, editRefine.trim()].join('; '),
        }),
      })
      const data = await res.json()

      if (!res.ok) {
        toast.error(data.error ?? 'Could not update the estimate')
      } else {
        setEditResult(data as ClaudeMealResponse)
        setForm((prev) => ({
          ...prev,
          calories: String(Math.round(data.total.calories)),
          protein_g: String(data.total.protein_g),
          carbs_g: String(data.total.carbs_g),
          fat_g: String(data.total.fat_g),
        }))
        setEditCorrections((prev) => [...prev, editRefine.trim()])
        setEditRefine('')
      }
    } catch {
      toast.error('Network error. Check your connection and try again.')
    }
    setEditRefining(false)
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

  async function handleAnalyze() {
    if (!textInput.trim()) return
    setAnalyzing(true)
    setAiResult(null)
    setAiError(null)
    setAiRefine('')
    setAiCorrections([])

    try {
      const res = await fetch('/api/analyze-text', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ description: textInput.trim() }),
      })
      const data = await res.json()

      if (!res.ok) {
        setAiError(data.error ?? 'Analysis failed')
      } else {
        setAiResult(data as ClaudeMealResponse)
        setAiForm({
          calories: String(Math.round(data.total.calories)),
          protein_g: String(data.total.protein_g),
          carbs_g: String(data.total.carbs_g),
          fat_g: String(data.total.fat_g),
          meal_type: '',
        })
      }
    } catch {
      setAiError('Network error. Check your connection and try again.')
    }
    setAnalyzing(false)
  }

  async function handleRefineAi() {
    if (!aiResult || !aiRefine.trim()) return
    setAiRefining(true)
    try {
      const res = await fetch('/api/analyze-text', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          description: textInput.trim(),
          previous: aiResult,
          correction: [...aiCorrections, aiRefine.trim()].join('; '),
        }),
      })
      const data = await res.json()

      if (!res.ok) {
        toast.error(data.error ?? 'Could not update the estimate')
      } else {
        setAiResult(data as ClaudeMealResponse)
        setAiForm((prev) => ({
          calories: String(Math.round(data.total.calories)),
          protein_g: String(data.total.protein_g),
          carbs_g: String(data.total.carbs_g),
          fat_g: String(data.total.fat_g),
          meal_type: prev.meal_type,
        }))
        setAiCorrections((prev) => [...prev, aiRefine.trim()])
        setAiRefine('')
      }
    } catch {
      toast.error('Network error. Check your connection and try again.')
    }
    setAiRefining(false)
  }

  async function handleSaveAi() {
    if (!aiResult) return
    const payload = {
      description: [textInput.trim(), ...aiCorrections].join('; '),
      meal_type: (aiForm.meal_type as MealType) || null,
      calories: parseFloat(aiForm.calories) || 0,
      protein_g: parseFloat(aiForm.protein_g) || 0,
      carbs_g: parseFloat(aiForm.carbs_g) || 0,
      fat_g: parseFloat(aiForm.fat_g) || 0,
      fiber_g: aiResult.total.fiber_g,
      source: 'text' as const,
      ai_confidence: aiResult.confidence,
      ai_raw_response: aiResult as unknown as Record<string, unknown>,
      logged_at: resolveLoggedAt(),
    }
    setSaving(true)
    try {
      const log = await addFoodLog(payload)
      toast.success(`${Math.round(payload.calories)} kcal logged`, {
        duration: 5000,
        action: { label: 'Undo', onClick: () => deleteFoodLog(log.id) },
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
    setAiRefine('')
    setAiCorrections([])
    setTextInput('')
    setTimeout(() => textAreaRef.current?.focus(), 50)
  }

  async function handleSaveToLib(name: string, calories: number, protein_g: number, carbs_g: number, fat_g: number) {
    if (!name.trim()) return
    setSavingToLib(true)
    try {
      await createSavedMeal({ name: name.trim(), calories, protein_g, carbs_g, fat_g })
      toast.success(`"${name.trim()}" saved to your meals`)
      setShowSaveToLib(false)
      setSaveLibName('')
    } catch (err) {
      toast.error('Failed to save', { description: String(err) })
    }
    setSavingToLib(false)
  }

  async function handleLogFromSaved(meal: SavedMeal) {
    const servings = parseFloat(savedServings) || 1
    setSavedLogging(meal.id)
    try {
      const log = await logFromSaved(meal, servings, resolveLoggedAt())
      toast.success(`${Math.round(meal.calories * servings)} kcal logged`, {
        duration: 5000,
        action: { label: 'Undo', onClick: () => deleteFoodLog(log.id) },
      })
      onOpenChange(false)
    } catch (err) {
      toast.error('Failed to log', { description: String(err) })
    }
    setSavedLogging(null)
  }

  // Photo tab handlers
  function handlePhotoSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    if (!file) return
    if (photoPreview) URL.revokeObjectURL(photoPreview)
    setPhotoFile(file)
    setPhotoPreview(URL.createObjectURL(file))
    setPhotoResult(null)
    setPhotoError(null)
    setPhotoRefine('')
    setPhotoCorrections([])
    // Reset the input so the same file can be re-selected
    e.target.value = ''
  }

  async function handleAnalyzePhoto() {
    if (!photoFile) return
    setPhotoAnalyzing(true)
    setPhotoError(null)

    try {
      const formData = new FormData()
      formData.append('photo', photoFile)
      if (photoNote.trim()) formData.append('note', photoNote.trim())

      const res = await fetch('/api/analyze-photo', {
        method: 'POST',
        body: formData,
      })
      const data = await res.json()

      if (!res.ok) {
        setPhotoError(data.error ?? 'Analysis failed')
      } else {
        setPhotoResult(data as PhotoResult)
        setPhotoForm({
          calories: String(Math.round(data.total.calories)),
          protein_g: String(data.total.protein_g),
          carbs_g: String(data.total.carbs_g),
          fat_g: String(data.total.fat_g),
          meal_type: '',
        })
      }
    } catch {
      setPhotoError('Network error. Check your connection and try again.')
    }
    setPhotoAnalyzing(false)
  }

  async function handleRefinePhoto() {
    if (!photoFile || !photoResult || !photoRefine.trim()) return
    setPhotoRefining(true)
    try {
      const formData = new FormData()
      formData.append('photo', photoFile)
      if (photoNote.trim()) formData.append('note', photoNote.trim())
      const { photo_url, ...previous } = photoResult
      formData.append('previous', JSON.stringify(previous))
      formData.append('correction', [...photoCorrections, photoRefine.trim()].join('; '))
      if (photo_url) formData.append('existing_photo_path', photo_url)

      const res = await fetch('/api/analyze-photo', {
        method: 'POST',
        body: formData,
      })
      const data = await res.json()

      if (!res.ok) {
        toast.error(data.error ?? 'Could not update the estimate')
      } else {
        setPhotoResult(data as PhotoResult)
        setPhotoForm((prev) => ({
          calories: String(Math.round(data.total.calories)),
          protein_g: String(data.total.protein_g),
          carbs_g: String(data.total.carbs_g),
          fat_g: String(data.total.fat_g),
          meal_type: prev.meal_type,
        }))
        setPhotoCorrections((prev) => [...prev, photoRefine.trim()])
        setPhotoRefine('')
      }
    } catch {
      toast.error('Network error. Check your connection and try again.')
    }
    setPhotoRefining(false)
  }

  async function handleSavePhoto() {
    if (!photoResult) return
    const description = photoResult.items.map((i) => `${i.quantity} ${i.name}`).join(', ')
    const payload = {
      description,
      meal_type: (photoForm.meal_type as MealType) || null,
      calories: parseFloat(photoForm.calories) || 0,
      protein_g: parseFloat(photoForm.protein_g) || 0,
      carbs_g: parseFloat(photoForm.carbs_g) || 0,
      fat_g: parseFloat(photoForm.fat_g) || 0,
      fiber_g: photoResult.total.fiber_g,
      source: 'photo' as const,
      ai_confidence: photoResult.confidence,
      ai_raw_response: photoResult as unknown as Record<string, unknown>,
      photo_url: photoResult.photo_url ?? null,
      logged_at: resolveLoggedAt(),
    }
    setSaving(true)
    try {
      const log = await addFoodLog(payload)
      toast.success(`${Math.round(payload.calories)} kcal logged`, {
        duration: 5000,
        action: { label: 'Undo', onClick: () => deleteFoodLog(log.id) },
      })
      onOpenChange(false)
    } catch (err) {
      toast.error('Failed to save', { description: String(err) })
    }
    setSaving(false)
  }

  function handleDiscardPhoto() {
    if (photoPreview) URL.revokeObjectURL(photoPreview)
    setPhotoFile(null)
    setPhotoPreview(null)
    setPhotoResult(null)
    setPhotoError(null)
    setPhotoNote('')
    setPhotoForm({ calories: '', protein_g: '', carbs_g: '', fat_g: '', meal_type: '' })
    setPhotoRefine('')
    setPhotoCorrections([])
  }

  const defaultTab = isEdit ? 'manual' : 'text'

  return (
    <Sheet open={isOpen} onOpenChange={onOpenChange}>
      <SheetContent
        side="bottom"
        className="data-[side=bottom]:h-[90svh] rounded-t-2xl flex flex-col px-4 pb-0"
      >
        <SheetHeader className="pt-2 pb-0 shrink-0">
          <SheetTitle className="text-base">{isEdit ? 'Edit entry' : 'Log food'}</SheetTitle>
        </SheetHeader>

        <Tabs
          defaultValue={defaultTab}
          className="flex flex-col flex-1 overflow-hidden mt-3"
          onValueChange={() => setShowSaveToLib(false)}
        >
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
            <TabsTrigger value="saved" className="flex-1">
              Saved
            </TabsTrigger>
          </TabsList>

          {/* AI TEXT TAB */}
          {!isEdit && (
            <TabsContent value="text" className="flex-1 overflow-y-auto pb-8">
              {!aiResult && (
                <div className="space-y-4">
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <Label htmlFor="ai-text-input">What did you eat?</Label>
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
                      id="ai-text-input"
                      className={[
                        'w-full min-h-[120px] rounded-md border bg-background px-3 py-2 text-sm ring-offset-background placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 resize-none transition-colors',
                        isRecording ? 'border-red-500/50' : 'border-input',
                      ].join(' ')}
                      placeholder={isRecording ? 'Listening…' : 'e.g. 2 eggs scrambled with toast and butter, a glass of OJ'}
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
                    <Badge
                      variant="outline"
                      className={CONFIDENCE_STYLE[aiResult.confidence]}
                    >
                      {aiResult.confidence} confidence
                    </Badge>
                    {aiResult.notes && (
                      <p className="text-xs text-muted-foreground">{aiResult.notes}</p>
                    )}
                  </div>

                  <div className="rounded-md border border-border bg-muted/30 divide-y divide-border text-sm">
                    {aiResult.items.map((item, i) => (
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

                  {/* Refine with a clarification */}
                  <div className="rounded-md border border-border bg-muted/30 p-3 space-y-2">
                    <Label htmlFor="ai-refine" className="text-xs font-medium text-muted-foreground">
                      Something off? Clarify and re-estimate
                    </Label>
                    {aiCorrections.length > 0 && (
                      <ul className="space-y-1">
                        {aiCorrections.map((c, i) => (
                          <li key={i} className="text-xs text-muted-foreground">
                            ✓ {c}
                          </li>
                        ))}
                      </ul>
                    )}
                    <textarea
                      id="ai-refine"
                      className="w-full min-h-[60px] rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 resize-none"
                      placeholder='e.g. "it was brown rice, and only about half a cup" or "no butter on the toast"'
                      value={aiRefine}
                      onChange={(e) => setAiRefine(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) handleRefineAi()
                      }}
                      disabled={aiRefining}
                    />
                    <Button
                      size="sm"
                      variant="outline"
                      className="w-full"
                      onClick={handleRefineAi}
                      disabled={aiRefining || !aiRefine.trim()}
                    >
                      {aiRefining ? (
                        <span className="flex items-center gap-2">
                          <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-current border-t-transparent" />
                          Updating…
                        </span>
                      ) : (
                        'Update estimate'
                      )}
                    </Button>
                  </div>

                  {/* Save to library */}
                  {!showSaveToLib ? (
                    <button
                      type="button"
                      className="text-xs text-muted-foreground hover:text-foreground underline-offset-2 hover:underline transition-colors"
                      onClick={() => {
                        setSaveLibName(textInput.trim().slice(0, 60))
                        setShowSaveToLib(true)
                      }}
                    >
                      + Save to my meals
                    </button>
                  ) : (
                    <div className="rounded-md border border-border bg-muted/30 p-3 space-y-2">
                      <p className="text-xs font-medium text-muted-foreground">Save to my meals</p>
                      <Input
                        placeholder="Meal name"
                        value={saveLibName}
                        onChange={(e) => setSaveLibName(e.target.value)}
                        autoFocus
                      />
                      <div className="flex gap-2">
                        <Button
                          size="sm"
                          className="flex-1"
                          disabled={savingToLib || !saveLibName.trim()}
                          onClick={() =>
                            handleSaveToLib(
                              saveLibName,
                              parseFloat(aiForm.calories) || 0,
                              parseFloat(aiForm.protein_g) || 0,
                              parseFloat(aiForm.carbs_g) || 0,
                              parseFloat(aiForm.fat_g) || 0,
                            )
                          }
                        >
                          {savingToLib ? 'Saving…' : 'Save'}
                        </Button>
                        <Button size="sm" variant="ghost" onClick={() => setShowSaveToLib(false)}>
                          Cancel
                        </Button>
                      </div>
                    </div>
                  )}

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
                        value={aiForm.calories}
                        onChange={(e) => setAi('calories', e.target.value)}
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
                          value={aiForm.protein_g}
                          onChange={(e) => setAi('protein_g', e.target.value)}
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
                          value={aiForm.carbs_g}
                          onChange={(e) => setAi('carbs_g', e.target.value)}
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
                          value={aiForm.fat_g}
                          onChange={(e) => setAi('fat_g', e.target.value)}
                        />
                      </div>
                    </div>

                    <div className="space-y-2">
                      <Label>Meal</Label>
                      <Select
                        value={aiForm.meal_type || 'none'}
                        onValueChange={(v) => setAi('meal_type', v === 'none' ? '' : v)}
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
                      onClick={handleSaveAi}
                      disabled={saving || aiRefining || !aiForm.calories || parseFloat(aiForm.calories) <= 0}
                    >
                      {saving ? 'Saving…' : `Log ${Math.round(parseFloat(aiForm.calories) || 0)} kcal`}
                    </Button>
                    <Button
                      variant="ghost"
                      className="w-full"
                      onClick={handleDiscardAi}
                      disabled={saving || aiRefining}
                    >
                      Discard
                    </Button>
                  </div>
                </div>
              )}
            </TabsContent>
          )}

          {/* AI PHOTO TAB */}
          {!isEdit && (
            <TabsContent value="photo" className="flex-1 overflow-y-auto pb-8">
              {/* Camera input */}
              <input
                ref={photoInputRef}
                type="file"
                accept="image/*"
                capture="environment"
                className="hidden"
                onChange={handlePhotoSelect}
              />
              {/* Library input — no capture, shows photo library picker */}
              <input
                ref={libraryInputRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={handlePhotoSelect}
              />

              {/* Step 1: No photo selected */}
              {!photoFile && (
                <div className="flex flex-col items-center justify-center gap-4 py-12">
                  <div className="rounded-full bg-muted w-16 h-16 flex items-center justify-center">
                    <Camera className="w-7 h-7 text-muted-foreground" />
                  </div>
                  <div className="text-center space-y-1">
                    <p className="font-medium">Photo your meal</p>
                    <p className="text-sm text-muted-foreground">
                      Claude estimates nutrition from the photo
                    </p>
                  </div>
                  <Button
                    size="lg"
                    className="w-full"
                    onClick={() => photoInputRef.current?.click()}
                  >
                    Take photo
                  </Button>
                  <Button
                    size="lg"
                    variant="outline"
                    className="w-full"
                    onClick={() => libraryInputRef.current?.click()}
                  >
                    Choose from library
                  </Button>
                </div>
              )}

              {/* Step 2+3: Photo selected, no result yet */}
              {photoFile && !photoResult && (
                <div className="space-y-4">
                  <div className="relative rounded-lg overflow-hidden aspect-video bg-muted">
                    {photoPreview && (
                      <img
                        src={photoPreview}
                        alt="Meal photo"
                        className="w-full h-full object-cover"
                      />
                    )}
                    {photoAnalyzing && (
                      <div className="absolute inset-0 bg-black/60 flex items-center justify-center">
                        <div className="text-center text-white space-y-2">
                          <div className="h-8 w-8 animate-spin rounded-full border-2 border-white border-t-transparent mx-auto" />
                          <p className="text-sm font-medium">Analyzing…</p>
                        </div>
                      </div>
                    )}
                  </div>

                  <div className="space-y-2">
                    <Label htmlFor="photo-note">
                      Add details <span className="text-muted-foreground font-normal">(optional)</span>
                    </Label>
                    <textarea
                      id="photo-note"
                      className="w-full min-h-[72px] rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 resize-none"
                      placeholder="e.g. cooked in 2 tbsp olive oil, the chicken is ~200g, sauce is light"
                      value={photoNote}
                      onChange={(e) => setPhotoNote(e.target.value)}
                      disabled={photoAnalyzing}
                    />
                    <p className="text-xs text-muted-foreground">
                      Ingredients, portion sizes, or cooking method help the estimate.
                    </p>
                  </div>

                  {photoError && (
                    <div className="rounded-md border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-400">
                      {photoError}
                    </div>
                  )}

                  <Button
                    className="w-full"
                    size="lg"
                    onClick={handleAnalyzePhoto}
                    disabled={photoAnalyzing}
                  >
                    {photoAnalyzing ? (
                      <span className="flex items-center gap-2">
                        <span className="h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent" />
                        Analyzing…
                      </span>
                    ) : (
                      'Analyze'
                    )}
                  </Button>
                  <Button
                    variant="ghost"
                    className="w-full"
                    onClick={handleDiscardPhoto}
                    disabled={photoAnalyzing}
                  >
                    Choose different photo
                  </Button>
                </div>
              )}

              {/* Step 4: Result */}
              {photoResult && (
                <div className="space-y-4">
                  {/* Thumbnail + confidence */}
                  <div className="flex items-start gap-3">
                    {photoPreview && (
                      <div className="rounded-md overflow-hidden w-14 h-14 shrink-0">
                        <img
                          src={photoPreview}
                          alt="Meal"
                          className="w-full h-full object-cover"
                        />
                      </div>
                    )}
                    <div className="flex items-center gap-2 flex-wrap pt-1">
                      <Badge
                        variant="outline"
                        className={CONFIDENCE_STYLE[photoResult.confidence]}
                      >
                        {photoResult.confidence} confidence
                      </Badge>
                      {photoResult.notes && (
                        <p className="text-xs text-muted-foreground">{photoResult.notes}</p>
                      )}
                    </div>
                  </div>

                  {/* Items list */}
                  <div className="rounded-md border border-border bg-muted/30 divide-y divide-border text-sm">
                    {photoResult.items.map((item, i) => (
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

                  {/* Refine with a clarification */}
                  <div className="rounded-md border border-border bg-muted/30 p-3 space-y-2">
                    <Label htmlFor="photo-refine" className="text-xs font-medium text-muted-foreground">
                      Something off? Clarify and re-estimate
                    </Label>
                    {photoCorrections.length > 0 && (
                      <ul className="space-y-1">
                        {photoCorrections.map((c, i) => (
                          <li key={i} className="text-xs text-muted-foreground">
                            ✓ {c}
                          </li>
                        ))}
                      </ul>
                    )}
                    <textarea
                      id="photo-refine"
                      className="w-full min-h-[60px] rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 resize-none"
                      placeholder='e.g. "that&apos;s grilled not fried" or "the chicken is closer to 300g"'
                      value={photoRefine}
                      onChange={(e) => setPhotoRefine(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) handleRefinePhoto()
                      }}
                      disabled={photoRefining}
                    />
                    <Button
                      size="sm"
                      variant="outline"
                      className="w-full"
                      onClick={handleRefinePhoto}
                      disabled={photoRefining || !photoRefine.trim()}
                    >
                      {photoRefining ? (
                        <span className="flex items-center gap-2">
                          <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-current border-t-transparent" />
                          Updating…
                        </span>
                      ) : (
                        'Update estimate'
                      )}
                    </Button>
                  </div>

                  {/* Save to library */}
                  {!showSaveToLib ? (
                    <button
                      type="button"
                      className="text-xs text-muted-foreground hover:text-foreground underline-offset-2 hover:underline transition-colors"
                      onClick={() => {
                        setSaveLibName(photoResult.items.map((i) => i.name).join(', ').slice(0, 60))
                        setShowSaveToLib(true)
                      }}
                    >
                      + Save to my meals
                    </button>
                  ) : (
                    <div className="rounded-md border border-border bg-muted/30 p-3 space-y-2">
                      <p className="text-xs font-medium text-muted-foreground">Save to my meals</p>
                      <Input
                        placeholder="Meal name"
                        value={saveLibName}
                        onChange={(e) => setSaveLibName(e.target.value)}
                        autoFocus
                      />
                      <div className="flex gap-2">
                        <Button
                          size="sm"
                          className="flex-1"
                          disabled={savingToLib || !saveLibName.trim()}
                          onClick={() =>
                            handleSaveToLib(
                              saveLibName,
                              parseFloat(photoForm.calories) || 0,
                              parseFloat(photoForm.protein_g) || 0,
                              parseFloat(photoForm.carbs_g) || 0,
                              parseFloat(photoForm.fat_g) || 0,
                            )
                          }
                        >
                          {savingToLib ? 'Saving…' : 'Save'}
                        </Button>
                        <Button size="sm" variant="ghost" onClick={() => setShowSaveToLib(false)}>
                          Cancel
                        </Button>
                      </div>
                    </div>
                  )}

                  {/* Editable totals */}
                  <div className="space-y-3">
                    <p className="text-xs font-medium text-muted-foreground uppercase tracking-wide">
                      Adjust totals before saving
                    </p>

                    <div className="space-y-2">
                      <Label htmlFor="photo-calories">Calories (kcal)</Label>
                      <Input
                        id="photo-calories"
                        type="number"
                        inputMode="numeric"
                        min="0"
                        step="1"
                        value={photoForm.calories}
                        onChange={(e) => setPhotoF('calories', e.target.value)}
                      />
                    </div>

                    <div className="grid grid-cols-3 gap-3">
                      <div className="space-y-2">
                        <Label htmlFor="photo-protein">Protein (g)</Label>
                        <Input
                          id="photo-protein"
                          type="number"
                          inputMode="decimal"
                          min="0"
                          step="0.5"
                          value={photoForm.protein_g}
                          onChange={(e) => setPhotoF('protein_g', e.target.value)}
                        />
                      </div>
                      <div className="space-y-2">
                        <Label htmlFor="photo-carbs">Carbs (g)</Label>
                        <Input
                          id="photo-carbs"
                          type="number"
                          inputMode="decimal"
                          min="0"
                          step="0.5"
                          value={photoForm.carbs_g}
                          onChange={(e) => setPhotoF('carbs_g', e.target.value)}
                        />
                      </div>
                      <div className="space-y-2">
                        <Label htmlFor="photo-fat">Fat (g)</Label>
                        <Input
                          id="photo-fat"
                          type="number"
                          inputMode="decimal"
                          min="0"
                          step="0.5"
                          value={photoForm.fat_g}
                          onChange={(e) => setPhotoF('fat_g', e.target.value)}
                        />
                      </div>
                    </div>

                    <div className="space-y-2">
                      <Label>Meal</Label>
                      <Select
                        value={photoForm.meal_type || 'none'}
                        onValueChange={(v) => setPhotoF('meal_type', v === 'none' ? '' : v)}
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
                      onClick={handleSavePhoto}
                      disabled={saving || photoRefining || !photoForm.calories || parseFloat(photoForm.calories) <= 0}
                    >
                      {saving
                        ? 'Saving…'
                        : `Log ${Math.round(parseFloat(photoForm.calories) || 0)} kcal`}
                    </Button>
                    <Button
                      variant="ghost"
                      className="w-full"
                      onClick={handleDiscardPhoto}
                      disabled={saving || photoRefining}
                    >
                      Discard
                    </Button>
                  </div>
                </div>
              )}
            </TabsContent>
          )}

          {/* SAVED MEALS TAB */}
          {!isEdit && (
            <TabsContent value="saved" className="flex-1 overflow-y-auto pb-8">
              {savedMeals.length === 0 ? (
                <div className="flex flex-col items-center justify-center gap-3 py-16 text-center">
                  <p className="font-medium">No saved meals yet</p>
                  <p className="text-sm text-muted-foreground max-w-[240px]">
                    After analyzing a meal with AI, tap &quot;+ Save to my meals&quot; to add it here.
                  </p>
                </div>
              ) : (
                <div className="space-y-4">
                  {/* Servings multiplier */}
                  <div className="flex items-center gap-3">
                    <Label className="text-sm shrink-0">Servings</Label>
                    <Input
                      type="number"
                      inputMode="decimal"
                      min="0.25"
                      step="0.25"
                      value={savedServings}
                      onChange={(e) => setSavedServings(e.target.value)}
                      className="w-24"
                    />
                    <p className="text-xs text-muted-foreground">Tap a meal to log it</p>
                  </div>

                  <div className="rounded-md border border-border divide-y divide-border">
                    {savedMeals.map((meal) => {
                      const mult = parseFloat(savedServings) || 1
                      return (
                        <div key={meal.id} className="flex items-center justify-between px-3 py-3 gap-3">
                          <div className="min-w-0">
                            <p className="font-medium truncate">{meal.name}</p>
                            <p className="text-xs text-muted-foreground tabular-nums">
                              {Math.round(meal.calories * mult)} kcal · P {Math.round(meal.protein_g * mult)}g · C {Math.round(meal.carbs_g * mult)}g · F {Math.round(meal.fat_g * mult)}g
                            </p>
                          </div>
                          <Button
                            size="sm"
                            disabled={savedLogging === meal.id}
                            onClick={() => handleLogFromSaved(meal)}
                            className="shrink-0"
                          >
                            {savedLogging === meal.id ? '…' : 'Log'}
                          </Button>
                        </div>
                      )
                    })}
                  </div>
                </div>
              )}
            </TabsContent>
          )}

          {/* MANUAL TAB */}
          <TabsContent value="manual" className="flex-1 overflow-y-auto space-y-4 pb-8">
            {isEdit && editLog?.photo_signed_url && (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={editLog.photo_signed_url}
                alt={editLog.description}
                className="max-h-40 w-auto mx-auto rounded-lg object-contain border border-border/40"
              />
            )}

            {/* Existing AI breakdown — per-item calorie/macro split */}
            {isEdit && editResult && editResult.items.length > 0 && (
              <div className="space-y-2">
                <div className="flex items-center gap-2 flex-wrap">
                  <p className="text-xs font-medium text-muted-foreground uppercase tracking-wide">
                    Breakdown
                  </p>
                  {editResult.confidence && (
                    <Badge variant="outline" className={CONFIDENCE_STYLE[editResult.confidence]}>
                      {editResult.confidence} confidence
                    </Badge>
                  )}
                </div>
                <div className="rounded-md border border-border bg-muted/30 divide-y divide-border text-sm">
                  {editResult.items.map((item, i) => (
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
                {editResult.notes && (
                  <p className="text-xs text-muted-foreground">{editResult.notes}</p>
                )}
              </div>
            )}

            {/* Update the entry with a prompt */}
            {isEdit && (
              <div className="rounded-md border border-border bg-muted/30 p-3 space-y-2">
                <Label htmlFor="edit-refine" className="text-xs font-medium text-muted-foreground">
                  Update with a prompt
                </Label>
                {editCorrections.length > 0 && (
                  <ul className="space-y-1">
                    {editCorrections.map((c, i) => (
                      <li key={i} className="text-xs text-muted-foreground">
                        ✓ {c}
                      </li>
                    ))}
                  </ul>
                )}
                <textarea
                  id="edit-refine"
                  className="w-full min-h-[60px] rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 resize-none"
                  placeholder='e.g. "add a side of fries" or "it was a large portion, not medium"'
                  value={editRefine}
                  onChange={(e) => setEditRefine(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) handleRefineEdit()
                  }}
                  disabled={editRefining}
                />
                <Button
                  size="sm"
                  variant="outline"
                  className="w-full"
                  onClick={handleRefineEdit}
                  disabled={editRefining || !editRefine.trim()}
                >
                  {editRefining ? (
                    <span className="flex items-center gap-2">
                      <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-current border-t-transparent" />
                      Updating…
                    </span>
                  ) : (
                    'Update estimate'
                  )}
                </Button>
              </div>
            )}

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

            {/* Save to library (only when adding, not editing) */}
            {!isEdit && (
              showSaveToLib ? (
                <div className="rounded-md border border-border bg-muted/30 p-3 space-y-2">
                  <p className="text-xs font-medium text-muted-foreground">Save to my meals</p>
                  <Input
                    placeholder="Meal name"
                    value={saveLibName}
                    onChange={(e) => setSaveLibName(e.target.value)}
                    autoFocus
                  />
                  <div className="flex gap-2">
                    <Button
                      size="sm"
                      className="flex-1"
                      disabled={savingToLib || !saveLibName.trim()}
                      onClick={() =>
                        handleSaveToLib(
                          saveLibName,
                          manualPayload.calories,
                          manualPayload.protein_g,
                          manualPayload.carbs_g,
                          manualPayload.fat_g,
                        )
                      }
                    >
                      {savingToLib ? 'Saving…' : 'Save'}
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => setShowSaveToLib(false)}>
                      Cancel
                    </Button>
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  className="text-xs text-muted-foreground hover:text-foreground underline-offset-2 hover:underline transition-colors disabled:opacity-40 disabled:pointer-events-none"
                  disabled={!canSaveManual}
                  onClick={() => {
                    setSaveLibName(manualPayload.description.slice(0, 60))
                    setShowSaveToLib(true)
                  }}
                >
                  + Save to my meals
                </button>
              )
            )}

            <div className="space-y-2 pt-2">
              <Button
                className="w-full"
                size="lg"
                onClick={handleSaveManual}
                disabled={saving || editRefining || !canSaveManual}
              >
                {saving ? 'Saving…' : isEdit ? 'Update entry' : 'Log it'}
              </Button>
              {isEdit && (
                <Button
                  variant="destructive"
                  className="w-full"
                  onClick={handleDelete}
                  disabled={deleting || editRefining}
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
