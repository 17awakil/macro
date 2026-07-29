'use client'

import { useState, useMemo } from 'react'
import {
  LineChart,
  Line,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  ReferenceLine,
  Cell,
  LabelList,
} from 'recharts'
import { format, parseISO } from 'date-fns'
import { CALORIE_TARGET_CONSTANTS } from '@/lib/calc/calorie-target'
import type { Goal } from '@/lib/types'

// kcal band around target that still counts as "on plan" when maintaining.
const MAINTAIN_TOLERANCE = 150

// delta = net − target. Whether a day's delta is on-plan depends on the goal:
// losing wants to be at/under target, gaining at/over, maintaining near it.
function deltaOnPlan(delta: number, goal: Goal): boolean {
  if (goal === 'gain') return delta >= 0
  if (goal === 'maintain') return Math.abs(delta) <= MAINTAIN_TOLERANCE
  return delta <= 0
}

// Local YYYY-MM-DD for an instant in the given tz. Defined here (not imported
// from @/lib/date) because that module pulls in next/headers, which can't be
// imported into a client component.
function dateInTimeZone(date: string, tz: string | null): string {
  try {
    return new Date(date).toLocaleDateString('en-CA', tz ? { timeZone: tz } : undefined)
  } catch {
    return new Date(date).toLocaleDateString('en-CA')
  }
}

const AMBER = 'oklch(0.78 0.15 75)'
const RED = 'oklch(0.65 0.22 25)'
const BLUE = 'oklch(0.62 0.12 230)'
const MUTED = 'oklch(0.32 0 0)'
const GRID = 'oklch(1 0 0 / 6%)'
const TICK = 'oklch(0.5 0 0)'

const RANGES = [
  { label: '7D', days: 7 },
  { label: '30D', days: 30 },
  { label: '90D', days: 90 },
]

interface FoodLog {
  logged_at: string
  calories: number
  protein_g: number
}

interface ActivityLog {
  logged_at: string
  activity_type: string
  calories_burned: number
}

interface WeightLog {
  logged_at: string
  weight_kg: number
}

interface DayPoint {
  date: string
  label: string
  index: number
  calories_in: number
  calories_out: number
  net: number | null
  delta: number | null  // net − maintenance; negative = real deficit, positive = real surplus
  protein_g: number | null
  weight_kg: number | null
  trend: number | null
  hasData: boolean
}

interface WindowStat {
  days: number
  logged: number
  avgIn: number | null
  avgOut: number | null
  avgNet: number | null
  avgDelta: number | null // avg (net − maintenance): negative = deficit
  projWeekly: number | null // projected kg/week from avgDelta
  avgProtein: number | null
  proteinHitRate: number | null
  weightChange: number | null // kg, from weight trend endpoints
}

interface TrendsClientProps {
  foodLogs: FoodLog[]
  activityLogs: ActivityLog[]
  weightLogs: WeightLog[]
  maintenanceKcal: number
  proteinTarget: number
  goal: Goal
  tz: string | null
  today: string
}

function linearTrend(
  points: { x: number; y: number }[],
): ((x: number) => number) | null {
  const n = points.length
  if (n < 2) return null
  const sumX = points.reduce((s, p) => s + p.x, 0)
  const sumY = points.reduce((s, p) => s + p.y, 0)
  const sumXY = points.reduce((s, p) => s + p.x * p.y, 0)
  const sumX2 = points.reduce((s, p) => s + p.x * p.x, 0)
  const denom = n * sumX2 - sumX * sumX
  if (denom === 0) return null
  const slope = (n * sumXY - sumX * sumY) / denom
  const intercept = (sumY - slope * sumX) / n
  return (x) => slope * x + intercept
}

function dateLabel(dateStr: string, days: number): string {
  const d = parseISO(dateStr)
  if (days <= 7) return format(d, 'EEE d')
  return format(d, 'MMM d')
}

// Tick interval so the X axis never shows more than ~7 labels
function tickInterval(days: number): number {
  return Math.max(0, Math.floor(days / 7) - 1)
}

