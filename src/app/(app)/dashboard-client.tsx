'use client'

import { useState } from 'react'
import Link from 'next/link'
import { Settings, Plus, Flame, ClipboardCheck, Sparkles } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { CalorieRing } from '@/components/CalorieRing'
import { MealCard } from '@/components/MealCard'
import { FoodLogSheet } from '@/components/FoodLogSheet'
import { CoachSheet } from '@/components/CoachSheet'
import { DateNav } from '@/components/DateNav'
import { ACTIVITY_LABELS, formatPace } from '@/lib/calc/activity'
import type { FoodLog, SavedMeal, Goal, ActivityLog } from '@/lib/types'
import type { MacroProgress } from '@/lib/calc/macros'

const AMBER = 'oklch(0.78 0.15 75)'
const RED = 'oklch(0.65 0.22 25)'

interface DashboardClientProps {
  logs: FoodLog[]
  remaining: number
  dailyTarget: number
  baseTarget: number
  activityCredit: number
  maintenanceKcal: number
  bmr: number
  goal: Goal
  activityLogs: ActivityLog[]
  caloriesIn: number
  caloriesOut: number
  proteinProgress: MacroProgress
  carbsProgress: MacroProgress
  fatProgress: MacroProgress
  missingFields: string[]
  selectedDate: string
  savedMeals: SavedMeal[]
}

