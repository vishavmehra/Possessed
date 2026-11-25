/**
 * /lab/fx — visual QA sandbox for the FX kit (src/components/fx3d). Every effect with progress / intensity /
 * seed controls, quality-tier, reduced-motion and Midnight Mode switches, and the three GSAP ritual sequences
 * from '@/components/fx3d/sequences' (Summon, Stitch, Exorcise) exactly as screens will use them.
 */
import { useEffect, useRef, useState } from 'react'
import gsap from 'gsap'
import { Play, RotateCcw } from 'lucide-react'
import { LabStage, useQuality, type PostFXHandle, type QualityTier } from '@/components/fx3d'
import { effectiveTier } from '@/components/fx3d/quality'
import { createExorcismSequence, createStitchSequence, createSummonSequence } from '@/components/fx3d/sequences'
import { Panel } from '@/components/ui/Panel'
import { Chip } from '@/components/ui/Chip'
import { StickerButton } from '@/components/ui/StickerButton'
import { useMidnight, useReducedMotion, useSession } from '@/state/session'
import { FxScene, SCENE_CAMERA, type FxOptions, type FxRefs, type FxSceneId } from './FxScenes'

const SCENES: { id: FxSceneId; label: string; note: string; seconds: number }[] = [
  { id: 'ritual', label: 'Summon', note: 'createSummonSequence — circle ignites, smoke rises, lift-off puff + burst, lightning strike + possession glitch.', seconds: 0 },
  { id: 'stitch', label: 'Stitch', note: 'createStitchSequence — charge arc, two strikes (a glitch on each return stroke), the seam sews itself along a sample seamPath, reveal.', seconds: 0 },
  { id: 'exorcise', label: 'Exorcise', note: 'createExorcismSequence — salt poured, plea hold, seal flares + glitch, the cutout vaporises. Scrub back = resurrection. Cutout: Demo Crypt asset.', seconds: 0 },
  { id: 'circle', label: 'Circle', note: 'SDF sigil. Progress draws each layer with a pen tip, runes ignite in turn, the last 20 % ignites the seal.', seconds: 3.4 },
  { id: 'smoke', label: 'Smoke', note: 'Noise-textured billboards. Ambient: progress = density. Puff: progress plays the lift-off burst.', seconds: 2.4 },
  { id: 'particles', label: 'Ectoplasm', note: 'GPU motes, curl-noise swirl. Drift = density, attract = soul enters, burst = explosion, scan = beam-lit dust.', seconds: 2.2 },
  { id: 'lightning', label: 'Lightning', note: 'Seeded midpoint-displacement bolt. Strike: leader → return stroke → ≤ 2 restrikes (≤ 3 flashes). Arc: steady crackle.', seconds: 1.6 },
  { id: 'seam', label: 'Seam', note: 'Fed a FusionCutPlan-style seamPath (sample) + frame. Stitches pull through, cinch and cool; the wound closes behind the needle.', seconds: 4 },
  { id: 'salt', label: 'Salt circle', note: 'Salt is poured clockwise (0 → 0.85), crosses laid at the cardinal points, then the seal flares in Blood Pop (0.85 → 1).', seconds: 2.2 },
  { id: 'dissolve', label: 'Dissolve', note: 'Noise front burns the cutout bottom-first; motes are born on the edge and rise. Scrub back to resurrect. Cutout: Demo Crypt asset.', seconds: 2.4 },
  { id: 'trail', label: 'Trail', note: 'GhostTrail follows any Object3D. Progress moves the wisp along its loop; stop scrubbing and the trail catches up and fades.', seconds: 4 },
  { id: 'holo', label: 'Holo foil', note: 'Brand-ramp iridescence driven by view angle (move the pointer). Progress sweeps a glint.', seconds: 1.3 },
  { id: 'scan', label: 'Scan', note: 'Graph-paper frame + beam. Progress materialises it, lock = recognition. Mask here is a hand-drawn demo silhouette.', seconds: 1.8 },
]

const TIERS: (QualityTier | null)[] = [null, 'high', 'mid', 'low']

/** QA deep link: /lab/fx?scene=exorcise&p=0.6 opens a scene at a progress / timeline position (golden frames) */
function readDeepLink(): { scene: FxSceneId; p: number } {
  const q = typeof window === 'undefined' ? null : new URLSearchParams(window.location.search)
  const scene = SCENES.find((s) => s.id === q?.get('scene'))?.id ?? 'ritual'
  const p = Number(q?.get('p') ?? 0)
  return { scene, p: Number.isFinite(p) ? Math.min(1, Math.max(0, p)) : 0 }
}