export function TrendsClient({
  foodLogs,
  activityLogs,
  weightLogs,
  maintenanceKcal,
  proteinTarget,
  goal,
  tz,
  today,
}: TrendsClientProps) {
  const [days, setDays] = useState(30)

  const data = useMemo<DayPoint[]>(() => {
    const foodByDate = new Map<string, { calories: number; protein_g: number }>()
    for (const log of foodLogs) {
      // Bucket by the user's local calendar day (matches the Today dashboard),
      // not the raw UTC date — otherwise evening meals shift to the next day.
      const date = dateInTimeZone(log.logged_at, tz)
      const prev = foodByDate.get(date) ?? { calories: 0, protein_g: 0 }
      foodByDate.set(date, {
        calories: prev.calories + Number(log.calories),
        protein_g: prev.protein_g + Number(log.protein_g),
      })
    }

    // Credit activity the same way the Today dashboard does: discount steps and
    // workouts by their confidence factors so a day's deficit reads identically
    // on both screens (single-counted, never raw here + adjusted there).
    const activityByDate = new Map<string, number>()
    for (const log of activityLogs) {
      const factor =
        log.activity_type === 'steps'
          ? CALORIE_TARGET_CONSTANTS.STEP_CONFIDENCE_FACTOR
          : CALORIE_TARGET_CONSTANTS.WORKOUT_CONFIDENCE_FACTOR
      activityByDate.set(
        log.logged_at,
        (activityByDate.get(log.logged_at) ?? 0) + Number(log.calories_burned) * factor,
      )
    }

    const weightByDate = new Map<string, number>()
    for (const log of weightLogs) {
      weightByDate.set(log.logged_at, Number(log.weight_kg))
    }

    // Anchor the axis on the user's local "today" and walk back by calendar day.
    const anchor = new Date(today + 'T00:00:00.000Z')
    const points: Omit<DayPoint, 'trend' | 'delta'>[] = []
    for (let i = days - 1; i >= 0; i--) {
      const d = new Date(anchor)
      d.setUTCDate(d.getUTCDate() - i)
      const date = d.toISOString().slice(0, 10)
      const food = foodByDate.get(date)
      const out = activityByDate.get(date) ?? 0
      const weight = weightByDate.get(date) ?? null
      const hasData = !!food
      const calories_in = food?.calories ?? 0
      const net = hasData ? calories_in - out : null
      points.push({
        date,
        label: dateLabel(date, days),
        index: days - 1 - i,
        calories_in,
        calories_out: out,
        net,
        protein_g: hasData ? (food?.protein_g ?? 0) : null,
        weight_kg: weight,
        hasData,
      })
    }

    const weightPoints = points
      .filter((p) => p.weight_kg !== null)
      .map((p) => ({ x: p.index, y: p.weight_kg as number }))

    const trendFn = linearTrend(weightPoints)

    return points.map((p) => ({
      ...p,
      // Real daily energy balance: intake − expenditure = net − maintenance.
      // (net already nets out activity, and expenditure = maintenance + activity,
      // so intake − expenditure reduces to net − sedentary maintenance.)
      delta:
        p.hasData && maintenanceKcal > 0
          ? Math.round((p.net ?? 0) - maintenanceKcal)
          : null,
      trend:
        trendFn !== null && weightPoints.length >= 2
          ? Math.round(trendFn(p.index) * 10) / 10
          : null,
    }))
  }, [foodLogs, activityLogs, weightLogs, days, tz, today, maintenanceKcal])

  const stats = useMemo(() => {
    const logged = data.filter((d) => d.hasData)
    if (logged.length === 0) return null
    const avgNet = logged.reduce((s, d) => s + (d.net ?? 0), 0) / logged.length
    // Signed daily energy balance vs maintenance. Negative = deficit (losing),
    // positive = surplus (gaining). Independent of the target's built-in deficit.
    const avgDelta = maintenanceKcal > 0 ? avgNet - maintenanceKcal : 0
    // Projected weekly weight change (kg): negative = loss, positive = gain.
    const projWeeklyChange = (avgDelta * 7) / 7700

    // Cumulative energy balance across the logged days in this window.
    // Sum of (net − maintenance): negative = net deficit, positive = net surplus.
    const cumulativeDelta = maintenanceKcal > 0 ? logged.reduce((s, d) => s + (d.delta ?? 0), 0) : 0
    // What that energy balance predicts you should have lost/gained (kg).
    const expectedChangeKg = cumulativeDelta / 7700
    // What the scale actually shows over the window, read from the weight trend
    // line endpoints (smooths out day-to-day water-weight noise).
    const trended = data.filter((d) => d.trend !== null)
    const actualChangeKg =
      trended.length >= 2
        ? (trended[trended.length - 1].trend as number) - (trended[0].trend as number)
        : null

    let streak = 0
    for (let i = data.length - 1; i >= 0; i--) {
      if (data[i].hasData) streak++
      else break
    }

    const proteinHits = logged.filter(
      (d) => proteinTarget > 0 && (d.protein_g ?? 0) >= proteinTarget,
    ).length
    const proteinHitRate =
      proteinTarget > 0 && logged.length > 0
        ? Math.round((proteinHits / logged.length) * 100)
        : null

    return {
      daysLogged: logged.length,
      avgDelta: Math.round(avgDelta),
      projWeeklyChange: Math.round(projWeeklyChange * 100) / 100,
      cumulativeDelta: Math.round(cumulativeDelta),
      expectedChangeKg: Math.round(expectedChangeKg * 100) / 100,
      actualChangeKg: actualChangeKg !== null ? Math.round(actualChangeKg * 100) / 100 : null,
      streak,
      proteinHitRate,
    }
  }, [data, maintenanceKcal, proteinTarget])

  // Per-window averages (7/30/90D) computed independently so all three windows
  // can be compared side by side, regardless of the selected chart range.
  const windowStats = useMemo<WindowStat[]>(() => {
    const foodByDate = new Map<string, { calories: number; protein_g: number }>()
    for (const log of foodLogs) {
      const date = dateInTimeZone(log.logged_at, tz)
      const prev = foodByDate.get(date) ?? { calories: 0, protein_g: 0 }
      foodByDate.set(date, {
        calories: prev.calories + Number(log.calories),
        protein_g: prev.protein_g + Number(log.protein_g),
      })
    }

    const activityByDate = new Map<string, number>()
    for (const log of activityLogs) {
      const factor =
        log.activity_type === 'steps'
          ? CALORIE_TARGET_CONSTANTS.STEP_CONFIDENCE_FACTOR
          : CALORIE_TARGET_CONSTANTS.WORKOUT_CONFIDENCE_FACTOR
      activityByDate.set(
        log.logged_at,
        (activityByDate.get(log.logged_at) ?? 0) + Number(log.calories_burned) * factor,
      )
    }

    const weightByDate = new Map<string, number>()
    for (const log of weightLogs) {
      weightByDate.set(log.logged_at, Number(log.weight_kg))
    }

    const anchor = new Date(today + 'T00:00:00.000Z')

    function compute(winDays: number): WindowStat {
      let inSum = 0
      let outSum = 0
      let netSum = 0
      let proteinSum = 0
      let deltaSum = 0
      let logged = 0
      let proteinHits = 0
      const weightPts: { x: number; y: number }[] = []

      for (let i = winDays - 1; i >= 0; i--) {
        const d = new Date(anchor)
        d.setUTCDate(d.getUTCDate() - i)
        const date = d.toISOString().slice(0, 10)
        const idx = winDays - 1 - i

        const w = weightByDate.get(date)
        if (w != null) weightPts.push({ x: idx, y: w })

        const food = foodByDate.get(date)
        if (!food) continue
        const out = activityByDate.get(date) ?? 0
        const net = food.calories - out
        inSum += food.calories
        outSum += out
        netSum += net
        proteinSum += food.protein_g
        if (maintenanceKcal > 0) deltaSum += net - maintenanceKcal
        if (proteinTarget > 0 && food.protein_g >= proteinTarget) proteinHits++
        logged++
      }

      const trendFn = linearTrend(weightPts)
      const weightChange =
        trendFn !== null && weightPts.length >= 2
          ? Math.round((trendFn(winDays - 1) - trendFn(0)) * 10) / 10
          : null

      if (logged === 0) {
        return {
          days: winDays,
          logged: 0,
          avgIn: null,
          avgOut: null,
          avgNet: null,
          avgDelta: null,
          projWeekly: null,
          avgProtein: null,
          proteinHitRate: null,
          weightChange,
        }
      }

      const avgDelta = maintenanceKcal > 0 ? Math.round(deltaSum / logged) : null
      return {
        days: winDays,
        logged,
        avgIn: Math.round(inSum / logged),
        avgOut: Math.round(outSum / logged),
        avgNet: Math.round(netSum / logged),
        avgDelta,
        projWeekly:
          avgDelta !== null ? Math.round(((avgDelta * 7) / 7700) * 100) / 100 : null,
        avgProtein: Math.round(proteinSum / logged),
        proteinHitRate:
          proteinTarget > 0 ? Math.round((proteinHits / logged) * 100) : null,
        weightChange,
      }
    }

    return RANGES.map((r) => compute(r.days))
  }, [foodLogs, activityLogs, weightLogs, maintenanceKcal, proteinTarget, tz, today])

  const windowLabel = RANGES.find((r) => r.days === days)?.label ?? `${days}D`

  const hasCalData = data.some((d) => d.hasData)
  const hasWeightData = data.some((d) => d.weight_kg !== null)

  return (
    <div className="max-w-lg mx-auto px-4 pb-28">
      {/* Header */}
      <div className="flex items-center justify-between pt-5 pb-4">
        <h1 className="font-mono font-bold text-lg leading-none" style={{ color: AMBER }}>
          Trends
        </h1>
        <div className="flex gap-1">
          {RANGES.map((r) => (
            <button
              key={r.label}
              onClick={() => setDays(r.days)}
              className="px-3 py-1 rounded-full text-xs font-medium transition-colors"
              style={
                days === r.days
                  ? { backgroundColor: AMBER, color: '#111' }
                  : { color: TICK, border: '1px solid oklch(1 0 0 / 12%)' }
              }
            >
              {r.label}
            </button>
          ))}
        </div>
      </div>

      {/* Averages across all three windows */}
      <div className="mb-6">
        <div className="mb-3">
          <p className="text-xs font-medium text-muted-foreground uppercase tracking-wider">
            Averages
          </p>
          <p className="text-[10px] text-muted-foreground/60 mt-0.5">per logged day</p>
        </div>
        <AveragesTable windows={windowStats} goal={goal} />
      </div>

      {/* Summary stats */}
      {stats ? (
        <div className="grid grid-cols-4 gap-px rounded-xl overflow-hidden border border-border/40 mb-6">
          <StatCell label="Logged" value={`${stats.daysLogged}d`} />
          <StatCell label="Streak" value={`${stats.streak}d`} center />
          {goal === 'gain' ? (
            <StatCell
              label="Avg surplus"
              value={`${stats.avgDelta > 0 ? stats.avgDelta : 0}`}
              unit="kcal"
              center
              accent={stats.avgDelta > 0}
            />
          ) : goal === 'maintain' ? (
            <StatCell
              label="Avg drift"
              value={`${stats.avgDelta > 0 ? '+' : ''}${stats.avgDelta}`}
              unit="kcal"
              center
              accent={Math.abs(stats.avgDelta) <= MAINTAIN_TOLERANCE}
            />
          ) : (
            <StatCell
              label="Avg deficit"
              value={`${stats.avgDelta < 0 ? -stats.avgDelta : 0}`}
              unit="kcal"
              center
              accent={stats.avgDelta < 0}
            />
          )}
          {goal === 'maintain' ? (
            <StatCell label="Proj change" value="—" unit="" />
          ) : goal === 'gain' ? (
            <StatCell
              label="Proj gain"
              value={stats.projWeeklyChange > 0 ? `${stats.projWeeklyChange}` : '—'}
              unit={stats.projWeeklyChange > 0 ? 'kg/wk' : ''}
            />
          ) : (
            <StatCell
              label="Proj loss"
              value={stats.projWeeklyChange < 0 ? `${-stats.projWeeklyChange}` : '—'}
              unit={stats.projWeeklyChange < 0 ? 'kg/wk' : ''}
            />
          )}
        </div>
      ) : (
        <div className="rounded-xl border border-dashed border-border/40 py-6 text-center mb-6">
          <p className="text-sm text-muted-foreground">No food logged yet in this range</p>
        </div>
      )}

      {/* Expected weight change from the window's cumulative energy balance */}
      {stats && maintenanceKcal > 0 && hasCalData && (
        <div className="rounded-xl border border-border/40 bg-card px-4 py-4 mb-6">
          <div className="flex items-baseline justify-between mb-1.5">
            <p className="text-xs text-muted-foreground uppercase tracking-wider">
              Expected {goal === 'gain' ? 'gain' : goal === 'maintain' ? 'change' : 'loss'} ·{' '}
              {windowLabel}
            </p>
            <span className="text-[10px] text-muted-foreground">
              {stats.daysLogged} logged {stats.daysLogged === 1 ? 'day' : 'days'}
            </span>
          </div>
          <p
            className="font-mono font-bold text-3xl tabular-nums leading-none"
            style={{ color: AMBER }}
          >
            {stats.expectedChangeKg > 0 ? '+' : ''}
            {stats.expectedChangeKg}
            <span className="text-lg text-muted-foreground"> kg</span>
          </p>
          <p className="text-xs text-muted-foreground mt-1.5">
            from a{' '}
            <span className="font-medium text-foreground tabular-nums">
              {Math.abs(stats.cumulativeDelta).toLocaleString()} kcal{' '}
              {stats.cumulativeDelta < 0
                ? 'deficit'
                : stats.cumulativeDelta > 0
                  ? 'surplus'
                  : 'balance'}
            </span>{' '}
            if everything was logged accurately
          </p>

          {stats.actualChangeKg !== null && (
            <>
              <div className="mt-3 pt-3 border-t border-border/30 flex items-center justify-between">
                <span className="text-xs text-muted-foreground">Actual (from weigh-ins)</span>
                <span className="font-mono font-bold text-sm tabular-nums">
                  {stats.actualChangeKg > 0 ? '+' : ''}
                  {stats.actualChangeKg} kg
                </span>
              </div>
              {days >= 30 &&
                stats.daysLogged >= 14 &&
                (Math.abs(stats.actualChangeKg - stats.expectedChangeKg) > 0.7 ? (
                  <p className="text-[11px] text-muted-foreground/80 mt-2 leading-snug">
                    Scale and logs differ by{' '}
                    {Math.abs(
                      Math.round((stats.actualChangeKg - stats.expectedChangeKg) * 10) / 10,
                    )}{' '}
                    kg — likely some under- or over-logging, or short-term water weight.
                  </p>
                ) : (
                  <p className="text-[11px] text-muted-foreground/80 mt-2 leading-snug">
                    Scale matches your logs — your tracking looks accurate.
                  </p>
                ))}
            </>
          )}
        </div>
      )}

      {/* Net Calories chart — real energy balance vs maintenance */}
      <ChartSection
        title={goal === 'maintain' ? 'Around maintenance' : 'Deficit / Surplus'}
        subtitle={
          maintenanceKcal > 0
            ? `maintenance ${maintenanceKcal} kcal · ${
                goal === 'gain'
                  ? 'amber = surplus, red = deficit'
                  : goal === 'maintain'
                    ? 'amber = near maintenance, red = drifting'
                    : 'amber = deficit, red = surplus'
              }`
            : undefined
        }
      >
        {hasCalData ? (
          <ResponsiveContainer width="100%" height={200}>
            <BarChart data={data} margin={{ top: days === 7 ? 16 : 4, right: 4, left: -20, bottom: 0 }}>
              <CartesianGrid vertical={false} stroke={GRID} />
              <XAxis
                dataKey="label"
                tick={{ fill: TICK, fontSize: 10 }}
                axisLine={false}
                tickLine={false}
                interval={tickInterval(days)}
              />
              <YAxis
                tick={{ fill: TICK, fontSize: 10 }}
                axisLine={false}
                tickLine={false}
                width={48}
                tickFormatter={(v: number) => (v > 0 ? `+${v}` : `${v}`)}
              />
              {/* Zero line = maintenance (TDEE) */}
              <ReferenceLine y={0} stroke="oklch(1 0 0 / 25%)" strokeWidth={1} />
              <Tooltip
                content={<DeltaTooltip maintenance={maintenanceKcal} goal={goal} />}
                cursor={{ fill: 'oklch(1 0 0 / 4%)' }}
              />
              <Bar dataKey="delta" maxBarSize={28} radius={[2, 2, 0, 0]}>
                {data.map((entry, i) => (
                  <Cell
                    key={i}
                    fill={
                      !entry.hasData
                        ? 'transparent'
                        : deltaOnPlan(entry.delta ?? 0, goal)
                          ? AMBER
                          : RED
                    }
                  />
                ))}
                {days === 7 && (
                  <LabelList content={<DeltaBarLabel goal={goal} />} />
                )}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        ) : (
          <EmptyChart />
        )}
      </ChartSection>

      {/* Weight chart */}
      <ChartSection title="Weight">
        {hasWeightData ? (
          <ResponsiveContainer width="100%" height={180}>
            <LineChart data={data} margin={{ top: 4, right: 4, left: -28, bottom: 0 }}>
              <CartesianGrid vertical={false} stroke={GRID} />
              <XAxis
                dataKey="label"
                tick={{ fill: TICK, fontSize: 10 }}
                axisLine={false}
                tickLine={false}
                interval={tickInterval(days)}
              />
              <YAxis
                tick={{ fill: TICK, fontSize: 10 }}
                axisLine={false}
                tickLine={false}
                width={52}
                domain={['auto', 'auto']}
              />
              <Tooltip
                content={<WeightTooltip />}
                cursor={{ stroke: 'oklch(1 0 0 / 12%)', strokeWidth: 1 }}
              />
              <Line
                dataKey="weight_kg"
                stroke={BLUE}
                strokeWidth={2}
                dot={{ r: 3, fill: BLUE, strokeWidth: 0 }}
                activeDot={{ r: 4, fill: BLUE }}
                connectNulls={false}
              />
              <Line
                dataKey="trend"
                stroke={BLUE}
                strokeWidth={1.5}
                strokeDasharray="4 3"
                strokeOpacity={0.45}
                dot={false}
                activeDot={false}
                connectNulls
              />
            </LineChart>
          </ResponsiveContainer>
        ) : (
          <EmptyChart message="No weight logged in this range" />
        )}
      </ChartSection>

      {/* Protein chart */}
      <ChartSection title="Protein">
        {hasCalData ? (
          <ResponsiveContainer width="100%" height={180}>
            <BarChart data={data} margin={{ top: 4, right: 4, left: -28, bottom: 0 }}>
              <CartesianGrid vertical={false} stroke={GRID} />
              <XAxis
                dataKey="label"
                tick={{ fill: TICK, fontSize: 10 }}
                axisLine={false}
                tickLine={false}
                interval={tickInterval(days)}
              />
              <YAxis
                tick={{ fill: TICK, fontSize: 10 }}
                axisLine={false}
                tickLine={false}
                width={52}
              />
              {proteinTarget > 0 && (
                <ReferenceLine
                  y={proteinTarget}
                  stroke={AMBER}
                  strokeDasharray="4 4"
                  strokeOpacity={0.5}
                  label={{
                    value: 'target',
                    position: 'insideTopRight',
                    fill: AMBER,
                    fontSize: 9,
                    opacity: 0.7,
                  }}
                />
              )}
              <Tooltip
                content={<ProteinTooltip target={proteinTarget} />}
                cursor={{ fill: 'oklch(1 0 0 / 4%)' }}
              />
              <Bar dataKey="protein_g" maxBarSize={20} radius={[2, 2, 0, 0]}>
                {data.map((entry, i) => {
                  const hit = proteinTarget > 0 && (entry.protein_g ?? 0) >= proteinTarget
                  const noData = !entry.hasData
                  return (
                    <Cell
                      key={i}
                      fill={noData ? 'transparent' : hit ? AMBER : MUTED}
                    />
                  )
                })}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        ) : (
          <EmptyChart />
        )}
      </ChartSection>

      {/* Protein hit rate summary */}
      {stats?.proteinHitRate !== null && stats?.proteinHitRate !== undefined && (
        <div className="rounded-xl border border-border/40 bg-card px-4 py-3 flex items-center justify-between">
          <span className="text-sm text-muted-foreground">Protein goal hit rate</span>
          <span
            className="font-mono font-bold text-lg tabular-nums"
            style={{ color: (stats.proteinHitRate ?? 0) >= 70 ? AMBER : RED }}
          >
            {stats.proteinHitRate}%
          </span>
        </div>
      )}
    </div>
  )
}

