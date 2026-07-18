import { Suspense } from 'react'
import { BottomNav } from '@/components/BottomNav'

export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex flex-col min-h-screen">
      <div className="flex-1 pb-16">{children}</div>
      <Suspense fallback={null}>
        <BottomNav />
      </Suspense>
    </div>
  )
}