const SEQUENCE_SCENES: FxSceneId[] = ['ritual', 'stitch', 'exorcise']

/** the screens' own sequence builders, fed this lab's handles; null until the scene's handles are mounted */
function buildSequence(scene: FxSceneId, refs: FxRefs, post: PostFXHandle | null, calm: boolean) {
  if (scene === 'ritual') {
    if (!refs.circle.current || !refs.bolt.current) return null
    return createSummonSequence(
      { circle: refs.circle.current, smoke: refs.smoke.current, puff: refs.puff.current, ecto: refs.ecto.current, bolt: refs.bolt.current, post },
      { calm },
    )
  }
  if (scene === 'stitch') {
    if (!refs.seam.current) return null
    return createStitchSequence(
      { arc: refs.arc.current, bolts: [refs.boltL.current, refs.boltR.current], seam: refs.seam.current, puff: refs.puff.current, ecto: refs.ecto.current, post },
      { calm },
    )
  }
  if (scene === 'exorcise') {
    if (!refs.salt.current || !refs.dissolve.current) return null
    return createExorcismSequence({ salt: refs.salt.current, dissolve: refs.dissolve.current, ecto: refs.ecto.current, post }, { calm })
  }
  return null
}

export default function FxLabPage() {
  const [deepLink] = useState(readDeepLink)
  const [scene, setScene] = useState<FxSceneId>(deepLink.scene)
  const [progress, setProgress] = useState(deepLink.p)
  const [intensity, setIntensity] = useState(1)
  const [seed, setSeed] = useState(1)
  const [playing, setPlaying] = useState(false)
  const [options, setOptions] = useState<FxOptions>({ smoke: 'ambient', particles: 'drift', lightning: 'strike', holo: 'prism', cursed: false, lock: 0 })
  const calm = useReducedMotion()
  const rmOverride = useSession((s) => s.reducedMotionOverride)
  const setRm = useSession((s) => s.setReducedMotionOverride)
  const override = useQuality((s) => s.override)
  const setOverride = useQuality((s) => s.setOverride)
  const tier = useQuality(effectiveTier)
  const fps = useQuality((s) => s.fps)
  const gpu = useQuality((s) => s.renderer)
  const midnight = useMidnight()
  const setMidnight = useSession((s) => s.setMidnight)
  const isSequence = SEQUENCE_SCENES.includes(scene)

  const refs: FxRefs = {
    circle: useRef(null),
    smoke: useRef(null),
    puff: useRef(null),
    ecto: useRef(null),
    bolt: useRef(null),
    arc: useRef(null),
    boltL: useRef(null),
    boltR: useRef(null),
    seam: useRef(null),
    salt: useRef(null),
    dissolve: useRef(null),
    holo: useRef(null),
    scan: useRef(null),
  }
  const post = useRef<PostFXHandle>(null)
  const slider = useRef<HTMLInputElement>(null)
  const readout = useRef<HTMLOutputElement>(null)
  const anim = useRef<gsap.core.Animation | null>(null)
  const master = useRef<gsap.core.Timeline | null>(null)
  const meta = SCENES.find((s) => s.id === scene)!

  const showProgress = (v: number) => {
    if (slider.current) slider.current.value = String(v)
    if (readout.current) readout.current.textContent = v.toFixed(2)
  }
  const stop = () => {
    anim.current?.kill()
    anim.current = null
    setPlaying(false)
  }
  // reset when the scene/seed/motion changes — but not on mount (keeps a deep-linked progress; StrictMode-safe)
  const resetKey = useRef(`${scene}|${seed}|${calm}`)
  useEffect(() => {
    master.current?.kill()
    master.current = null
    anim.current?.kill()
    anim.current = null
    setPlaying(false)
    const key = `${scene}|${seed}|${calm}`
    if (key === resetKey.current) return
    resetKey.current = key
    setProgress(0)
  }, [scene, seed, calm])
  // deep link into a sequence: wait for its handles to mount (textures may suspend), then seek once
  useEffect(() => {
    if (!SEQUENCE_SCENES.includes(deepLink.scene) || deepLink.p === 0) return
    let raf = 0
    const tryScrub = () => {
      const tl = (master.current ??= buildSequence(deepLink.scene, refs, post.current, calm))
      if (tl) tl.progress(deepLink.p)
      else raf = requestAnimationFrame(tryScrub)
    }
    raf = requestAnimationFrame(tryScrub)
    return () => cancelAnimationFrame(raf)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- one-shot on mount
  }, [])
  useEffect(
    () => () => {
      anim.current?.kill()
    },
    [],
  )

  const handleFor = (id: FxSceneId) => {
    if (id === 'circle') return refs.circle.current
    if (id === 'smoke') return refs.smoke.current
    if (id === 'particles') return refs.ecto.current
    if (id === 'lightning') return refs.bolt.current
    if (id === 'seam') return refs.seam.current
    if (id === 'salt') return refs.salt.current
    if (id === 'dissolve') return refs.dissolve.current
    if (id === 'holo') return refs.holo.current
    if (id === 'scan') return refs.scan.current
    return null
  }

  const ritual = () => (master.current ??= buildSequence(scene, refs, post.current, calm))

  const scrub = (v: number) => {
    stop()
    setProgress(v)
    if (isSequence) ritual()?.progress(v)
  }

  const play = () => {
    stop()
    if (isSequence) {
      const tl = ritual()
      if (!tl) return
      tl.eventCallback('onUpdate', () => showProgress(tl.progress()))
      tl.eventCallback('onComplete', () => {
        setPlaying(false)
        setProgress(1)
      })
      anim.current = tl.restart()
    } else if (scene === 'trail') {
      const proxy = { p: 0 }
      anim.current = gsap.to(proxy, {
        p: 1,
        duration: meta.seconds * (calm ? 0.6 : 1),
        ease: 'sine.inOut',
        onUpdate: () => {
          setProgress(proxy.p)
          showProgress(proxy.p)
        },
        onComplete: () => setPlaying(false),
      })
    } else {
      const h = handleFor(scene)
      if (!h) return
      const proxy = { p: 0 }
      anim.current = gsap.to(proxy, {
        p: 1,
        duration: meta.seconds * (calm ? 0.6 : 1),
        ease: scene === 'lightning' ? 'none' : 'power1.inOut',
        onUpdate: () => {
          h.progress = proxy.p
          showProgress(proxy.p)
        },
        onComplete: () => {
          setPlaying(false)
          setProgress(1)
        },
      })
    }
    setPlaying(true)
  }

  const opt = <K extends keyof FxOptions>(k: K, v: FxOptions[K]) => setOptions((o) => ({ ...o, [k]: v }))

  return (
    <div className="relative h-dvh w-full overflow-hidden bg-void">
      <LabStage className="absolute inset-0" camera={SCENE_CAMERA[scene]} postfxRef={post} label={`FX laboratory — ${meta.label}`}>
        <FxScene id={scene} refs={refs} progress={isSequence ? undefined : progress} intensity={intensity} seed={seed} options={options} />
      </LabStage>

      <aside className="absolute inset-x-3 bottom-3 max-h-[48dvh] overflow-y-auto md:inset-x-auto md:bottom-auto md:left-5 md:top-6 md:max-h-[calc(100dvh-3rem)] md:w-[22rem]">
        <Panel variant="glass" padding="sm" annotation="FX lab · sandbox" className="space-y-4 pt-5">
          <header>
            <h1 className="font-display text-title text-bone">FX Lab</h1>
            <p className="mt-1 text-small text-ash">{meta.note}</p>
          </header>

          <fieldset>
            <legend className="mb-2 font-mono text-micro uppercase tracking-label text-dust">Effect</legend>
            <div className="flex flex-wrap gap-1.5">
              {SCENES.map((s) => (
                <Chip key={s.id} size="sm" pressed={scene === s.id} onClick={() => setScene(s.id)}>
                  {s.label}
                </Chip>
              ))}
            </div>
          </fieldset>

          {scene === 'smoke' && (
            <Options label="Variant" value={options.smoke} values={['ambient', 'puff'] as const} onChange={(v) => opt('smoke', v)} />
          )}
          {scene === 'particles' && (
            <Options label="Mode" value={options.particles} values={['drift', 'attract', 'burst', 'scan'] as const} onChange={(v) => opt('particles', v)} />
          )}
          {scene === 'lightning' && (
            <Options label="Mode" value={options.lightning} values={['strike', 'arc'] as const} onChange={(v) => opt('lightning', v)} />
          )}
          {scene === 'holo' && (
            <>
              <Options label="Pattern" value={options.holo} values={['prism', 'glitter'] as const} onChange={(v) => opt('holo', v)} />
              <Options label="Cursed" value={options.cursed ? 'on' : 'off'} values={['off', 'on'] as const} onChange={(v) => opt('cursed', v === 'on')} />
            </>
          )}
          {scene === 'scan' && <Range label="Lock" value={options.lock} min={0} max={1} step={0.01} onChange={(v) => opt('lock', v)} />}

          <div className="space-y-3">
            <label className="block">
              <span className="flex items-baseline justify-between font-mono text-micro uppercase tracking-label text-dust">
                {isSequence ? 'Timeline' : 'Progress'}
                <output ref={readout} className="text-bone">
                  {progress.toFixed(2)}
                </output>
              </span>
              <input
                ref={slider}
                type="range"
                min={0}
                max={1}
                step={0.001}
                value={progress}
                onChange={(e) => scrub(Number(e.target.value))}
                className="mt-1 w-full accent-ecto"
              />
            </label>
            <Range label="Intensity" value={intensity} min={0} max={2} step={0.01} onChange={setIntensity} />
            <Range label="Seed" value={seed} min={1} max={64} step={1} onChange={setSeed} />
          </div>

          <div className="flex items-center gap-2">
            <StickerButton icon={<Play aria-hidden strokeWidth={1.75} />} onClick={play} loading={playing} loadingLabel="Playing…">
              {isSequence ? 'Play sequence' : 'Play'}
            </StickerButton>
            <StickerButton variant="ghost" size="sm" icon={<RotateCcw aria-hidden strokeWidth={1.75} />} onClick={() => scrub(0)}>
              Reset
            </StickerButton>
          </div>

          <fieldset className="border-t border-slab pt-3">
            <legend className="sr-only">Quality tier</legend>
            <div className="mb-2 flex items-baseline justify-between font-mono text-micro uppercase tracking-label text-dust">
              <span>Quality</span>
              <span className="text-bone">
                {tier}
                {fps > 0 ? ` · ${fps} fps` : ''}
              </span>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {TIERS.map((t) => (
                <Chip key={t ?? 'auto'} size="sm" pressed={override === t} onClick={() => setOverride(t)}>
                  {t ?? 'Auto'}
                </Chip>
              ))}
            </div>
            {gpu && <p className="mt-2 truncate font-mono text-micro text-dust" title={gpu}>GPU {gpu}</p>}
          </fieldset>

          <fieldset>
            <legend className="mb-2 font-mono text-micro uppercase tracking-label text-dust">Midnight Mode {midnight ? '· on' : '· off'}</legend>
            <div className="flex flex-wrap gap-1.5">
              <Chip size="sm" pressed={midnight} onClick={() => setMidnight(!midnight)}>
                {midnight ? 'Turn off' : 'Turn on'}
              </Chip>
            </div>
          </fieldset>

          <fieldset>
            <legend className="mb-2 font-mono text-micro uppercase tracking-label text-dust">Reduced motion {calm ? '· on' : '· off'}</legend>
            <div className="flex flex-wrap gap-1.5">
              {([null, true, false] as const).map((v) => (
                <Chip key={String(v)} size="sm" pressed={rmOverride === v} onClick={() => setRm(v)}>
                  {v === null ? 'Follow OS' : v ? 'On' : 'Off'}
                </Chip>
              ))}
            </div>
          </fieldset>
        </Panel>
      </aside>
    </div>
  )
}

function Options<T extends string>({ label, value, values, onChange }: { label: string; value: T; values: readonly T[]; onChange: (v: T) => void }) {
  return (
    <fieldset>
      <legend className="mb-2 font-mono text-micro uppercase tracking-label text-dust">{label}</legend>
      <div className="flex flex-wrap gap-1.5">
        {values.map((v) => (
          <Chip key={v} size="sm" pressed={value === v} onClick={() => onChange(v)}>
            {v}
          </Chip>
        ))}
      </div>
    </fieldset>
  )
}

function Range({ label, value, min, max, step, onChange }: { label: string; value: number; min: number; max: number; step: number; onChange: (v: number) => void }) {
  return (
    <label className="block">
      <span className="flex items-baseline justify-between font-mono text-micro uppercase tracking-label text-dust">
        {label}
        <span className="text-bone">{step >= 1 ? value : value.toFixed(2)}</span>
      </span>
      <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} className="mt-1 w-full accent-ecto" />
    </label>
  )
}