// ─── Sub-components ───────────────────────────────────────────

function ChartSection({
  title,
  subtitle,
  children,
}: {
  title: string
  subtitle?: string
  children: React.ReactNode
}) {
  return (
    <div className="mb-6">
      <div className="mb-3">
        <p className="text-xs font-medium text-muted-foreground uppercase tracking-wider">
          {title}
        </p>
        {subtitle && (
          <p className="text-[10px] text-muted-foreground/60 mt-0.5">{subtitle}</p>
        )}
      </div>
      <div className="rounded-xl border border-border/40 bg-card p-3">{children}</div>
    </div>
  )
}

function EmptyChart({ message = 'No data in this range' }: { message?: string }) {
  return (
    <div className="h-[180px] flex items-center justify-center">
      <p className="text-xs text-muted-foreground">{message}</p>
    </div>
  )
}

function AveragesTable({ windows, goal }: { windows: WindowStat[]; goal: Goal }) {
  const num = (v: number | null) => (v === null ? '—' : v.toLocaleString())
  const signed = (v: number | null) =>
    v === null ? '—' : `${v > 0 ? '+' : ''}${v.toLocaleString()}`

  const deltaLabel =
    goal === 'gain' ? 'Surplus' : goal === 'maintain' ? 'Drift vs maint.' : 'Deficit'

  interface Row {
    label: string
    unit?: string
    get: (w: WindowStat) => string
    color?: (w: WindowStat) => string | undefined
  }

  const rows: Row[] = [
    { label: 'Calories in', unit: 'kcal', get: (w) => num(w.avgIn) },
    { label: 'Activity out', unit: 'kcal', get: (w) => num(w.avgOut) },
    { label: 'Net', unit: 'kcal', get: (w) => num(w.avgNet) },
    {
      label: deltaLabel,
      unit: 'kcal',
      // For a cut, show the deficit as a positive magnitude; surplus stays signed.
      get: (w) =>
        w.avgDelta === null
          ? '—'
          : goal === 'lose'
            ? w.avgDelta < 0
              ? (-w.avgDelta).toLocaleString()
              : `+${w.avgDelta.toLocaleString()}`
            : signed(w.avgDelta),
      color: (w) =>
        w.avgDelta === null ? undefined : deltaOnPlan(w.avgDelta, goal) ? AMBER : RED,
    },
    {
      label: 'Proj. change',
      unit: 'kg/wk',
      get: (w) => (w.projWeekly === null ? '—' : signed(w.projWeekly)),
    },
    { label: 'Protein', unit: 'g', get: (w) => num(w.avgProtein) },
    {
      label: 'Protein hit',
      unit: '%',
      get: (w) => (w.proteinHitRate === null ? '—' : `${w.proteinHitRate}`),
      color: (w) =>
        w.proteinHitRate === null ? undefined : w.proteinHitRate >= 70 ? AMBER : RED,
    },
    {
      label: 'Weight Δ',
      unit: 'kg',
      get: (w) => (w.weightChange === null ? '—' : signed(w.weightChange)),
    },
    { label: 'Days logged', get: (w) => `${w.logged}/${w.days}` },
  ]

  return (
    <div className="rounded-xl border border-border/40 bg-card overflow-hidden">
      {/* Header row */}
      <div className="grid grid-cols-[1.5fr_1fr_1fr_1fr] border-b border-border/40">
        <div className="px-3 py-2" />
        {windows.map((w) => (
          <div key={w.days} className="px-2 py-2 text-right">
            <span className="text-[11px] font-medium" style={{ color: AMBER }}>
              {w.days}D
            </span>
          </div>
        ))}
      </div>

      {/* Metric rows */}
      {rows.map((row, ri) => (
        <div
          key={row.label}
          className={`grid grid-cols-[1.5fr_1fr_1fr_1fr] items-center ${
            ri < rows.length - 1 ? 'border-b border-border/20' : ''
          }`}
        >
          <div className="px-3 py-2">
            <span className="text-xs text-muted-foreground">{row.label}</span>
            {row.unit && (
              <span className="text-[9px] text-muted-foreground/50 ml-1">{row.unit}</span>
            )}
          </div>
          {windows.map((w) => (
            <div key={w.days} className="px-2 py-2 text-right">
              <span
                className="font-mono text-xs tabular-nums"
                style={{ color: row.color?.(w) }}
              >
                {row.get(w)}
              </span>
            </div>
          ))}
        </div>
      ))}
    </div>
  )
}

