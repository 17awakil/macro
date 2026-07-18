'use client'

import { useState, useMemo, useTransition } from 'react'
import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  ReferenceLine,
} from 'recharts'
import { format, parseISO, addWeeks } from 'date-fns'
import { Settings, TrendingDown, TrendingUp, Minus } from 'lucide-react'
import Link from 'next/link'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { logWeight } from '@/app/actions/weight-log'
import { toast } from 'sonner'
import type { Profile, WeightLog, Goal } from '@/lib/types'

const AMBER = 'oklch(0.78 0.15 75)'
const RED = 'oklch(0.65 0.22 25)'
const BLUE = 'oklch(0.62 0.12 230)'
const GRID = 'oklch(1 0 0 / 6%)'
const TICK = 'oklch(0.5 0 0)'

const RANGES = [
  { label: '30D', days: 30 },
  { label: '90D', days: 90 },
  { label: 'All', days: 0 },
]

// ─── Calculations ─────────────────────────────────────────────

function movingAverage(
  logs: WeightLog[],
  window: number,
): { date: string; ma: number }[] {
  return logs.map((log, i) => {
    const start = Math.max(0, i - window + 1)
    const slice = logs.slice(start, i + 1)
    const avg = slice.reduce((s, l) => s + Number(l.weight_kg), 0) / slice.length
    return { date: log.logged_at, ma: Math.round(avg * 100) / 100 }
  })
}

function linearSlope(
  points: { x: number; y: number }[],
): number | null {
  const n = points.length
  if (n < 2) return null
  const sumX = points.reduce((s, p) => s + p.x, 0)
  const sumY = points.reduce((s, p) => s + p.y, 0)
  const sumXY = points.reduce((s, p) => s + p.x * p.y, 0)
  const sumX2 = points.reduce((s, p) => s + p.x * p.x, 0)
  const denom = n * sumX2 - sumX * sumX
  if (denom === 0) return null
  return (n * sumXY - sumX * sumY) / denom
}

interface Projection {
  weeklyRateKg: number
  projectedDate: Date | null
  // Goal-relative: on_track = progressing toward goal (or holding steady when
  // maintaining); stalled = too flat to make progress; wrong_way = moving away
  // from the goal (or drifting when maintaining).
  status: 'on_track' | 'stalled' | 'wrong_way' | 'at_goal' | 'no_data'
}

// kg/wk below which movement is treated as "flat" (noise, not real progress).
const FLAT_RATE = 0.05

function buildProjection(
  logs: WeightLog[],
  goalWeightKg: number | null,
  goal: Goal,
): Projection {
  if (logs.length < 2) return { weeklyRateKg: 0, projectedDate: null, status: 'no_data' }

  // Use up to last 28 logged entries, but x = actual days elapsed (not array index)
  const recent = logs.slice(-28)
  const t0 = new Date(recent[0].logged_at + 'T12:00:00Z').getTime()
  const points = recent.map((l) => ({
    x: (new Date(l.logged_at + 'T12:00:00Z').getTime() - t0) / 86_400_000,
    y: Number(l.weight_kg),
  }))

  const slopePerDay = linearSlope(points) // kg per day
  if (slopePerDay === null) return { weeklyRateKg: 0, projectedDate: null, status: 'no_data' }

  const weeklyRateKg = Math.round(slopePerDay * 7 * 100) / 100
  const latestWeight = Number(logs[logs.length - 1].weight_kg)

  // Maintaining has no target weight to reach — success is simply holding steady.
  if (goal === 'maintain') {
    const status = Math.abs(weeklyRateKg) <= FLAT_RATE * 2 ? 'on_track' : 'wrong_way'
    return { weeklyRateKg, projectedDate: null, status }
  }

  // Desired direction of travel: down for a cut, up for a bulk.
  const dir = goal === 'gain' ? 1 : -1
  const towardRate = weeklyRateKg * dir // > 0 means moving toward the goal

  // Reached the goal weight in the desired direction?
  if (goalWeightKg != null && (goalWeightKg - latestWeight) * dir <= 0) {
    return { weeklyRateKg, projectedDate: null, status: 'at_goal' }
  }

  // Not meaningfully moving toward the goal.
  if (towardRate <= FLAT_RATE) {
    return {
      weeklyRateKg,
      projectedDate: null,
      status: towardRate < -FLAT_RATE ? 'wrong_way' : 'stalled',
    }
  }

  // Moving toward the goal — project a date if a target weight is set.
  let projectedDate: Date | null = null
  if (goalWeightKg != null) {
    const weeksNeeded = Math.abs(goalWeightKg - latestWeight) / Math.abs(weeklyRateKg)
    projectedDate = addWeeks(new Date(), weeksNeeded)
  }

  return { weeklyRateKg, projectedDate, status: 'on_track' }
}

