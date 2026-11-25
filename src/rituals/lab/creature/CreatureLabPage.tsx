/**
 * /lab/creature — the possession bench. Visual QA for the creature rig (src/engine/rig) and renderer
 * (src/engine/creature): two live Demo Crypt creatures side by side, the 12-creature thumbnail strip (one shared
 * WebGL context), emotions, all 9 visemes, eye/mouth styles, poke (squash & stretch), sleep, Midnight, voice.
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import { EMOTIONS, EYE_STYLES, MOUTH_STYLES, type Creature, type Emotion, type EyeStyle, type MouthStyle } from '@shared/schemas'
import { getPersonality } from '@shared/personalities'
import { DEMO_CREATURES, DEMO_PRODUCTS } from '@/data/demoCrypt'
import { VISEME_IDS, type CreaturePose, type SpeechHandle, type VisemeId } from '@/engine/contracts'
import type { RigPose } from '@/engine/rig/animator'
import { VISEME_SHAPES } from '@/engine/rig/face'
import { restPose } from '@/engine/creature/CreatureView'
import { createCreatureFrameRenderer } from '@/engine/creature/frameRenderer'
import { useCreatureImage } from '@/components/creatures/useCreatureImage'
import { createSpeech, type VoiceHandle } from '@/engine/voice'
import { CreatureStage } from '@/components/creatures/CreatureStage'
import { CreatureThumb } from '@/components/creatures/CreatureThumb'
import { Chip } from '@/components/ui/Chip'
import { Panel } from '@/components/ui/Panel'
import { SectionHeading } from '@/components/ui/SectionHeading'
import { DemoTag } from '@/components/ui/Stamp'
import { StickerButton } from '@/components/ui/StickerButton'
import { useSession } from '@/state/session'
import { cn } from '@/lib/utils'

const PAIRS = DEMO_CREATURES.map((c) => ({ creature: c, product: DEMO_PRODUCTS.find((p) => p.id === c.productId)! })).filter((x) => x.product)

type Slot = 0 | 1
type Pair = (typeof PAIRS)[number]

/** QA deep links: ?a=zap-can&b=dimly-lamp&emotion=anger&viseme=open&open=0.8&eye=spiral&mouth=fangs&sleep=1&midnight=1 */
const Q = typeof window === 'undefined' ? new URLSearchParams() : new URLSearchParams(window.location.search)
const slotFromQ = (k: string, fb: number) => {
  const v = Q.get(k)
  const i = v === null ? -1 : PAIRS.findIndex((p) => p.product.cutout.kind === 'url' && p.product.cutout.url.includes(`/${v}.`))
  return i >= 0 ? i : fb
}
const oneOf = <T extends string>(list: readonly T[], v: string | null): T | null => (v && (list as readonly string[]).includes(v) ? (v as T) : null)