function StatCell({
  label,
  value,
  unit,
  center,
  accent,
}: {
  label: string
  value: string
  unit?: string
  center?: boolean
  accent?: boolean
}) {
  return (
    <div className={`bg-card px-2 py-3 ${center ? 'border-x border-border/40' : ''}`}>
      <p className="text-[9px] text-muted-foreground uppercase tracking-wider mb-0.5 leading-none">
        {label}
      </p>
      <p
        className="font-mono font-bold text-sm tabular-nums leading-none"
        style={accent ? { color: AMBER } : undefined}
      >
        {value}
      </p>
      {unit && <p className="text-[9px] text-muted-foreground mt-0.5">{unit}</p>}
    </div>
  )
}

// ─── Bar label for 7D delta chart ────────────────────────────

function DeltaBarLabel(props: {
  x?: number
  y?: number
  width?: number
  height?: number
  value?: number
  goal?: Goal
}) {
  const { x = 0, y = 0, width = 0, height = 0, value, goal = 'lose' } = props
  if (value === null || value === undefined) return null
  const isSurplus = value > 0
  const cx = x + width / 2
  // surplus (positive): bar goes up, label above
  // deficit (negative): bar goes down, label below
  const cy = isSurplus ? y - 5 : y + height + 11
  return (
    <text
      x={cx}
      y={cy}
      textAnchor="middle"
      fontSize={9}
      fill={deltaOnPlan(value, goal) ? AMBER : RED}
    >
      {isSurplus ? `+${value}` : `${value}`}
    </text>
  )
}

