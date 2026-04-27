'use client'

const AMBER = 'oklch(0.78 0.15 75)'

interface CalorieRingProps {
  remaining: number
  target: number
  consumed: number
  size?: number
}

export function CalorieRing({ remaining, target, consumed, size = 220 }: CalorieRingProps) {
  const strokeWidth = 18
  const radius = (size - strokeWidth) / 2
  const circumference = 2 * Math.PI * radius
  const hasTarget = target > 0
  const progress = hasTarget ? Math.min(Math.max(consumed / target, 0), 1) : 0
  const isOver = hasTarget && remaining < 0
  const strokeDashoffset = circumference * (1 - progress)
  const color = isOver ? 'oklch(0.65 0.22 25)' : AMBER

  // When no target: show calories consumed. When target: show remaining (absolute).
  const displayValue = hasTarget ? Math.abs(Math.round(remaining)) : Math.round(consumed)
  const fontSize = displayValue >= 10000 ? '2.4rem' : displayValue >= 1000 ? '3rem' : '3.5rem'

  return (
    <div className="relative flex items-center justify-center" style={{ width: size, height: size }}>
      <svg
        width={size}
        height={size}
        style={{ transform: 'rotate(-90deg)', position: 'absolute', top: 0, left: 0 }}
        aria-hidden="true"
      >
        {/* Track */}
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke="oklch(1 0 0 / 7%)"
          strokeWidth={strokeWidth}
        />
        {/* Progress arc — only rendered when there's a target */}
        {hasTarget && (
          <circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            fill="none"
            stroke={color}
            strokeWidth={strokeWidth}
            strokeLinecap="round"
            strokeDasharray={circumference}
            strokeDashoffset={strokeDashoffset}
            style={{ transition: 'stroke-dashoffset 0.6s cubic-bezier(0.4,0,0.2,1), stroke 0.3s ease' }}
          />
        )}
      </svg>

      {/* Center text */}
      <div className="flex flex-col items-center justify-center gap-0.5 z-10">
        <span
          className="font-mono font-black leading-none tabular-nums"
          style={{ fontSize, color: hasTarget ? color : 'oklch(0.62 0 0)' }}
        >
          {displayValue}
        </span>
        <span className="text-[11px] text-muted-foreground uppercase tracking-widest">
          {!hasTarget ? 'kcal today' : isOver ? 'kcal over' : 'kcal left'}
        </span>
        {hasTarget && (
          <span className="text-[10px] text-muted-foreground/50 tabular-nums">
            of {Math.round(target)}
          </span>
        )}
      </div>
    </div>
  )
}