export default function CreatureLabPage() {
  const [picks, setPicks] = useState<[number, number]>(() => [slotFromQ('a', 0), slotFromQ('b', Math.min(1, PAIRS.length - 1))])
  const [slot, setSlot] = useState<Slot>(0)
  const [emotion, setEmotion] = useState<Emotion>(() => oneOf(EMOTIONS, Q.get('emotion')) ?? 'idle')
  const [hold, setHold] = useState<VisemeId | null>(() => oneOf(VISEME_IDS, Q.get('viseme')))
  const [open, setOpen] = useState(() => Math.min(1, Math.max(0, Number(Q.get('open') ?? 0.7) || 0.7)))
  const openRef = useRef(open)
  openRef.current = open
  const [cycling, setCycling] = useState(false)
  const [eye, setEye] = useState<EyeStyle | null>(() => oneOf(EYE_STYLES, Q.get('eye')))
  const [mouth, setMouth] = useState<MouthStyle | null>(() => oneOf(MOUTH_STYLES, Q.get('mouth')))
  const [sleeping, setSleeping] = useState(() => Q.get('sleep') === '1')
  const [pokes, setPokes] = useState<[number, number]>([0, 0])
  const [voice, setVoice] = useState<VoiceHandle | null>(null)
  const [voiceNote, setVoiceNote] = useState('')
  const midnight = useSession((s) => s.midnight)
  const setMidnight = useSession((s) => s.setMidnight)
  const reducedOverride = useSession((s) => s.reducedMotionOverride)
  const setReduced = useSession((s) => s.setReducedMotionOverride)
  const muted = useSession((s) => s.muted)
  useEffect(() => {
    const m = Q.get('midnight')
    if (m !== null) setMidnight(m === '1')
  }, [setMidnight])

  const styled = (c: Creature): Creature =>
    eye || mouth ? { ...c, appearance: { ...c.appearance, eyeStyle: eye ?? c.appearance.eyeStyle, mouthStyle: mouth ?? c.appearance.mouthStyle } } : c
  const a = PAIRS[picks[0]]!
  const b = PAIRS[picks[1]]!
  const ca = useMemo(() => styled(a.creature), [a, eye, mouth]) // eslint-disable-line react-hooks/exhaustive-deps
  const cb = useMemo(() => styled(b.creature), [b, eye, mouth]) // eslint-disable-line react-hooks/exhaustive-deps

  // held viseme: a constant SpeechHandle (no audio) so all 9 mouth shapes can be inspected
  const held = useMemo<SpeechHandle | null>(
    () =>
      hold
        ? { text: '', durationMs: null, timeline: null, playing: true, play: async () => {}, stop: () => {}, sample: () => ({ viseme: hold, mouthOpen: openRef.current, wordIndex: 0 }) }
        : null,
    [hold],
  )

  // run all 9 visemes, 520 ms each
  useEffect(() => {
    if (!cycling) return
    let i = 0
    setHold(VISEME_IDS[0])
    const id = setInterval(() => {
      i++
      if (i >= VISEME_IDS.length) {
        setCycling(false)
        setHold(null)
      } else setHold(VISEME_IDS[i]!)
    }, 520)
    return () => clearInterval(id)
  }, [cycling])

  useEffect(() => () => voice?.stop(), [voice])

  const say = async () => {
    voice?.stop()
    setHold(null)
    setCycling(false)
    const preset = getPersonality(ca.personalityCardId)
    const text = ca.catchphrase ?? preset.catchphrases.en[0] ?? `I am ${ca.name}.`
    try {
      const h = await createSpeech(text, ca.voiceConfig, { muted, midnight, preferGender: preset.voice.webSpeech.preferGender, kokoroVoice: preset.voice.kokoroVoice })
      setVoice(h)
      setVoiceNote(`${h.engineId} · ${h.syncQuality}${h.note ? ` · ${h.note}` : ''}`)
      void h.play()
    } catch (e) {
      setVoiceNote(e instanceof Error ? e.message : 'voice unavailable')
    }
  }

  // readout (A): fps + pose, sampled from a ref twice a second (no per-frame React work)
  const frames = useRef(0)
  const lastPose = useRef<RigPose | null>(null)
  const [stats, setStats] = useState<{ fps: number; pose: RigPose | null }>({ fps: 0, pose: null })
  useEffect(() => {
    let t = performance.now()
    const id = setInterval(() => {
      const now = performance.now()
      setStats({ fps: Math.round((frames.current * 1000) / (now - t)), pose: lastPose.current })
      frames.current = 0
      t = now
    }, 500)
    return () => clearInterval(id)
  }, [])
  const onPoseA = (p: RigPose) => {
    frames.current++
    lastPose.current = p
  }

  const speechA = held ?? voice
  const pick = (i: number) => setPicks((p) => (slot === 0 ? [i, p[1]] : [p[0], i]))
  const poke = (s: Slot) => setPokes((p) => (s === 0 ? [p[0] + 1, p[1]] : [p[0], p[1] + 1]))

  return (
    <div className="mx-auto max-w-375 space-y-4 px-3 pt-4 pb-16 sm:px-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <SectionHeading
          level={1}
          title="Possession bench"
          annotation="Lab · creature rig"
          description="Demo Crypt cutouts on the live rig. Move the cursor, poke them, make them talk. Everything here renders in real time; nothing is pre-rendered."
        />
        <p className="font-mono text-label text-bone/80" aria-live="off">
          <span className={cn(stats.fps >= 50 ? 'text-ecto' : 'text-candy')}>{stats.fps} fps</span>
          {stats.pose && (
            <span className="text-ash">
              {' '}
              · squash {stats.pose.squash.toFixed(2)} · lean {stats.pose.lean.toFixed(2)} · blink {stats.pose.blink.toFixed(2)} · {stats.pose.viseme}{' '}
              {stats.pose.mouthOpen.toFixed(2)}
            </span>
          )}
        </p>
      </div>

      <div className="grid grid-cols-2 gap-3">
        {([0, 1] as const).map((s) => {
          const pair = s === 0 ? a : b
          const creature = s === 0 ? ca : cb
          return (
            <Panel key={s} variant="inset" padding="none" className={cn('relative overflow-hidden', slot === s && 'ring-2 ring-violet/60')}>
              <div className="pointer-events-none absolute inset-0 [background:radial-gradient(60%_22%_at_50%_88%,rgb(139_92_246/0.22),transparent_70%)]" />
              <CreatureStage
                creature={creature}
                product={pair.product}
                emotion={emotion}
                sleeping={sleeping}
                speech={s === 0 ? speechA : held}
                onPoke={() => setSlot(s)}
                onPose={s === 0 ? onPoseA : undefined}
                className="h-[32dvh] min-h-56 w-full sm:h-[56dvh] sm:max-h-155"
                pokeKey={pokes[s]}
              />
              {pair.product.isDemo && <DemoTag className="pointer-events-none absolute top-3 left-3" />}
              <div className="relative flex flex-wrap items-center gap-2 border-t border-slab bg-crypt/80 px-3 py-2">
                <button
                  type="button"
                  onClick={() => setSlot(s)}
                  className="min-h-11 min-w-0 flex-1 basis-32 rounded-control text-left font-mono text-micro text-bone"
                  aria-pressed={slot === s}
                  aria-label={`Select slot ${s === 0 ? 'A' : 'B'}: ${creature.name}`}
                >
                  <span className="block truncate">
                    <span className={slot === s ? 'text-violet' : 'text-ash'}>{s === 0 ? 'A' : 'B'}</span> · {creature.name}
                  </span>
                  <span className="block truncate text-ash">
                    {getPersonality(creature.personalityCardId).name} · {creature.appearance.eyeStyle}/{creature.appearance.mouthStyle}
                  </span>
                </button>
                <StickerButton size="sm" variant="secondary" onClick={() => poke(s)} aria-label={`Poke ${creature.name}`}>
                  Poke
                </StickerButton>
              </div>
            </Panel>
          )
        })}
      </div>

      <Panel padding="sm" className="space-y-2">
        <p className="font-mono text-micro tracking-label text-ash uppercase">Demo Crypt · click to load into {slot === 0 ? 'A' : 'B'} (thumbs share one WebGL context)</p>
        <div className="grid grid-cols-6 gap-2 sm:grid-cols-12">
          {PAIRS.map((p, i) => (
            <button
              key={p.creature.id}
              type="button"
              onClick={() => pick(i)}
              aria-label={`Load ${p.creature.name} into ${slot === 0 ? 'A' : 'B'}`}
              aria-pressed={picks[slot] === i}
              className={cn(
                'h-24 rounded-control border bg-void/60 transition-[border-color] duration-150',
                picks[slot] === i ? 'border-violet' : 'border-slab hover:border-bone/40',
              )}
            >
              <CreatureThumb creature={p.creature} product={p.product} sleeping={sleeping} />
            </button>
          ))}
        </div>
      </Panel>

      <div className="grid gap-3 lg:grid-cols-3">
        <Panel padding="sm" className="space-y-2">
          <p className="font-mono text-micro tracking-label text-ash uppercase">Emotion (both)</p>
          <div className="flex flex-wrap gap-1.5">
            {EMOTIONS.map((e) => (
              <Chip key={e} size="sm" pressed={emotion === e} onClick={() => setEmotion(e)}>
                {e}
              </Chip>
            ))}
          </div>
          <p className="pt-1 font-mono text-micro tracking-label text-ash uppercase">State</p>
          <div className="flex flex-wrap gap-1.5">
            <Chip size="sm" pressed={sleeping} onClick={() => setSleeping((v) => !v)}>
              asleep
            </Chip>
            <Chip size="sm" tone="blood" pressed={midnight} onClick={() => setMidnight(!midnight)}>
              midnight
            </Chip>
            <Chip size="sm" pressed={reducedOverride === true} onClick={() => setReduced(reducedOverride === true ? null : true)}>
              reduced motion
            </Chip>
          </div>
        </Panel>

        <Panel padding="sm" className="space-y-2">
          <p className="font-mono text-micro tracking-label text-ash uppercase">Mouth · 9 visemes (hold)</p>
          <div className="flex flex-wrap gap-1.5">
            {VISEME_IDS.map((v) => (
              <Chip key={v} size="sm" pressed={hold === v} onClick={() => (setCycling(false), setHold(hold === v ? null : v))}>
                {v}
              </Chip>
            ))}
          </div>
          <label className="grid grid-cols-[5rem_1fr_3rem] items-center gap-2 font-mono text-label">
            <span className="text-ash">open</span>
            <input type="range" min={0} max={1} step={0.01} value={open} onChange={(e) => setOpen(Number(e.target.value))} className="h-9 w-full accent-(--color-ecto)" />
            <span className="text-right text-bone">{open.toFixed(2)}</span>
          </label>
          <div className="flex flex-wrap items-center gap-2">
            <StickerButton size="sm" variant="secondary" onClick={() => setCycling(true)} disabled={cycling}>
              Run all 9
            </StickerButton>
            <StickerButton size="sm" onClick={say}>
              Say catchphrase (A)
            </StickerButton>
          </div>
          {voiceNote && <p className="font-mono text-micro text-ash">voice: {voiceNote}</p>}
        </Panel>

        <Panel padding="sm" className="space-y-2">
          <p className="font-mono text-micro tracking-label text-ash uppercase">Eyes (both)</p>
          <div className="flex flex-wrap gap-1.5">
            <Chip size="sm" pressed={eye === null} onClick={() => setEye(null)}>
              preset
            </Chip>
            {EYE_STYLES.map((s) => (
              <Chip key={s} size="sm" pressed={eye === s} onClick={() => setEye(s)}>
                {s}
              </Chip>
            ))}
          </div>
          <p className="pt-1 font-mono text-micro tracking-label text-ash uppercase">Mouth style (both)</p>
          <div className="flex flex-wrap gap-1.5">
            <Chip size="sm" pressed={mouth === null} onClick={() => setMouth(null)}>
              preset
            </Chip>
            {MOUTH_STYLES.map((s) => (
              <Chip key={s} size="sm" pressed={mouth === s} onClick={() => setMouth(s)}>
                {s}
              </Chip>
            ))}
          </div>
        </Panel>
      </div>

      <Panel padding="sm" className="space-y-3">
        <p className="font-mono text-micro tracking-label text-ash uppercase">
          Pose sheet · {ca.name} · static frames through the reel path (createCreatureFrameRenderer, face close-up)
        </p>
        <PoseSheet pair={a} creature={ca} kind="viseme" midnight={midnight} />
        <PoseSheet pair={a} creature={ca} kind="emotion" midnight={midnight} />
        <PoseSheet pair={a} creature={ca} kind="body" midnight={midnight} />
      </Panel>
    </div>
  )
}