// ─── Custom Tooltips ──────────────────────────────────────────

interface TooltipProps {
  active?: boolean
  payload?: { value: number | null; dataKey: string }[]
  label?: string
}

function DeltaTooltip({
  active,
  payload,
  label,
  maintenance,
  goal,
}: TooltipProps & { maintenance: number; goal: Goal }) {
  if (!active || !payload?.length) return null
  const delta = payload.find((p) => p.dataKey === 'delta')?.value
  if (delta === null || delta === undefined) return null
  const isSurplus = delta > 0
  const onPlan = deltaOnPlan(delta, goal)
  const caption = isSurplus
    ? goal === 'maintain' && onPlan
      ? 'surplus — near maintenance'
      : 'surplus — over maintenance'
    : goal === 'maintain' && onPlan
      ? 'deficit — near maintenance'
      : 'deficit — under maintenance'
  return (
    <div className="rounded-lg border border-border/60 bg-popover px-3 py-2 text-xs shadow-lg">
      <p className="text-muted-foreground mb-1">{label}</p>
      <p className="font-mono font-bold" style={{ color: onPlan ? AMBER : RED }}>
        {isSurplus ? `+${Math.round(delta)}` : Math.round(delta)} kcal
      </p>
      <p className="text-muted-foreground mt-0.5">{caption}</p>
      {maintenance > 0 && (
        <p className="text-muted-foreground/60 mt-0.5">maintenance {Math.round(maintenance)} kcal</p>
      )}
    </div>
  )
}

