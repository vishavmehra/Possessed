/**
 * /lab/ar — sandbox for the Haunt AR engine (src/engine/ar). Not a product screen.
 * Flow: photo -> compile target -> pick mode (the capability table decides) -> start AR -> see the creature
 * anchored to the packaging (manual phone test) or the honest fallbacks.
 *
 * Query switches (for headless / repeatable QA): ?autocompile=1 loads the demo photo and compiles it,
 * ?autostart=1 starts the decided mode once ready, ?force=ar|camera-overlay|product-page overrides the decision,
 * ?scale= &ox= &oy= &lift= &tilt= preset the creature placement, ?living=1 uses the animated Sauce Boss rig instead of the flat cutout.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router'
import { Camera, CameraOff, Play, Square } from 'lucide-react'
import type { ImageRef } from '@shared/schemas'
import {
  PLACEMENT_LIMITS,
  decideArMode,
  detectCapabilities,
  livingCreatureFactory,
  resolvePlacement,
  useArSession,
  type ArCapabilities,
  type ArEvent,
  type ArMode,
  type ArPlacement,
  type ArSessionState,
  type CameraFailureKind,
} from '@/engine/ar'
import { Chip } from '@/components/ui/Chip'
import { Panel } from '@/components/ui/Panel'
import { StickerButton } from '@/components/ui/StickerButton'
import { cn } from '@/lib/utils'
import { useCrypt } from '@/state/crypt'
import { Mono, Section, Slider } from './labUi'
import { QrPanel } from './QrPanel'
import { TargetPanel } from './TargetPanel'
import { useLabTarget } from './useLabTarget'

const CAMERA_KINDS: ReadonlySet<string> = new Set<CameraFailureKind>([
  'denied',
  'dismissed',
  'not-found',
  'in-use',
  'overconstrained',
  'aborted',
  'unsupported',
  'insecure-context',
  'unknown',
])

const STATE_LABEL: Record<ArSessionState, { text: string; tone: 'neutral' | 'ecto' | 'violet' | 'candy' | 'blood' }> = {
  idle: { text: 'camera off', tone: 'neutral' },
  'requesting-camera': { text: 'asking for camera', tone: 'violet' },
  'loading-engine': { text: 'loading tracker', tone: 'violet' },
  'warming-up': { text: 'warming up GPU', tone: 'violet' },
  searching: { text: 'searching', tone: 'violet' },
  tracking: { text: 'locked on', tone: 'ecto' },
  lost: { text: 'lost', tone: 'candy' },
  passthrough: { text: 'NOT tracking', tone: 'candy' },
  stopped: { text: 'stopped', tone: 'neutral' },
  error: { text: 'error', tone: 'blood' },
}

const LOADING_TEXT: Partial<Record<ArSessionState, string>> = {
  'requesting-camera': 'Waiting for the camera permission prompt. Tap "Allow" so the creature can find the packaging.',
  'loading-engine': 'Loading the tracking engine…',
  'warming-up': 'Warming up the GPU. This takes a few seconds on a phone.',
}

const CHOICES: Array<'auto' | ArMode> = ['auto', 'ar', 'camera-overlay', 'product-page']

export default function ArLabPage() {
  const [params] = useSearchParams()
  const target = useLabTarget()
  const ar = useArSession()
  const [choice, setChoice] = useState<'auto' | ArMode>(() => {
    const f = params.get('force')
    return f === 'ar' || f === 'camera-overlay' || f === 'product-page' ? f : 'auto'
  })
  const [caps, setCaps] = useState<ArCapabilities | null>(null)
  const [placement, setPlacement] = useState<ArPlacement>(() => {
    // ?scale= &ox= &oy= &lift= &tilt= preset the placement (QA convenience)
    const p: Partial<ArPlacement> = {}
    for (const [k, key] of [['scale', 'scale'], ['ox', 'offsetX'], ['oy', 'offsetY'], ['lift', 'lift'], ['tilt', 'tiltDeg']] as const) {
      const v = params.get(k)
      if (v !== null && Number.isFinite(Number(v))) p[key] = Number(v)
    }
    return resolvePlacement(p)
  })
  const [showProduct, setShowProduct] = useState(false)
  const [living, setLiving] = useState(() => params.get('living') === '1')
  // the animated creature needs a Product (face anchor) + Creature: the Demo Crypt's Sauce Boss (labelled demo)
  const crypt = useCrypt()
  useEffect(() => {
    void useCrypt.getState().load()
  }, [])
  const demoRig = useMemo(() => {
    for (const c of crypt.creatures) {
      const p = crypt.products[c.productId]
      if (c.isDemo && p?.cutout.kind === 'url' && p.cutout.url.endsWith('/sauce-boss.png')) return { creature: c, product: p }
    }
    return null
  }, [crypt.creatures, crypt.products])
  const [log, setLog] = useState<string[]>([])
  const autoRan = useRef(false)

  const pushLog = useCallback((line: string) => {
    const t = new Date().toLocaleTimeString([], { hour12: false })
    setLog((l) => [`${t} ${line}`, ...l].slice(0, 12))
  }, [])
  const onEvent = useCallback(
    (e: ArEvent) => {
      if (e.type === 'state') pushLog(`state ${e.prev} → ${e.state}`)
      else if (e.type === 'found') pushLog('target FOUND')
      else if (e.type === 'lost') pushLog('target LOST')
      else if (e.type === 'hint') pushLog(`hint ${e.hint ?? '—'}`)
      else if (e.type === 'error') pushLog(`error ${e.error.kind}`)
    },
    [pushLog],
  )

  // capability probe (never opens the camera)
  const errKind = ar.error?.kind
  useEffect(() => {
    let live = true
    void detectCapabilities({
      hasTrackingTarget: target.ref !== null,
      cameraFailure: errKind && CAMERA_KINDS.has(errKind) ? (errKind as CameraFailureKind) : undefined,
      engineFailed: errKind === 'engine-load-failed' || errKind === 'engine-init-failed',
      userChoice: choice === 'auto' ? undefined : choice,
    }).then((c) => live && setCaps(c))
    return () => {
      live = false
    }
  }, [target.ref, errKind, choice])
  const decision = useMemo(() => (caps ? decideArMode(caps) : null), [caps])

  // query switches: see the header comment
  const wantCompile = params.get('autocompile') === '1'
  const wantStart = params.get('autostart') === '1'
  useEffect(() => {
    if (autoRan.current || !(wantCompile || wantStart)) return
    autoRan.current = true
    void target.loadDemo().then((s) => {
      if (s && wantCompile) void target.compile(s)
    })
  }, [wantCompile, wantStart, target])

  const cutout: ImageRef | undefined = target.source ? { kind: 'url', url: target.source.url } : undefined
  const live = ['requesting-camera', 'loading-engine', 'warming-up', 'searching', 'tracking', 'lost', 'passthrough'].includes(ar.state)

  const start = async () => {
    if (!decision) return
    setLog([])
    if (decision.mode === 'product-page') {
      ar.stop()
      setShowProduct(true)
      pushLog(`mode product-page (${decision.reason})`)
      return
    }
    setShowProduct(false)
    pushLog(`mode ${decision.mode} (${decision.reason})`)
    const creature = living && demoRig ? livingCreatureFactory(demoRig) : undefined
    await ar.start(
      decision.mode === 'ar'
        ? { mode: 'track', target: target.ref!, cutout, creature, fit: creature !== undefined, placement, onEvent }
        : { mode: 'passthrough', cutout, creature, placement, onEvent },
    )
  }

  const stop = () => {
    ar.stop()
    setShowProduct(false)
  }

  const changePlacement = (p: Partial<ArPlacement>) => {
    setPlacement((cur) => ({ ...cur, ...p }))
    ar.setPlacement(p)
  }

  const autoStarted = useRef(false)
  useEffect(() => {
    if (!wantStart || autoStarted.current || !cutout || !decision) return
    if (wantCompile && !params.get('force') && (!target.ref || decision.mode !== 'ar')) return // wait for the compile + the re-decision
    autoStarted.current = true
    void start()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wantStart, wantCompile, cutout, decision, target.ref, params])

  const startReason = !cutout ? 'Load a photo first: the creature needs an image.' : !decision ? 'Checking this device…' : undefined
  const label = STATE_LABEL[ar.state]

  return (
    <div className="mx-auto max-w-6xl space-y-4 px-4 py-6 sm:px-6">
      <header className="space-y-1">
        <p className="font-mono text-micro uppercase tracking-label text-ash">Lab · Haunt engine</p>
        <h1 className="font-display text-title leading-tight text-bone">AR sandbox</h1>
        <p className="max-w-2xl text-small text-bone/75">
          Compile a tracking target from a product photo, then point a phone camera at the printed photo (or the real label). The creature must stay stuck to
          it. No camera or no target? The capability table below picks an honest fallback.
        </p>
      </header>

      <div className="grid gap-4 lg:grid-cols-2 lg:items-start">
        <TargetPanel t={target} />

        <Section title="2 · Which mode runs here?" kicker="Capability table">
          {caps ? (
            <div className="flex flex-wrap gap-1.5" aria-label="Detected capabilities">
              <Chip size="sm" tone={caps.secureContext ? 'ecto' : 'blood'}>secure context</Chip>
              <Chip size="sm" tone={caps.hasCameraApi ? 'ecto' : 'blood'}>camera API</Chip>
              <Chip size="sm" tone={caps.hasWebGL ? 'ecto' : 'blood'}>WebGL</Chip>
              <Chip size="sm" tone={caps.hasWorkers ? 'ecto' : 'blood'}>workers</Chip>
              <Chip size="sm" tone={caps.hasTrackingTarget ? 'ecto' : 'candy'}>{caps.hasTrackingTarget ? 'target compiled' : 'no target yet'}</Chip>
              <Chip size="sm" tone={caps.cameraPermission === 'denied' ? 'blood' : 'neutral'}>camera permission: {caps.cameraPermission}</Chip>
            </div>
          ) : (
            <Mono>probing…</Mono>
          )}
          {decision && (
            <div className="space-y-2" aria-live="polite">
              <div className="flex flex-wrap items-center gap-2">
                <Chip variant="solid" tone={decision.mode === 'ar' ? 'ecto' : decision.mode === 'camera-overlay' ? 'candy' : 'violet'}>
                  mode: {decision.mode}
                </Chip>
                <Mono>reason: {decision.reason}</Mono>
              </div>
              <p>{decision.message}</p>
              {decision.alternatives.length > 0 && <Mono className="block">also possible: {decision.alternatives.join(', ')}</Mono>}
            </div>
          )}
          <div className="flex flex-wrap gap-2" role="group" aria-label="Force a mode">
            {CHOICES.map((c) => (
              <Chip key={c} pressed={choice === c} onClick={() => setChoice(c)}>
                {c === 'auto' ? 'auto (decide)' : `force ${c}`}
              </Chip>
            ))}
          </div>
        </Section>

        <Section title="3 · Stage" kicker="Camera + creature" className="lg:col-start-2 lg:row-start-1 lg:row-span-3">
          <div className="flex flex-wrap items-center gap-2">
            {live || ar.starting ? (
              <StickerButton variant="danger" size="sm" icon={<Square />} onClick={stop}>
                Stop
              </StickerButton>
            ) : (
              <StickerButton
                size="sm"
                icon={decision?.mode === 'product-page' ? <CameraOff /> : <Play />}
                onClick={() => void start()}
                disabled={!cutout || !decision}
                disabledReason={startReason}
              >
                {decision?.mode === 'product-page' ? 'Open product page' : decision?.mode === 'camera-overlay' ? 'Start camera (not tracking)' : 'Start AR'}
              </StickerButton>
            )}
            <Chip pressed={living} onClick={() => setLiving((v) => !v)} disabled={!demoRig || live || ar.starting}>
              {living ? 'living creature (demo Sauce Boss)' : 'flat cutout'}
            </Chip>
            <Chip variant="solid" tone={label.tone} aria-live="polite">
              {label.text}
            </Chip>
            {ar.state === 'tracking' && <Mono>{ar.trackFps} track fps</Mono>}
            {ar.foundCount > 0 && <Mono>locked {ar.foundCount}×</Mono>}
          </div>

          <div className="relative">
            {showProduct && (
              <Panel variant="inset" className="grid aspect-3/4 max-h-[75vh] w-full place-items-center overflow-hidden" padding="md">
                <div className="space-y-2 text-center">
                  <Chip tone="violet">product page mode · lab preview</Chip>
                  {cutout && <img src={cutout.kind === 'url' ? cutout.url : ''} alt="Product cutout" className="mx-auto max-h-[45vh] object-contain" />}
                  <p className="mx-auto max-w-xs text-small text-bone/80">
                    No camera needed: the real Haunt page keeps the creature, the product Q&A and the QR journey here. This preview only shows when the capability
                    table picks it; Q&A is built by the Haunt screen.
                  </p>
                </div>
              </Panel>
            )}
            {/* always mounted so the session has a container; hidden while the product-page preview shows */}
            <div
              ref={ar.containerRef}
              aria-label="AR camera view"
              className={cn(
                'relative aspect-3/4 max-h-[75vh] w-full overflow-hidden rounded-panel border border-slab bg-void shadow-[inset_0_2px_14px_rgb(0_0_0/0.55)]',
                showProduct && 'hidden',
              )}
            />

            {!showProduct && LOADING_TEXT[ar.state] && (
              <p
                role="status"
                className="pointer-events-none absolute inset-x-6 top-1/2 -translate-y-1/2 rounded-control border border-violet/50 bg-void/85 p-3 text-center text-small text-bone"
              >
                {LOADING_TEXT[ar.state]}
              </p>
            )}

            {!showProduct && !live && !ar.error && (
              <div className="pointer-events-none absolute inset-0 grid place-items-center p-6 text-center">
                <div className="space-y-2">
                  <Camera className="mx-auto size-8 text-ash" aria-hidden />
                  <p className="font-mono text-label text-ash">camera is off. Nothing is recorded or uploaded.</p>
                </div>
              </div>
            )}

            {ar.state === 'passthrough' && (
              <div className="pointer-events-none absolute inset-x-3 top-3 rounded-control border-2 border-candy bg-void/85 p-2 text-center">
                <p className="font-mono text-label font-bold uppercase tracking-label text-candy">Not tracking</p>
                <p className="text-micro text-bone/80">The creature is overlaid on your camera. It is NOT anchored to the packaging.</p>
              </div>
            )}

            {live && ar.hintText && (
              <p
                aria-live="polite"
                className="pointer-events-none absolute inset-x-3 bottom-3 rounded-control border border-bone/25 bg-void/85 p-2 text-center text-small text-bone"
              >
                {ar.hintText}
              </p>
            )}

            {ar.error && (
              <Panel variant="sticker" accent="blood" className="absolute inset-3 top-auto space-y-2" padding="sm" role="alert">
                <p className="font-semibold text-blood">
                  {ar.error.kind === 'denied' || ar.error.kind === 'dismissed' ? 'Camera permission needed' : 'AR could not start'}
                </p>
                <p className="text-small text-bone">{ar.error.message}</p>
                <Mono className="block">code: {ar.error.kind}</Mono>
                <div className="flex flex-wrap gap-2">
                  {ar.error.canRetry && (
                    <StickerButton size="sm" variant="secondary" onClick={() => void start()}>
                      Try again
                    </StickerButton>
                  )}
                  <StickerButton
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                      setChoice('product-page')
                      ar.stop()
                      setShowProduct(true)
                    }}
                  >
                    Use product page instead
                  </StickerButton>
                </div>
              </Panel>
            )}
          </div>

          <div className="space-y-1">
            <p className="font-mono text-micro uppercase tracking-label text-ash">Creature placement (target widths)</p>
            <Slider label="scale" value={placement.scale} {...PLACEMENT_LIMITS.scale} step={0.05} onChange={(scale) => changePlacement({ scale })} />
            <Slider label="offset x" value={placement.offsetX} {...PLACEMENT_LIMITS.offset} step={0.05} onChange={(offsetX) => changePlacement({ offsetX })} />
            <Slider label="offset y" value={placement.offsetY} {...PLACEMENT_LIMITS.offset} step={0.05} onChange={(offsetY) => changePlacement({ offsetY })} />
            <Slider label="lift" value={placement.lift} {...PLACEMENT_LIMITS.lift} step={0.01} onChange={(lift) => changePlacement({ lift })} />
            <Slider label="pop-up tilt" value={placement.tiltDeg} {...PLACEMENT_LIMITS.tiltDeg} step={1} unit="°" onChange={(tiltDeg) => changePlacement({ tiltDeg })} />
          </div>

          {target.source && target.ref && (
            <details className="rounded-control border border-slab p-2">
              <summary className="min-h-11 cursor-pointer py-2 font-mono text-label text-ash">Show the target on a second screen</summary>
              <img src={target.source.url} alt="The tracking photo, to point a phone at" className="mx-auto mt-2 max-h-96 w-auto bg-white object-contain" />
            </details>
          )}

          <div>
            <p className="font-mono text-micro uppercase tracking-label text-ash">Event log</p>
            <ul className="mt-1 max-h-40 space-y-0.5 overflow-auto font-mono text-micro text-bone/75" aria-live="off">
              {log.length === 0 ? <li className="text-ash">no events yet</li> : log.map((l, i) => <li key={`${i}-${l}`}>{l}</li>)}
            </ul>
          </div>
        </Section>

        <QrPanel defaultCreatureId="creat_demo000001" />
      </div>
    </div>
  )
}
