import { LabStage } from '@/components/fx3d/LabStage'
import { hallCamera } from '@/components/fx3d/dressingModel'

/**
 * The hall behind the shelves: the Blender lab room (arches, sigil, steel shelves with specimen jars, candles, lamps)
 * rendered live behind the Crypt's niches. Decorative only: no pointer events, hidden from assistive tech, the shelf
 * stays the interface. Lives inside the Ghost Light, so the torch (and Lights on) reveals the room as well as the
 * sleepers. Lazy-loaded by CryptShelf: the 3D stack never delays the first paint of the shelf.
 */

/** frame about 9 m of the back wall on a wide shelf, 5.6 m on a narrow one (one arch and the sigil) */
const fit = (aspect: number) => hallCamera(aspect, aspect < 1.1 ? 5.6 : 9)

const NO_3D = <span />

export default function CryptHall({ compact }: { compact?: boolean }) {
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 -z-10">
      <LabStage
        dressing="crypt"
        cameraFit={fit}
        parallax={0}
        fog={0.03}
        // a phone gets no post-processing: the second canvas on the page must stay cheap
        postfx={compact ? false : { bloom: 0.45, bloomThreshold: 0.85, vignette: 0.75, grain: 0.05 }}
        fallback={NO_3D}
        compileFirst
      />
    </div>
  )
}
