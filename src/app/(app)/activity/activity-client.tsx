'use client'

import { useState } from 'react'
import { Plus, Trash2, Flame } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { DateNav } from '@/components/DateNav'
import { ActivityLogSheet } from '@/components/ActivityLogSheet'
import { deleteActivityLog } from '@/app/actions/activity-log'
import { ACTIVITY_LABELS, calculateActivityCalories, calculateStepCalories, formatPace, MET_VALUES } from '@/lib/calc/activity'
import { toast } from 'sonner'
import type { ActivityLog, ActivityPreset } from '@/lib/types'
import Link from 'next/link'
import { Settings } from 'lucide-react'

const AMBER = 'oklch(0.78 0.15 75)'

interface ActivityClientProps {
  activities: ActivityLog[]
  presets: ActivityPreset[]
  weightKg: number | null
  selectedDate: string
}

export function ActivityClient({ activities, presets, weightKg, selectedDate }: ActivityClientProps) {
  const [sheetOpen, setSheetOpen] = useState(false)
  const [selectedPreset, setSelectedPreset] = useState<ActivityPreset | null>(null)
  const [editActivity, setEditActivity] = useState<ActivityLog | null>(null)

  const todayStr = new Date().toLocaleDateString('en-CA')
  const isToday = selectedDate === todayStr

  const totalBurned = activities.reduce((sum, a) => sum + Number(a.calories_burned), 0)

  function openCustom() {
    setSelectedPreset(null)
    setEditActivity(null)
    setSheetOpen(true)
  }

  function openPreset(preset: ActivityPreset) {
    setEditActivity(null)
    setSelectedPreset(preset)
    setSheetOpen(true)
  }

  function openEdit(activity: ActivityLog) {
    setSelectedPreset(null)
    setEditActivity(activity)
    setSheetOpen(true)
  }

  async function handleDelete(activity: ActivityLog) {
    try {
      await deleteActivityLog(activity.id)
      toast.success('Activity removed')
    } catch (err) {
      toast.error('Failed to remove', { description: String(err) })
    }
  }

  return (
    <>
      <div className="max-w-lg mx-auto px-4">
        {/* Header */}
        <div className="flex items-center justify-between pt-5 pb-2">
          <h1 className="font-mono font-bold text-lg leading-none" style={{ color: AMBER }}>
            Activity
          </h1>
          <Link href="/settings">
            <Button variant="ghost" size="icon" className="text-muted-foreground h-8 w-8">
              <Settings className="size-4" />
            </Button>
          </Link>
        </div>

        {/* Date nav */}
        <div
          className={`flex justify-center mb-5 rounded-xl py-1 ${
            !isToday ? 'bg-amber-500/8 border border-amber-500/20' : ''
          }`}
        >
          <DateNav selectedDate={selectedDate} basePath="/activity" />
        </div>

        {/* Quick-log presets */}
        {presets.length > 0 ? (
          <section className="mb-6">
            <h2 className="text-xs font-medium text-muted-foreground uppercase tracking-wider mb-3">
              Quick log
            </h2>
            <div className="grid grid-cols-2 gap-3">
              {presets.map((preset) => (
                <PresetTile
                  key={preset.id}
                  preset={preset}
                  weightKg={weightKg}
                  onTap={openPreset}
                />
              ))}
            </div>
          </section>
        ) : (
          <section className="mb-6">
            <div className="rounded-xl border border-dashed border-border/50 py-8 px-4 text-center">
              <Flame className="size-8 mx-auto mb-2 text-muted-foreground/30" />
              <p className="text-sm font-medium mb-1">No quick-log presets yet</p>
              <p className="text-xs text-muted-foreground mb-4">
                Add presets in Settings for one-tap activity logging
              </p>
              <Link href="/settings">
                <Button size="sm" variant="outline">
                  Go to Settings
                </Button>
              </Link>
            </div>
          </section>
        )}

        {/* Today's activity log */}
        <section className="mb-28">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-xs font-medium text-muted-foreground uppercase tracking-wider">
              {isToday ? "Today's log" : 'Log'}
            </h2>
            {totalBurned > 0 && (
              <span className="text-xs font-mono tabular-nums" style={{ color: AMBER }}>
                {Math.round(totalBurned)} kcal burned
              </span>
            )}
          </div>

          {activities.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-12 text-center">
              <p className="text-muted-foreground text-sm">Nothing logged yet</p>
              <p className="text-muted-foreground/60 text-xs mt-1">
                Tap a preset or <span className="font-mono">+</span> to add an activity
              </p>
            </div>
          ) : (
            <div className="space-y-2">
              {activities.map((a) => (
                <ActivityCard key={a.id} activity={a} onEdit={openEdit} onDelete={handleDelete} />
              ))}
            </div>
          )}
        </section>
      </div>

      {/* FAB */}
      <button
        onClick={openCustom}
        className="fixed bottom-[72px] right-4 z-40 h-14 w-14 rounded-full flex items-center justify-center shadow-xl active:scale-95 transition-transform"
        style={{ backgroundColor: AMBER }}
        aria-label="Log activity"
      >
        <Plus className="size-6" style={{ color: '#111' }} strokeWidth={3} />
      </button>

      <ActivityLogSheet
        isOpen={sheetOpen}
        onOpenChange={setSheetOpen}
        preset={selectedPreset}
        editActivity={editActivity}
        weightKg={weightKg}
        logDate={selectedDate}
      />
    </>
  )
}

