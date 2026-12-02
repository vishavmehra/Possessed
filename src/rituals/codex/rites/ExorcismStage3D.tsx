/**
 * The 3D layer of the Exorcism rite (lazy: three, R3F, postprocessing). It is mounted while the confirm dialog is
 * still open, parked off-screen in the bridge's container, so shaders compile and the WebGL context exists before the
 * press; the rite then takes over from its 2D stand-in without a hitch. What it draws, all from the rite camera
 * (riteLayout): the hand-poured SaltCircle on the floor, a CutoutDissolve billboard that stands on the ring centre and
 * burns away, an EctoParticles burst, bloom and the seal glitch. No lab floor: the stage is void like the 2D layer, so
 * the cross-fade between them shows only the ring getting its grain.
 *
 * The billboard's texture is the LIVING creature's own canvas (face and all), a snapshot taken at the hand-over, and the
 * quad is the canvas rectangle: the pixels that dissolve are the pixels that were on screen.
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import { useFrame } from '@react-three/fiber'
import { CanvasTexture, DataTexture, LinearFilter, SRGBColorSpace } from 'three'
import { hashString } from '@shared/personalities'
import { CutoutDissolve, EctoParticles, FX_COLORS, LabStage, SaltCircle, type EctoHandle, type FxHandle, type PostFXHandle } from '@/components/fx3d'
import { billboardPoint, FOOT, SALT_R, SALT_Y, type RiteLayout } from './riteLayout'
import type { Quad, RiteStageBridge } from './riteStage'
import type { ExorciseMode } from './exorciseSession'

export interface ExorcismStage3DProps {
  bridge: RiteStageBridge
  layout: RiteLayout
  creatureId: string
  mode: ExorciseMode
}

/** Counts the frames the stage really draws; compiled = three of them (the first one pays for the shader compile). */
function Probe({ bridge, onCompiled }: { bridge: RiteStageBridge; onCompiled: () => void }) {
  const n = useRef(0)
  useFrame(() => {
    n.current++
    if (n.current === 3) onCompiled()
    bridge.tick()
  })
  return null
}

export default function ExorcismStage3D({ bridge, layout, creatureId, mode }: ExorcismStage3DProps) {
  const salt = useRef<FxHandle>(null)
  const dissolve = useRef<FxHandle>(null)
  const ecto = useRef<EctoHandle>(null)
  const post = useRef<PostFXHandle>(null)
  const texture = useRef<CanvasTexture | null>(null)
  const [cut, setCut] = useState<{ tex: CanvasTexture; quad: Quad } | null>(null)
  // A fully transparent 1x1 map until the hand-over: the dissolve surface and its motes are drawn (and so compiled) during the
  // warm-up, never for the first time in the middle of the ritual (a shader compile there froze the stage for a second).
  const blank = useMemo(() => {
    const t = new DataTexture(new Uint8Array([0, 0, 0, 0]), 1, 1)
    t.colorSpace = SRGBColorSpace
    t.needsUpdate = true
    return t
  }, [])
  useEffect(() => () => blank.dispose(), [blank])
  const seed = hashString(creatureId)
  const bb = layout.billboard
  const centre = billboardPoint(bb, 0, 0)

  useEffect(() => {
    bridge.setHandoff((canvas, quad) => {
      const have = texture.current
      if (have && have.image === canvas) {
        have.needsUpdate = true // same canvas: re-upload the latest pixels
        return
      }
      have?.dispose()
      const tex = new CanvasTexture(canvas)
      tex.colorSpace = SRGBColorSpace
      tex.generateMipmaps = false
      tex.minFilter = LinearFilter
      tex.needsUpdate = true
      texture.current = tex
      setCut({ tex, quad })
    })
    return () => {
      bridge.reset()
      texture.current?.dispose()
      texture.current = null
    }
  }, [bridge])

  const markCompiled = () => {
    if (salt.current && dissolve.current && ecto.current) bridge.markCompiled({ salt: salt.current, dissolve: dissolve.current, ecto: ecto.current, post: post.current })
  }

  return (
    <div className="pointer-events-none absolute inset-0" aria-hidden>
      <LabStage camera={layout.camera} floor={false} atmosphere={false} parallax={0} postfxRef={post} postfx={{ bloom: 0.9 }} fallback={<span />}>
        <SaltCircle ref={salt} radius={SALT_R} position={[0, SALT_Y, 0]} sealColor={mode === 'banish' ? FX_COLORS.blood : FX_COLORS.violet} progress={0} seed={seed % 97} />
        {/* the billboard pivots on the feet at the ring centre and leans back by the camera pitch: it faces the lens */}
        <group position={[0, FOOT, 0]} rotation={[-bb.pitch, 0, 0]}>
          <CutoutDissolve
            ref={dissolve}
            map={cut?.tex ?? blank}
            width={cut?.quad.w ?? 1}
            height={cut?.quad.h ?? 1}
            position={[cut?.quad.cx ?? 0, bb.height / 2 + (cut?.quad.cy ?? 0), 0]}
            progress={0}
            seed={seed % 89}
          />
        </group>
        <EctoParticles
          ref={ecto}
          mode="burst"
          attractor={centre}
          area={[bb.width * 1.4, bb.height, bb.width * 1.4]}
          count={640}
          size={0.04}
          progress={0}
          seed={seed % 83}
        />
        <Probe bridge={bridge} onCompiled={markCompiled} />
      </LabStage>
    </div>
  )
}
