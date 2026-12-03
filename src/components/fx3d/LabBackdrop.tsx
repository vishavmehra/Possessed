import { LabStage } from './LabStage'
import { hallCamera } from './dressingModel'
import { useQualityTier } from './quality'

/**
 * The lab behind a creature: the Blender hall (arches, sigil, steel shelves with specimen jars, candles, hanging lamps)
 * rendered live under a transparent creature canvas. For the Possession Studio's stage; see docs/_handoff/FX.md.
 *
 *   const LabBackdrop = lazy(() => import('@/components/fx3d/LabBackdrop'))      // its own chunk: three + GLBs
 *   <Panel variant="inset" className="relative isolate overflow-hidden">
 *     <Suspense fallback={null}><LabBackdrop /></Suspense>                       // FIRST child: the creature paints over it
 *     <CreatureStage ... />
 *   </Panel>
 *
 * Decorative: no pointer events, hidden from assistive tech. Renders nothing on the lowest quality tier; without WebGL
 * the canvas shows nothing. The creature stays the focal point: the kit is dimmed and the camera frames one arch.
 */
const fit = (aspect: number) => hallCamera(aspect, aspect < 1.1 ? 5.4 : 7.4)
const NO_3D = <span />

export default function LabBackdrop({ className = '' }: { className?: string }) {
  const level = useQualityTier().dressing
  if (level === 'none') return null
  return (
    <div aria-hidden className={`pointer-events-none absolute inset-0 overflow-hidden ${className}`}>
      <LabStage dressing="possess" cameraFit={fit} parallax={0} fog={0.03} postfx={{ bloom: 0.45, bloomThreshold: 0.85, vignette: 0.7, grain: 0.05 }} fallback={NO_3D} compileFirst />
    </div>
  )
}