function PresetTile({
  preset,
  weightKg,
  onTap,
}: {
  preset: ActivityPreset
  weightKg: number | null
  onTap: (preset: ActivityPreset) => void
}) {
  const met = preset.met_value ?? MET_VALUES[preset.activity_type] ?? null
  const dur = preset.default_duration_min

  let estCalories: number | null = null
  if (met && dur && weightKg) {
    estCalories = calculateActivityCalories(met, weightKg, dur)
  } else if (preset.activity_type === 'steps' && dur && weightKg) {
    estCalories = calculateStepCalories(dur, weightKg)
  }

  return (
    <button
      onClick={() => onTap(preset)}
      className="rounded-xl border border-border/50 bg-card p-4 text-left active:scale-[0.97] transition-transform hover:border-border"
    >
      <p className="font-medium text-sm leading-snug mb-1">{preset.label}</p>
      <p className="text-xs text-muted-foreground">
        {dur ? `${dur} min` : 'tap to log'}
        {estCalories ? ` · ~${estCalories} kcal` : ''}
      </p>
    </button>
  )
}

function ActivityCard({
  activity,
  onEdit,
  onDelete,
}: {
  activity: ActivityLog
  onEdit: (a: ActivityLog) => void
  onDelete: (a: ActivityLog) => void
}) {
  const label = ACTIVITY_LABELS[activity.activity_type] ?? activity.activity_type
  const meta: string[] = []
  if (activity.duration_min) meta.push(`${activity.duration_min} min`)
  if (activity.distance_km) meta.push(`${activity.distance_km} km`)
  const pace =
    activity.distance_km && activity.duration_min
      ? formatPace(Number(activity.distance_km), Number(activity.duration_min))
      : null
  if (pace) meta.push(pace)
  if (activity.steps) meta.push(`${activity.steps.toLocaleString()} steps`)
  if (activity.flights) meta.push(`${activity.flights} flights`)
  if (activity.intensity) meta.push(activity.intensity.replace('_', ' '))

  return (
    <div className="flex items-center gap-3 rounded-xl border border-border/40 bg-card px-4 py-3">
      <button
        type="button"
        onClick={() => onEdit(activity)}
        className="flex-1 min-w-0 text-left active:opacity-70 transition-opacity"
        aria-label="Edit activity"
      >
        <p className="font-medium text-sm">{label}</p>
        {(meta.length > 0 || activity.note) && (
          <p className="text-xs text-muted-foreground mt-0.5">
            {[...meta, activity.note].filter(Boolean).join(' · ')}
          </p>
        )}
      </button>
      <div className="flex items-center gap-3 shrink-0">
        <button
          type="button"
          onClick={() => onEdit(activity)}
          className="font-mono font-bold tabular-nums text-sm active:opacity-70 transition-opacity"
          aria-label="Edit activity"
        >
          {Math.round(Number(activity.calories_burned))} kcal
        </button>
        <button
          onClick={() => onDelete(activity)}
          className="text-muted-foreground/50 hover:text-destructive transition-colors p-1"
          aria-label="Remove activity"
        >
          <Trash2 className="size-4" />
        </button>
      </div>
    </div>
  )
}
