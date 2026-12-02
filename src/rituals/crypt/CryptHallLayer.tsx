import { lazy, Suspense, useState } from 'react'
import { hasWebGL } from '@/components/creatures/useCreatureImage'
import { useQualityTier } from '@/components/fx3d/quality'

// the Blender hall: its own chunk (three + GLBs), never part of the shelf's first paint
const CryptHall = lazy(() => import('./CryptHall'))

/**
 * The hall behind the Crypt's shelf or its empty state. Renders nothing (and never fetches the 3D chunk) without WebGL
 * or on the lowest quality tier. Put it as the first child of a `relative isolate` box: it paints at z -10.
 */
export function CryptHallLayer({ compact }: { compact?: boolean }) {
  const [webgl] = useState(hasWebGL)
  const dressing = useQualityTier().dressing
  if (!webgl || dressing === 'none') return null
  return (
    <Suspense fallback={null}>
      <CryptHall compact={compact} />
    </Suspense>
  )
}