/** body row: the deformation range, the extra pose channels, sleep and Midnight */
const BODY: Record<string, Partial<RigPose>> = {
  'squash -1': { squash: -1 },
  'stretch +1': { squash: 1 },
  'lean -1': { lean: -1 },
  'lean +1': { lean: 1 },
  'wobble': { wobble: 1, wobblePhase: 1.6 },
  'hop': { hop: 0.1 },
  'turn': { turn: 1, lookAt: { x: 0.9, y: 0 } },
  'breath 1': { breath: 1 },
  'asleep': { awake: 0, blink: 1 },
  'midnight': { cursed: true, emotion: 'smug' },
}

function PoseSheet({ pair, creature, kind, midnight }: { pair: Pair; creature: Creature; kind: 'viseme' | 'emotion' | 'body'; midnight: boolean }) {
  const img = useCreatureImage(pair.product.cutout)
  const refs = useRef<(HTMLCanvasElement | null)[]>([])
  const items: readonly string[] = kind === 'viseme' ? VISEME_IDS : kind === 'emotion' ? EMOTIONS : Object.keys(BODY)
  useEffect(() => {
    if (img.status !== 'ready') return
    const fr = createCreatureFrameRenderer(pair.product, creature, img.image, { focus: kind === 'body' ? 'body' : 'face', shadow: kind === 'body' })
    const dpr = Math.min(2, window.devicePixelRatio || 1)
    items.forEach((it, i) => {
      const c = refs.current[i]
      const ctx = c?.getContext('2d')
      if (!c || !ctx) return
      c.width = Math.round(c.clientWidth * dpr)
      c.height = Math.round(c.clientHeight * dpr)
      const base = { ...restPose(1000 + i * 137), cursed: midnight }
      const pose: CreaturePose =
        kind === 'viseme'
          ? { ...base, viseme: it as VisemeId, mouthOpen: VISEME_SHAPES[it as VisemeId].open }
          : kind === 'emotion'
            ? { ...base, emotion: it as Emotion }
            : { ...base, ...BODY[it] }
      ctx.clearRect(0, 0, c.width, c.height)
      fr.draw(ctx, { x: 0, y: 0, w: c.width, h: c.height }, pose)
    })
    fr.dispose()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [img.status, img.image, pair, creature, kind, midnight])
  return (
    <div className="grid grid-cols-5 gap-2 sm:grid-cols-10">
      {items.map((it, i) => (
        <figure key={it} className="space-y-1">
          <canvas ref={(el) => void (refs.current[i] = el)} className="aspect-square w-full rounded-control border border-slab bg-void/60" aria-label={`${creature.name}: ${it}`} role="img" />
          <figcaption className="text-center font-mono text-micro text-ash">{it}</figcaption>
        </figure>
      ))}
    </div>
  )
}