function WeightTooltip({ active, payload, label }: TooltipProps) {
  if (!active || !payload?.length) return null
  const weight = payload.find((p) => p.dataKey === 'weight_kg')?.value
  const trend = payload.find((p) => p.dataKey === 'trend')?.value
  if (weight === null && trend === null) return null
  return (
    <div className="rounded-lg border border-border/60 bg-popover px-3 py-2 text-xs shadow-lg">
      <p className="text-muted-foreground mb-1">{label}</p>
      {weight !== null && weight !== undefined && (
        <p className="font-mono font-bold" style={{ color: BLUE }}>
          {weight} kg
        </p>
      )}
      {trend !== null && trend !== undefined && (
        <p className="text-muted-foreground">trend {trend} kg</p>
      )}
    </div>
  )
}

function ProteinTooltip({ active, payload, label, target }: TooltipProps & { target: number }) {
  if (!active || !payload?.length) return null
  const protein = payload.find((p) => p.dataKey === 'protein_g')?.value
  if (protein === null || protein === undefined) return null
  const hit = target > 0 && protein >= target
  return (
    <div className="rounded-lg border border-border/60 bg-popover px-3 py-2 text-xs shadow-lg">
      <p className="text-muted-foreground mb-1">{label}</p>
      <p className="font-mono font-bold" style={{ color: hit ? AMBER : TICK }}>
        {Math.round(protein)}g protein
      </p>
      {target > 0 && (
        <p className="text-muted-foreground mt-0.5">
          {hit ? `+${Math.round(protein - target)}g over goal` : `${Math.round(target - protein)}g short`}
        </p>
      )}
    </div>
  )
}