export function DashboardClient({
  logs,
  remaining,
  dailyTarget,
  baseTarget,
  activityCredit,
  maintenanceKcal,
  bmr,
  goal,
  activityLogs,
  caloriesIn,
  caloriesOut,
  proteinProgress,
  carbsProgress,
  fatProgress,
  missingFields,
  selectedDate,
  savedMeals,
}: DashboardClientProps) {
  const [sheetOpen, setSheetOpen] = useState(false)
  const [coachOpen, setCoachOpen] = useState(false)
  const [editLog, setEditLog] = useState<FoodLog | null>(null)

  const todayStr = new Date().toLocaleDateString('en-CA')
  const isToday = selectedDate === todayStr

  // Plain-text daily summary for pasting into ChatGPT (or anywhere) to validate.
  function buildSummary(): string {
    const dateLabel = new Date(selectedDate + 'T12:00:00').toLocaleDateString(undefined, {
      weekday: 'short',
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    })
    const baseline = Math.round(maintenanceKcal - activityCredit)
    const deficit = Math.round(maintenanceKcal - dailyTarget) // >0 deficit, <0 surplus
    const L: string[] = []
    L.push(`Daily nutrition & activity summary — ${dateLabel}`)
    L.push('')
    L.push('TARGETS & ENERGY (app-calculated)')
    L.push(`- BMR: ${Math.round(bmr)} kcal`)
    L.push(`- Sedentary baseline (BMR x1.2): ${baseline} kcal`)
    if (activityCredit > 0) {
      L.push(
        `- Activity credit today: +${Math.round(activityCredit)} kcal (confidence-adjusted from ${Math.round(caloriesOut)} kcal burned)`,
      )
    }
    L.push(`- TDEE (maintenance incl. activity): ${Math.round(maintenanceKcal)} kcal`)
    const goalLine =
      deficit > 0
        ? `${goal} — ${deficit} kcal/day deficit`
        : deficit < 0
          ? `${goal} — ${Math.abs(deficit)} kcal/day surplus`
          : `${goal} — eating at maintenance`
    L.push(`- Goal: ${goalLine}`)
    L.push(`- Calorie target: ${Math.round(dailyTarget)} kcal`)
    L.push(
      `- Macro targets: Protein ${Math.round(proteinProgress.target)} g, Carbs ${Math.round(carbsProgress.target)} g, Fat ${Math.round(fatProgress.target)} g`,
    )
    L.push('')
    L.push(`FOOD LOGGED — ${logs.length} item(s), ${Math.round(caloriesIn)} kcal`)
    logs.forEach((f, i) => {
      const time = new Date(f.logged_at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
      const conf = f.ai_confidence ? `, ${f.ai_confidence} confidence` : ''
      const fiber = f.fiber_g ? `, fiber ${Math.round(Number(f.fiber_g))}g` : ''
      L.push(
        `${i + 1}. ${f.description} — ${Math.round(Number(f.calories))} kcal (P ${Math.round(Number(f.protein_g))}g, C ${Math.round(Number(f.carbs_g))}g, F ${Math.round(Number(f.fat_g))}g${fiber}) [${time}${conf}]`,
      )
    })
    L.push(
      `Totals: ${Math.round(caloriesIn)} kcal, Protein ${Math.round(proteinProgress.current)} g, Carbs ${Math.round(carbsProgress.current)} g, Fat ${Math.round(fatProgress.current)} g`,
    )
    L.push('')
    L.push(`ACTIVITY LOGGED — ${activityLogs.length} item(s), ${Math.round(caloriesOut)} kcal burned`)
    activityLogs.forEach((a, i) => {
      const label = ACTIVITY_LABELS[a.activity_type] ?? a.activity_type
      const meta: string[] = []
      if (a.duration_min) meta.push(`${a.duration_min} min`)
      if (a.distance_km) meta.push(`${a.distance_km} km`)
      const pace =
        a.distance_km && a.duration_min
          ? formatPace(Number(a.distance_km), Number(a.duration_min))
          : null
      if (pace) meta.push(pace)
      if (a.steps) meta.push(`${a.steps.toLocaleString()} steps`)
      if (a.flights) meta.push(`${a.flights} flights`)
      if (a.intensity) meta.push(a.intensity.replace('_', ' '))
      if (a.note) meta.push(a.note)
      const metaStr = meta.length ? ` (${meta.join(', ')})` : ''
      L.push(`${i + 1}. ${label}${metaStr} — ${Math.round(Number(a.calories_burned))} kcal`)
    })
    L.push('')
    L.push('DAY BALANCE')
    L.push(`- Calories in: ${Math.round(caloriesIn)}`)
    L.push(`- Calories out (raw): ${Math.round(caloriesOut)}`)
    L.push(
      `- vs target (${Math.round(dailyTarget)}): ${targetBalance > 0 ? '+' : ''}${targetBalance} (${targetBalance > 0 ? 'over budget' : targetBalance < 0 ? 'under budget' : 'on target'})`,
    )
    L.push(
      `- vs TDEE (${Math.round(maintenanceKcal)}): ${tdeeBalance > 0 ? '+' : ''}${tdeeBalance} (${tdeeBalance < 0 ? 'real deficit' : tdeeBalance > 0 ? 'real surplus' : 'maintenance'})`,
    )
    L.push('')
    L.push('Please sanity-check these calorie and macro estimates and the assumptions behind them.')
    return L.join('\n')
  }

  async function handleCopySummary() {
    try {
      await navigator.clipboard.writeText(buildSummary())
      toast.success('Summary copied — paste into ChatGPT to validate')
    } catch {
      toast.error('Could not copy to clipboard')
    }
  }

  function openAdd() {
    setEditLog(null)
    setSheetOpen(true)
  }

  function openEdit(log: FoodLog) {
    setEditLog(log)
    setSheetOpen(true)
  }

  const net = caloriesIn - caloriesOut

  // Two deltas shown under the ring:
  //  · vs target — over/under the day's budget (same signal as the ring)
  //  · vs TDEE   — the real deficit/surplus, since the target embeds the deficit
  const targetBalance = Math.round(caloriesIn - dailyTarget)
  const tdeeBalance = Math.round(caloriesIn - maintenanceKcal)
  const tdeeOnPlan =
    goal === 'gain'
      ? tdeeBalance > 0
      : goal === 'maintain'
        ? Math.abs(tdeeBalance) <= 150
        : tdeeBalance < 0

  return (
    <>
      <div className="max-w-lg mx-auto px-4">
        {/* Header */}
        <div className="flex items-center justify-between pt-5 pb-2">
          <h1 className="font-mono font-bold text-lg leading-none" style={{ color: AMBER }}>
            Macro
          </h1>
          <div className="flex items-center gap-1">
            <Link href="/settings">
              <Button variant="ghost" size="icon" className="text-muted-foreground h-8 w-8">
                <Settings className="size-4" />
              </Button>
            </Link>
          </div>
        </div>

        {/* Date nav */}
        <div
          className={`flex justify-center mb-3 rounded-xl py-1 ${
            !isToday ? 'bg-amber-500/8 border border-amber-500/20' : ''
          }`}
        >
          <DateNav selectedDate={selectedDate} />
        </div>

        {missingFields.length > 0 ? (
          /* ── Incomplete profile empty state ── */
          <div className="flex flex-col items-center justify-center py-10 text-center gap-4">
            <div className="w-32 h-32 rounded-full border-2 border-dashed border-border/50 flex items-center justify-center">
              <span className="text-4xl font-mono text-muted-foreground/30">?</span>
            </div>
            <div className="space-y-1">
              <p className="font-medium">Complete your profile to see your daily targets</p>
              <p className="text-xs text-muted-foreground">
                Still needed: {missingFields.join(', ')}
              </p>
            </div>
            <Link href="/settings">
              <Button size="sm">Go to Settings</Button>
            </Link>
          </div>
        ) : (
          <>
            {/* Calorie ring */}
            <div className="flex justify-center mt-4 mb-2">
              <CalorieRing
                remaining={remaining}
                target={dailyTarget}
                consumed={caloriesIn}
                size={220}
              />
            </div>

            {/* Paired deltas: over/under target (budget) and over/under TDEE (real balance) */}
            {maintenanceKcal > 0 && (
              <div className="mb-4">
                <div className="grid grid-cols-2 rounded-xl overflow-hidden border border-border/40 divide-x divide-border/40">
                  <DeltaStat
                    label="vs target"
                    value={targetBalance}
                    descriptor={targetBalance > 0 ? 'over budget' : targetBalance < 0 ? 'under budget' : 'on target'}
                    color={targetBalance > 0 ? RED : AMBER}
                  />
                  <DeltaStat
                    label="vs TDEE"
                    value={tdeeBalance}
                    descriptor={tdeeBalance < 0 ? 'deficit' : tdeeBalance > 0 ? 'surplus' : 'maintenance'}
                    color={tdeeOnPlan ? AMBER : RED}
                  />
                </div>
                {activityCredit > 0 && (
                  <p className="text-center text-[10px] text-muted-foreground/60 tabular-nums mt-1.5">
                    {Math.round(baseTarget)} base + {Math.round(activityCredit)} activity → {Math.round(dailyTarget)} target
                  </p>
                )}
              </div>
            )}

            {/* Macro bars */}
            <div className="space-y-3 mb-5">
              <MacroBar label="Protein" progress={proteinProgress} color={AMBER} />
              <MacroBar label="Carbs" progress={carbsProgress} color="oklch(0.6 0.12 230)" />
              <MacroBar label="Fat" progress={fatProgress} color="oklch(0.65 0.13 55)" />
            </div>
          </>
        )}

        {/* In / Out / Net row */}
        <div className="grid grid-cols-3 gap-px rounded-xl overflow-hidden border border-border/40 mb-6">
          <StatCell label="In" value={Math.round(caloriesIn)} />
          <StatCell label="Out" value={Math.round(caloriesOut)} center />
          {/* Activity is credited to the daily target, so "on track" is intake
              vs. target — not net vs. target (which would count activity twice). */}
          <StatCell
            label="Net"
            value={Math.round(net)}
            accent={dailyTarget > 0 && caloriesIn < dailyTarget}
          />
        </div>

        {/* AI meal coach — needs the day's targets, so hidden until the profile is complete */}
        {missingFields.length === 0 && (
          <button
            type="button"
            onClick={() => setCoachOpen(true)}
            className="w-full mb-6 rounded-xl border border-border/60 bg-card px-4 py-3 flex items-center gap-3 text-left active:scale-[0.99] transition-transform"
          >
            <Sparkles className="size-4 shrink-0" style={{ color: AMBER }} />
            <span className="flex-1 min-w-0">
              <span className="block text-sm font-medium">
                {isToday ? 'What should I eat?' : 'Review this day'}
              </span>
              <span className="block text-xs text-muted-foreground truncate">
                {isToday
                  ? remaining > 0
                    ? `${Math.round(remaining)} kcal and ${Math.max(0, Math.round(proteinProgress.target - proteinProgress.current))}g protein left`
                    : 'You’re over budget — see what still fits'
                  : 'How the day went, and what to change'}
              </span>
            </span>
            <span className="text-xs text-muted-foreground/60">Ask</span>
          </button>
        )}

        {/* Food log for the selected day */}
        <div className="mb-28">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-xs font-medium text-muted-foreground uppercase tracking-wider">
              {isToday ? "Today's log" : 'Log'}
            </h2>
            {missingFields.length === 0 && (logs.length > 0 || activityLogs.length > 0) && (
              <button
                type="button"
                onClick={handleCopySummary}
                className="flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground transition-colors active:scale-95"
              >
                <ClipboardCheck className="size-3.5" />
                Copy summary
              </button>
            )}
          </div>
          {logs.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-16 text-center">
              <p className="text-muted-foreground text-sm">Nothing logged yet</p>
              <p className="text-muted-foreground/60 text-xs mt-1">
                Tap&nbsp;<span className="font-mono">+</span>&nbsp;to add an entry
              </p>
            </div>
          ) : (
            <div className="space-y-2">
              {logs.map((log) => (
                <MealCard key={log.id} log={log} onEdit={openEdit} />
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Log activity secondary button */}
      <Link
        href={`/activity${selectedDate !== todayStr ? `?date=${selectedDate}` : ''}`}
        className="fixed bottom-[72px] right-[76px] z-40 h-10 px-3 rounded-full flex items-center gap-1.5 shadow-lg border border-border/60 bg-card text-muted-foreground text-sm font-medium active:scale-95 transition-transform"
        aria-label="Log activity"
      >
        <Flame className="size-4" />
        Activity
      </Link>

      {/* FAB */}
      <button
        onClick={openAdd}
        className="fixed bottom-[72px] right-4 z-40 h-14 w-14 rounded-full flex items-center justify-center shadow-xl active:scale-95 transition-transform"
        style={{ backgroundColor: AMBER }}
        aria-label="Log food"
      >
        <Plus className="size-6" style={{ color: '#111' }} strokeWidth={3} />
      </button>

      <FoodLogSheet
        isOpen={sheetOpen}
        onOpenChange={setSheetOpen}
        editLog={editLog}
        logDate={selectedDate}
        savedMeals={savedMeals}
      />

      <CoachSheet
        isOpen={coachOpen}
        onOpenChange={setCoachOpen}
        date={selectedDate}
        isToday={isToday}
      />
    </>
  )
}

function MacroBar({
  label,
  progress,
  color,
}: {
  label: string
  progress: MacroProgress
  color: string
}) {
  const isOver = progress.percent >= 100
  return (
    <div>
      <div className="flex justify-between items-baseline mb-1.5">
        <span className="text-xs text-muted-foreground">{label}</span>
        <span className="text-xs font-mono">
          <span className="text-foreground font-medium tabular-nums">
            {Math.round(progress.current)}g
          </span>
          <span className="text-muted-foreground">
            {' '}/ {Math.round(progress.target)}g
          </span>
        </span>
      </div>
      <div className="h-1.5 rounded-full bg-muted overflow-hidden">
        <div
          className="h-full rounded-full transition-all duration-500"
          style={{
            width: `${Math.min(progress.percent, 100)}%`,
            backgroundColor: isOver ? 'oklch(0.65 0.22 25)' : color,
          }}
        />
      </div>
    </div>
  )
}

function DeltaStat({
  label,
  value,
  descriptor,
  color,
}: {
  label: string
  value: number
  descriptor: string
  color: string
}) {
  const display = value === 0 ? '0' : value > 0 ? `+${value}` : `−${Math.abs(value)}`
  return (
    <div className="bg-card px-3 py-2.5 text-center">
      <p className="text-[10px] text-muted-foreground uppercase tracking-wider mb-0.5">{label}</p>
      <p className="font-mono font-bold text-xl tabular-nums leading-none" style={{ color }}>
        {display}
      </p>
      <p className="text-[10px] text-muted-foreground mt-1">{descriptor}</p>
    </div>
  )
}

function StatCell({
  label,
  value,
  center,
  accent,
}: {
  label: string
  value: number
  center?: boolean
  accent?: boolean
}) {
  return (
    <div className={`bg-card px-3 py-3 ${center ? 'border-x border-border/40' : ''}`}>
      <p className="text-[10px] text-muted-foreground uppercase tracking-wider mb-0.5">{label}</p>
      <p
        className="font-mono font-bold text-base tabular-nums leading-none"
        style={accent ? { color: 'oklch(0.78 0.15 75)' } : undefined}
      >
        {value}
      </p>
    </div>
  )
}
