'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { Home, Flame, TrendingUp, Scale, Settings } from 'lucide-react'

const AMBER = 'oklch(0.78 0.15 75)'

const NAV_ITEMS = [
  { href: '/', label: 'Today', icon: Home },
  { href: '/activity', label: 'Activity', icon: Flame },
  { href: '/trends', label: 'Trends', icon: TrendingUp },
  { href: '/weight', label: 'Weight', icon: Scale },
  { href: '/settings', label: 'Settings', icon: Settings },
]

export function BottomNav() {
  const pathname = usePathname()

  return (
    <nav className="fixed bottom-0 left-0 right-0 z-50 bg-background/95 backdrop-blur-md border-t border-border/50">
      <div className="flex items-center justify-around h-16 max-w-lg mx-auto px-1 pb-safe">
        {NAV_ITEMS.map(({ href, label, icon: Icon }) => {
          const isActive = pathname === href
          return (
            <Link
              key={href}
              href={href}
              className="flex flex-col items-center gap-1 min-w-[56px] py-2 px-3 rounded-xl transition-all duration-150 ease-out active:scale-90 active:bg-muted/50"
              style={isActive ? { color: AMBER } : undefined}
            >
              <Icon
                className="size-5"
                style={isActive ? { color: AMBER } : { color: 'oklch(0.55 0 0)' }}
              />
              <span
                className="text-[10px] font-medium"
                style={isActive ? { color: AMBER } : { color: 'oklch(0.55 0 0)' }}
              >
                {label}
              </span>
            </Link>
          )
        })}
      </div>
    </nav>
  )
}
