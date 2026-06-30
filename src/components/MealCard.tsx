'use client'

import type { FoodLog } from '@/lib/types'

const MEAL_BADGE: Record<string, string> = {
  breakfast: 'Breakfast',
  lunch: 'Lunch',
  dinner: 'Dinner',
  snack: 'Snack',
}

export function MealCard({ log, onEdit }: { log: FoodLog; onEdit: (log: FoodLog) => void }) {
  const calories = Math.round(Number(log.calories))
  const protein = Math.round(Number(log.protein_g))
  const carbs = Math.round(Number(log.carbs_g))
  const fat = Math.round(Number(log.fat_g))

  const time = new Date(log.logged_at).toLocaleTimeString('en-US', {
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  })

  return (
    <button
      onClick={() => onEdit(log)}
      className="w-full text-left px-4 py-3 rounded-xl bg-card border border-border/40 hover:border-border/80 active:scale-[0.99] transition-all"
    >
      <div className="flex items-start justify-between gap-3">
        {log.photo_signed_url && (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={log.photo_signed_url}
            alt={log.description}
            className="w-9 h-9 rounded-md object-cover shrink-0 border border-border/40"
            loading="lazy"
          />
        )}
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 mb-1">
            {log.meal_type && (
              <span className="text-[10px] font-medium text-muted-foreground uppercase tracking-wide">
                {MEAL_BADGE[log.meal_type] ?? log.meal_type}
              </span>
            )}
            <span className="text-[10px] text-muted-foreground/50">{time}</span>
          </div>
          <p className="text-sm font-medium leading-snug line-clamp-1">{log.description}</p>
          <p className="text-xs text-muted-foreground mt-0.5">
            P&nbsp;<span className="tabular-nums">{protein}g</span>
            &nbsp;·&nbsp;C&nbsp;<span className="tabular-nums">{carbs}g</span>
            &nbsp;·&nbsp;F&nbsp;<span className="tabular-nums">{fat}g</span>
          </p>
        </div>
        <div className="text-right shrink-0 pt-0.5">
          <span className="font-mono font-semibold tabular-nums">{calories}</span>
          <span className="text-xs text-muted-foreground"> kcal</span>
        </div>
      </div>
    </button>
  )
}