// ─── Main component ───────────────────────────────────────────

interface ChartPoint {
  date: string
  label: string
  weight_kg: number | null
  ma: number | null
}

export function WeightClient({
  logs,
  profile,
}: {
  logs: WeightLog[]
  profile: Profile | null
}) {
  const today = new Date().toISOString().slice(0, 10)
  const latestWeight = logs.length > 0 ? Number(logs[logs.length - 1].weight_kg) : null

  const [weightInput, setWeightInput] = useState(
    latestWeight != null ? String(latestWeight) : '',
  )
  const [rangeDays, setRangeDays] = useState(90)
  const [isPending, startTransition] = useTransition()

  const goalWeight = profile?.goal_weight_kg ? Number(profile.goal_weight_kg) : null
  const goal: Goal = profile?.goal ?? 'lose'

  // 7-day moving average over all logs
  const maAll = useMemo(() => movingAverage(logs, 7), [logs])

  // Filter logs to the selected range
  const visibleLogs = useMemo(() => {
    if (rangeDays === 0) return logs
    const cutoff = new Date()
    cutoff.setUTCDate(cutoff.getUTCDate() - rangeDays)
    const cutoffStr = cutoff.toISOString().slice(0, 10)
    return logs.filter((l) => l.logged_at >= cutoffStr)
  }, [logs, rangeDays])

  // Build a complete day-by-day array for the visible range
  const chartData = useMemo<ChartPoint[]>(() => {
    if (visibleLogs.length === 0) return []

    const weightByDate = new Map<string, number>()
    for (const l of visibleLogs) weightByDate.set(l.logged_at, Number(l.weight_kg))

    const maByDate = new Map<string, number>()
    for (const m of maAll) maByDate.set(m.date, m.ma)

    // Span from first visible log to today
    const start = new Date(visibleLogs[0].logged_at + 'T12:00:00Z')
    const end = new Date(today + 'T12:00:00Z')
    const points: ChartPoint[] = []
    const cur = new Date(start)
    while (cur <= end) {
      const d = cur.toISOString().slice(0, 10)
      points.push({
        date: d,
        label: format(parseISO(d), 'MMM d'),
        weight_kg: weightByDate.get(d) ?? null,
        ma: maByDate.get(d) ?? null,
      })
      cur.setUTCDate(cur.getUTCDate() + 1)
    }
    return points
  }, [visibleLogs, maAll, today])

  // Tick interval for x-axis
  const tickInterval = useMemo(() => {
    const n = chartData.length
    return Math.max(0, Math.floor(n / 6) - 1)
  }, [chartData])

  // Y-axis domain: pad ±1 kg around the range of data
  const yDomain = useMemo<[number | string, number | string]>(() => {
    const weights = visibleLogs.map((l) => Number(l.weight_kg))
    if (weights.length === 0) return ['auto', 'auto']
    const min = Math.min(...weights)
    const max = Math.max(...weights)
    const pad = Math.max(0.5, (max - min) * 0.15)
    return [
      Math.floor((min - pad) * 2) / 2,
      Math.ceil((max + pad) * 2) / 2,
    ]
  }, [visibleLogs])

  // Summary stats
  const oneWeekAgo = useMemo(() => {
    const d = new Date()
    d.setUTCDate(d.getUTCDate() - 7)
    return d.toISOString().slice(0, 10)
  }, [])

  const weightLastWeek = useMemo(() => {
    const nearby = logs.filter((l) => l.logged_at <= oneWeekAgo)
    return nearby.length > 0 ? Number(nearby[nearby.length - 1].weight_kg) : null
  }, [logs, oneWeekAgo])

  const weeklyChange =
    latestWeight != null && weightLastWeek != null
      ? Math.round((latestWeight - weightLastWeek) * 100) / 100
      : null

  const latestMA =
    maAll.length > 0 ? maAll[maAll.length - 1].ma : null

  const projection = useMemo(
    () => buildProjection(logs, goalWeight, goal),
    [logs, goalWeight, goal],
  )

  async function handleLog() {
    const kg = parseFloat(weightInput)
    if (isNaN(kg) || kg < 20 || kg > 400) {
      toast.error('Enter a valid weight between 20–400 kg')
      return
    }
    startTransition(async () => {
      try {
        await logWeight(kg)
        toast.success(`${kg} kg logged`)
      } catch (err) {
        toast.error('Failed to log weight', { description: String(err) })
      }
    })
  }

  return (
    <div className="max-w-lg mx-auto px-4 pb-28">
      {/* Header */}
      <div className="flex items-center justify-between pt-5 pb-4">
        <h1 className="font-mono font-bold text-lg leading-none" style={{ color: AMBER }}>
          Weight
        </h1>
        <Link href="/settings">
          <Button variant="ghost" size="icon" className="text-muted-foreground h-8 w-8">
            <Settings className="size-4" />
          </Button>
        </Link>
      </div>

      {/* Quick log */}
      <div className="flex gap-2 mb-6">
        <Input
          type="number"
          inputMode="decimal"
          step="0.1"
          min="20"
          max="400"
          placeholder="kg"
          value={weightInput}
          onChange={(e) => setWeightInput(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') handleLog() }}
          className="font-mono text-lg h-12"
        />
        <Button
          size="lg"
          className="h-12 px-6 shrink-0"
          onClick={handleLog}
          disabled={isPending}
          style={{ backgroundColor: AMBER, color: '#111' }}
        >
          {isPending ? 'Saving…' : 'Log'}
        </Button>
      </div>

      {/* Stats row */}
      {latestWeight != null && (
        <div className="grid grid-cols-3 gap-px rounded-xl overflow-hidden border border-border/40 mb-6">
          <StatCell
            label="Latest"
            value={`${latestWeight}`}
            unit="kg"
            accent
          />
          <StatCell
            label="7-day avg"
            value={latestMA != null ? `${latestMA}` : '—'}
            unit={latestMA != null ? 'kg' : ''}
            center
          />
          <StatCell
            label="vs last week"
            value={
              weeklyChange != null
                ? `${weeklyChange > 0 ? '+' : ''}${weeklyChange}`
                : '—'
            }
            unit={weeklyChange != null ? 'kg' : ''}
            color={
              weeklyChange == null
                ? undefined
                : weeklyChange < 0
                  ? AMBER
                  : weeklyChange > 0
                    ? RED
                    : undefined
            }
          />
        </div>
      )}

      {/* Chart */}
      {logs.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border/40 py-16 text-center mb-6">
          <p className="text-sm text-muted-foreground">No weight logged yet</p>
          <p className="text-xs text-muted-foreground/60 mt-1">
            Enter your weight above to get started
          </p>
        </div>
      ) : (
        <div className="mb-6">
          {/* Range selector */}
          <div className="flex items-center justify-between mb-3">
            <div>
              <p className="text-xs font-medium text-muted-foreground uppercase tracking-wider">
                Weight over time
              </p>
              <p className="text-[10px] text-muted-foreground/60 mt-0.5">
                solid = readings · dashed = 7-day avg
              </p>
            </div>
            <div className="flex gap-1">
              {RANGES.map((r) => (
                <button
                  key={r.label}
                  onClick={() => setRangeDays(r.days)}
                  className="px-2.5 py-1 rounded-full text-xs font-medium transition-colors"
                  style={
                    rangeDays === r.days
                      ? { backgroundColor: AMBER, color: '#111' }
                      : { color: TICK, border: '1px solid oklch(1 0 0 / 12%)' }
                  }
                >
                  {r.label}
                </button>
              ))}
            </div>
          </div>

          <div className="rounded-xl border border-border/40 bg-card p-3">
            <ResponsiveContainer width="100%" height={220}>
              <LineChart data={chartData} margin={{ top: 4, right: 4, left: -20, bottom: 0 }}>
                <CartesianGrid vertical={false} stroke={GRID} />
                <XAxis
                  dataKey="label"
                  tick={{ fill: TICK, fontSize: 10 }}
                  axisLine={false}
                  tickLine={false}
                  interval={tickInterval}
                />
                <YAxis
                  tick={{ fill: TICK, fontSize: 10 }}
                  axisLine={false}
                  tickLine={false}
                  width={56}
                  domain={yDomain}
                  tickFormatter={(v: number) => `${v} kg`}
                />
                {goalWeight != null && (
                  <ReferenceLine
                    y={goalWeight}
                    stroke={AMBER}
                    strokeDasharray="4 4"
                    strokeOpacity={0.5}
                    label={{
                      value: `goal ${goalWeight}kg`,
                      position: 'insideTopRight',
                      fill: AMBER,
                      fontSize: 9,
                      opacity: 0.7,
                    }}
                  />
                )}
                <Tooltip content={<WeightTooltip />} cursor={{ stroke: 'oklch(1 0 0 / 12%)', strokeWidth: 1 }} />
                {/* Actual readings */}
                <Line
                  dataKey="weight_kg"
                  stroke={BLUE}
                  strokeWidth={1.5}
                  dot={{ r: 3, fill: BLUE, strokeWidth: 0 }}
                  activeDot={{ r: 4, fill: BLUE }}
                  connectNulls={false}
                />
                {/* 7-day moving average */}
                <Line
                  dataKey="ma"
                  stroke={AMBER}
                  strokeWidth={2}
                  strokeDasharray="5 3"
                  dot={false}
                  activeDot={false}
                  connectNulls
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>
      )}

      {/* Projection card */}
      {logs.length >= 2 && <ProjectionCard projection={projection} goalWeight={goalWeight} goal={goal} />}
    </div>
  )
}

// ─── Sub-components ───────────────────────────────────────────

function StatCell({
  label,
  value,
  unit,
  center,
  accent,
  color,
}: {
  label: string
  value: string
  unit?: string
  center?: boolean
  accent?: boolean
  color?: string
}) {
  return (
    <div className={`bg-card px-3 py-3 ${center ? 'border-x border-border/40' : ''}`}>
      <p className="text-[10px] text-muted-foreground uppercase tracking-wider mb-0.5 leading-none">
        {label}
      </p>
      <p
        className="font-mono font-bold text-lg tabular-nums leading-none"
        style={{ color: color ?? (accent ? AMBER : undefined) }}
      >
        {value}
      </p>
      {unit && <p className="text-[10px] text-muted-foreground mt-0.5">{unit}</p>}
    </div>
  )
}

function ProjectionCard({
  projection,
  goalWeight,
  goal,
}: {
  projection: Projection
  goalWeight: number | null
  goal: Goal
}) {
  const { status, weeklyRateKg, projectedDate } = projection

  if (status === 'no_data') {
    return (
      <div className="rounded-xl border border-border/40 bg-card px-4 py-4">
        <p className="text-sm text-muted-foreground text-center">
          Log at least 2 weight readings to see your projection
        </p>
      </div>
    )
  }

  const rateLabel = `${weeklyRateKg > 0 ? '+' : ''}${weeklyRateKg} kg/wk`
  const gaining = goal === 'gain'
  const maintaining = goal === 'maintain'

  if (status === 'at_goal') {
    const Icon = gaining ? TrendingUp : TrendingDown
    return (
      <div
        className="rounded-xl border px-4 py-4 flex items-start gap-3"
        style={{ borderColor: `${AMBER}40`, backgroundColor: `${AMBER}08` }}
      >
        <Icon className="size-5 mt-0.5 shrink-0" style={{ color: AMBER }} />
        <div>
          <p className="font-medium text-sm">You&apos;ve reached your goal weight!</p>
          <p className="text-xs text-muted-foreground mt-0.5">Current pace: {rateLabel}</p>
        </div>
      </div>
    )
  }

  if (status === 'wrong_way') {
    const Icon = maintaining
      ? weeklyRateKg > 0
        ? TrendingUp
        : TrendingDown
      : gaining
        ? TrendingDown
        : TrendingUp
    const title = maintaining
      ? 'Drifting off maintenance'
      : gaining
        ? 'Not gaining yet'
        : 'Trending in the wrong direction'
    const body = maintaining
      ? `You're averaging ${rateLabel} — drifting from your maintenance weight.`
      : gaining
        ? `You're averaging ${rateLabel}. You're not in a surplus — add calories to build muscle.`
        : `You're averaging ${rateLabel}. Review your food log and check your deficit.`
    return (
      <div
        className="rounded-xl border px-4 py-4 flex items-start gap-3"
        style={{ borderColor: `${RED}40`, backgroundColor: `${RED}08` }}
      >
        <Icon className="size-5 mt-0.5 shrink-0" style={{ color: RED }} />
        <div>
          <p className="font-medium text-sm">{title}</p>
          <p className="text-xs text-muted-foreground mt-1">{body}</p>
          <Link href="/settings">
            <Button size="sm" variant="outline" className="mt-3 h-7 text-xs">
              Adjust target
            </Button>
          </Link>
        </div>
      </div>
    )
  }

  if (status === 'stalled') {
    const title = gaining ? 'Gains have stalled' : 'Your pace has slowed'
    const body = gaining
      ? `Averaging ${rateLabel} over the last few weeks. Consider a slightly bigger surplus or check that your logging is accurate.`
      : `Averaging ${rateLabel} over the last few weeks. Consider tightening your deficit or checking that your food logging is accurate.`
    return (
      <div className="rounded-xl border border-border/50 bg-card px-4 py-4 flex items-start gap-3">
        <Minus className="size-5 mt-0.5 shrink-0 text-muted-foreground" />
        <div>
          <p className="font-medium text-sm">{title}</p>
          <p className="text-xs text-muted-foreground mt-1">{body}</p>
          <Link href="/settings">
            <Button size="sm" variant="outline" className="mt-3 h-7 text-xs">
              Adjust target
            </Button>
          </Link>
        </div>
      </div>
    )
  }

  // on_track
  const Icon = maintaining ? Minus : gaining ? TrendingUp : TrendingDown
  return (
    <div
      className="rounded-xl border px-4 py-4"
      style={{ borderColor: `${AMBER}40`, backgroundColor: `${AMBER}08` }}
    >
      <div className="flex items-start gap-3">
        <Icon className="size-5 mt-0.5 shrink-0" style={{ color: AMBER }} />
        <div className="flex-1">
          <p className="font-medium text-sm">{maintaining ? 'Holding steady' : 'On track'}</p>
          <p className="text-xs text-muted-foreground mt-0.5">Averaging {rateLabel}</p>
        </div>
        <span className="font-mono font-bold text-sm" style={{ color: AMBER }}>
          {rateLabel}
        </span>
      </div>

      {maintaining ? (
        <p className="text-xs text-muted-foreground mt-3">
          Staying within your maintenance range — nice and stable.
        </p>
      ) : projectedDate && goalWeight != null ? (
        <div className="mt-3 pt-3 border-t border-border/30">
          <p className="text-xs text-muted-foreground">Projected to reach</p>
          <p className="font-mono font-bold text-base mt-0.5" style={{ color: AMBER }}>
            {goalWeight} kg &nbsp;·&nbsp; {format(projectedDate, 'MMM d, yyyy')}
          </p>
        </div>
      ) : (
        !goalWeight && (
          <p className="text-xs text-muted-foreground mt-3">
            Set a goal weight in{' '}
            <Link href="/settings" className="underline underline-offset-2">
              Settings
            </Link>{' '}
            to see your projected date.
          </p>
        )
      )}
    </div>
  )
}

function WeightTooltip({
  active,
  payload,
  label,
}: {
  active?: boolean
  payload?: { value: number | null; dataKey: string }[]
  label?: string
}) {
  if (!active || !payload?.length) return null
  const weight = payload.find((p) => p.dataKey === 'weight_kg')?.value
  const ma = payload.find((p) => p.dataKey === 'ma')?.value
  if (weight == null && ma == null) return null
  return (
    <div className="rounded-lg border border-border/60 bg-popover px-3 py-2 text-xs shadow-lg">
      <p className="text-muted-foreground mb-1">{label}</p>
      {weight != null && (
        <p className="font-mono font-bold" style={{ color: BLUE }}>
          {weight} kg
        </p>
      )}
      {ma != null && (
        <p className="text-muted-foreground mt-0.5">7-day avg {ma} kg</p>
      )}
    </div>
  )
}
