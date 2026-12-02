/**
 * Stitch / Operating Table (`/stitch`, F17-F21). Two souls on the platforms, one lever, ONE orchestrated cinematic,
 * a real fused creature saved to the Crypt with both parents. Plan + build notes: docs/_screens/stitch.md.
 *
 * Truth rules: the CTA is gated by checkFusionPair; the step list only moves on real FusionProgress events; the
 * master timeline holds at `gate` until runFusion resolved and again before the burst until persistFusion resolved.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import gsap from 'gsap'
import { ArrowLeftRight, FastForward, Pencil, RotateCcw, X } from 'lucide-react'
import { getPersonality } from '@shared/personalities'
import { LabStage, type PostFXHandle } from '@/components/fx3d'
import { hasWebGL } from '@/components/creatures/useCreatureImage'
import { CreatureThumb } from '@/components/creatures/CreatureThumb'
import { ErrorState, IconButton, Panel, RitualLoader, StickerButton, StickerLink, Sigil, Tabs, TabsContent, TabsList, TabsTrigger, VisuallyHidden, toast, useMediaQuery } from '@/components/ui'
import { cn } from '@/lib/utils'
import { useAmbience, useSfx } from '@/engine/audio'
import { checkFusionPair, type FusionResult, type FusionSide } from '@/engine/fusion/runFusion'
import { selectCreatedCreatureCount, useCrypt } from '@/state/crypt'
import { bumpPossession } from '@/state/possession'
import { useMidnight, useReducedMotion } from '@/state/session'
import {
  BEAT_LINES,
  COPY,
  EMPTY_SLOTS,
  clearSlot,
  failureCopy,
  missingFor,
  pairLine,
  otherSlot,
  placeInSlot,
  placedLine,
  resultView,
  swapSlots,
  tapTarget,
  wokeLine,
  type Beat,
  type Refusal,
  type SlotId,
  type Slots,
  type Specimen,
} from './model'
import { useFusionRun, useSlotParams, useSources, useSpecimens } from './data'
import { CaseFile, EmptyCase, RenameDialog, ResultSpecimen, RunStatus } from './Panels'
import { SlotWell, SpecimenPicker, SpecimenShelf, useDrop } from './Shelf'
import { TableScene } from './TableScene'
import { pairKeyOf, suggestFor, type Suggestion } from './matches'
import { SuggestedPairs } from './Suggestions'
import { bloomFor, buildPost, buildPre, createRig, restTable, type CamPose, type Cues } from './timeline'

type V3 = [number, number, number]
const CAMS: Record<'desk' | 'phone', Record<CamPose, { position: V3; target: V3; fov: number }>> = {
  desk: {
    rest: { position: [0.35, 2.05, 6.1], target: [0.12, 1.52, 0], fov: 34 },
    close: { position: [0.2, 1.95, 5.3], target: [0.05, 1.55, 0], fov: 34 },
    punch: { position: [0.12, 1.9, 4.95], target: [0.02, 1.55, 0], fov: 34 },
    // the woken hybrid (0.9 m on the slab at y 1.0) fills about 44% of the stage height
    hero: { position: [0.1, 1.62, 3.35], target: [0.02, 1.42, 0], fov: 34 },
  },
  phone: {
    rest: { position: [0, 1.95, 5.6], target: [0, 1.48, 0], fov: 38 },
    close: { position: [0, 1.9, 4.9], target: [0, 1.5, 0], fov: 38 },
    punch: { position: [0, 1.85, 4.5], target: [0, 1.52, 0], fov: 38 },
    hero: { position: [0, 1.62, 3.3], target: [0, 1.42, 0], fov: 38 },
  },
}
const DEMO_PAIR = ['demo_creature_sauce-boss', 'demo_creature_zap-can'] as const
/** px at the bottom of a phone covered by the sticky studio bar + the shell dock (measured: bar top 716 of 844) */
const PHONE_BOTTOM_CHROME = 150

/** next frame (after the commit that mounts or unmounts the target) */
const focusSoon = (selector: string) => requestAnimationFrame(() => document.querySelector<HTMLElement>(selector)?.focus({ preventScroll: true }))

const REFUSAL: Record<Refusal, string> = { same: COPY.same, missing: COPY.missingCutout + '. Summon it again to stitch it.', unknown: COPY.unknown, busy: COPY.busy }

export default function StitchPage() {
  useAmbience('operating')
  const reduced = useReducedMotion()
  const midnight = useMidnight()
  const phone = useMediaQuery('(max-width: 767px)')
  const desktop = useMediaQuery('(min-width: 1024px)')
  const play = useSfx()

  /* ── crypt + cutouts ── */
  const { ready, error: cryptError, list, retry: retryCrypt } = useSpecimens()
  const products = useMemo(() => list.map((s) => s.product), [list])
  const { sources, recheck } = useSources(products)
  const byId = useMemo(() => new Map(list.map((s) => [s.creature.id, s])), [list])
  const statusOf = useCallback((productId: string) => sources[productId]?.status, [sources])

  /* ── screen state ── */
  const [slots, setSlots] = useState<Slots>(EMPTY_SLOTS)
  const [notice, setNotice] = useState<string | null>(null)
  const [announce, setAnnounce] = useState('')
  const [beat, setBeat] = useState<Beat | null>(null)
  const [picker, setPicker] = useState<SlotId | null>(null)
  const [cam, setCam] = useState<CamPose>('rest')
  const [scene, setScene] = useState<'loading' | '3d' | 'flat'>(() => (hasWebGL() ? 'loading' : 'flat'))
  const [renameOpen, setRenameOpen] = useState(false)
  const [nameOverride, setNameOverride] = useState<string | null>(null)
  const [tab, setTab] = useState('case')
  const [specimenNo, setSpecimenNo] = useState<number | null>(null)

  const rig = useRef(createRig()).current
  // dev-only handle for the Playwright flow (scratch/flows/stitch-main.mjs); stripped from production builds
  if (import.meta.env.DEV) (window as unknown as { __stitchRig?: unknown }).__stitchRig = rig
  const master = useRef<gsap.core.Timeline | null>(null)
  const post = useRef<gsap.core.Timeline | null>(null)
  const gate = useRef({ fusionId: '', postReady: false, saved: false, skip: false })
  const sceneRef = useRef(scene)
  sceneRef.current = scene
  const phoneRef = useRef(phone)
  phoneRef.current = phone
  const reducedRef = useRef(reduced)
  reducedRef.current = reduced
  const revealedFor = useRef<string | null>(null)
  const watchdog = useRef<ReturnType<typeof setTimeout> | null>(null)
  const headingRef = useRef<HTMLHeadingElement>(null)
  const errorRef = useRef<HTMLDivElement>(null)
  const revealRef = useRef<() => void>(() => {})

  const postRef = useCallback((h: PostFXHandle | null) => void (rig.fx.post = h), [rig])
  const cues: Cues = useMemo(
    () => ({
      beat: (b) => {
        setBeat(b)
        if (!rig.quiet) setAnnounce(BEAT_LINES[b])
      },
      sound: (n, o) => play(n, o),
      camera: (p) => setCam(p),
      gate: () => {
        if (!gate.current.saved) master.current?.pause()
      },
      wake: () => revealRef.current(),
    }),
    [play, rig],
  )

  /* ── cinematic control ── */
  const killCinematic = useCallback(() => {
    master.current?.kill()
    master.current = null
    post.current = null
    if (watchdog.current) clearTimeout(watchdog.current)
    watchdog.current = null
  }, [])

  const begin = useCallback(() => {
    killCinematic()
    gate.current = { fusionId: '', postReady: false, saved: false, skip: false }
    revealedFor.current = null
    setNameOverride(null)
    if (sceneRef.current !== '3d') return
    try {
      restTable(rig)
      const m = gsap.timeline({ paused: true })
      m.add(buildPre(rig, cues, { calm: reduced }), 0)
      m.addLabel('gate')
      m.call(() => void (!gate.current.postReady && m.pause()), [], 'gate')
      m.to({}, { duration: 0.05 }, 'gate')
      master.current = m
      m.play(0)
    } catch {
      // a broken timeline never blocks the fusion: the flat path reveals on save
      killCinematic()
    }
  }, [cues, killCinematic, reduced, rig])

  const skipNow = useCallback(() => {
    const m = master.current
    const p = post.current
    const g = gate.current
    if (!m || !p || !g.postReady) {
      g.skip = true
      return
    }
    const t = (m.labels.gate ?? 0) + (p.labels.preburst ?? 0) / p.timeScale()
    rig.quiet = true
    try {
      if (m.time() < t) m.seek(t, false)
    } finally {
      rig.quiet = false
    }
    m.play()
  }, [rig])

  const onBodyReady = useCallback(
    (fusionId: string) => {
      const g = gate.current
      const m = master.current
      if (!m || fusionId !== g.fusionId || g.postReady) return
      try {
        const p = buildPost(rig, cues, { calm: reduced })
        if (reduced) p.timeScale(1.8)
        m.add(p, 'gate')
        post.current = p
        g.postReady = true
        if (g.skip) skipNow()
        else if (m.paused() && m.time() >= (m.labels.gate ?? 0) - 0.001) m.resume()
      } catch {
        killCinematic()
        if (g.saved) revealRef.current()
      }
    },
    [cues, killCinematic, reduced, rig, skipNow],
  )

  const run = useFusionRun({
    onBegin: begin,
    onResult: (r) => {
      gate.current.fusionId = r.fusion.id
    },
    onSaved: () => {
      gate.current.saved = true
      const m = master.current
      if (sceneRef.current !== '3d' || !m) {
        revealRef.current()
        return
      }
      if (m.paused() && gate.current.postReady) m.resume()
      // never leave the user stuck behind a stalled cinematic
      watchdog.current = setTimeout(() => revealRef.current(), reduced ? 6000 : 16000)
    },
    onRecover: () => {
      killCinematic()
      restTable(rig, reduced ? 0 : 0.5)
      setBeat(null)
      setCam('rest')
    },
  })
  const { phase, result } = run
  const busy = phase.kind === 'fusing'
  const resultRef = useRef<FusionResult | null>(null)
  resultRef.current = result
  // the hybrid is saved before the burst (persistFusion gates it): keep it off the shelf until it wakes, or the
  // shelf would announce its name while the lightning is still striking
  const pendingId = busy && result ? result.creature.id : null
  const shelfList = useMemo(() => (pendingId ? list.filter((s) => s.creature.id !== pendingId) : list), [list, pendingId])

  revealRef.current = () => {
    const r = resultRef.current
    if (!r || !gate.current.saved || revealedFor.current === r.fusion.id) return
    revealedFor.current = r.fusion.id
    if (watchdog.current) clearTimeout(watchdog.current)
    run.reveal()
    // persistFusion saved this creature through the Crypt store, which raised the counter: it is the user's Nth creation
    const n = selectCreatedCreatureCount(useCrypt.getState())
    setSpecimenNo(n > 0 ? n : null)
    bumpPossession('fusion', { creatureId: r.creature.id }) // the path carries the fused creature on (unlocks Fusion Birth in Unleash)
    // no toast here: the live region and the specimen confirm the save, and a toast would cover the next action
    setAnnounce(wokeLine(r.creature.name))
    // the hero framing (a static cut under reduced motion: the camera rig snaps when parallax is 0)
    setCam('hero')
    setTab('case')
  }

  useEffect(() => () => killCinematic(), [killCinematic])

  /* ── focus on reveal / failure ── */
  useEffect(() => {
    if (phase.kind !== 'revealed' && phase.kind !== 'failed') return
    // next frame: the trigger that held focus (lever / Skip) has just unmounted in this same commit
    const id = requestAnimationFrame(() => {
      const el = phase.kind === 'revealed' ? headingRef.current : errorRef.current
      el?.focus({ preventScroll: true })
      // phone: lift the specimen heading just above the sticky bar, so the woken creature stays on screen above it
      if (phoneRef.current && el) {
        const over = el.getBoundingClientRect().bottom - (window.innerHeight - PHONE_BOTTOM_CHROME)
        if (over > 0) window.scrollBy({ top: over, behavior: reducedRef.current ? 'auto' : 'smooth' })
      }
    })
    return () => cancelAnimationFrame(id)
  }, [phase.kind])

  /* ── focus on start: the lever unmounts and Skip takes its place ── */
  const skipRef = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (!busy) return
    const id = requestAnimationFrame(() => skipRef.current?.focus({ preventScroll: true }))
    return () => cancelAnimationFrame(id)
  }, [busy])

  /* ── slots ── */
  const specOf = (id: string | null) => (id ? (byId.get(id) ?? null) : null)
  const a = specOf(slots.A)
  const b = specOf(slots.B)
  // a creature that vanished from the Crypt empties its slot
  useEffect(() => {
    if (!ready) return
    setSlots((s) => ((!s.A || byId.has(s.A)) && (!s.B || byId.has(s.B)) ? s : { A: s.A && byId.has(s.A) ? s.A : null, B: s.B && byId.has(s.B) ? s.B : null }))
  }, [byId, ready])

  const resetRun = run.reset
  const another = useCallback(() => {
    killCinematic()
    resetRun()
    restTable(rig)
    revealedFor.current = null
    setNameOverride(null)
    setBeat(null)
    setCam('rest')
    setSlots(EMPTY_SLOTS)
  }, [killCinematic, resetRun, rig])
  const anotherAndFocus = useCallback(() => {
    another()
    // the result unmounts: hand focus to the first slot so the keyboard user starts the next pair from the table
    focusSoon('[data-slot-well="A"] button')
  }, [another])

  /** selector to focus once the picker sheet has closed: the lever when both slots are full, else the empty slot (never BODY) */
  const focusAfterPicker = useRef<string | null>(null)
  const handlePickerClosed = useCallback((e: Event) => {
    const target = focusAfterPicker.current
    if (!target) return
    focusAfterPicker.current = null
    e.preventDefault()
    focusSoon(target)
  }, [])
  const placeAt = useCallback(
    (id: string, slot: SlotId, from?: 'shelf' | 'picker') => {
      const base = phase.kind === 'revealed' ? EMPTY_SLOTS : slots
      if (phase.kind === 'revealed') another()
      const r = placeInSlot(base, slot, id, {
        productOf: (cid) => byId.get(cid)?.product.id,
        status: (cid) => {
          const s = byId.get(cid)
          return s ? statusOf(s.product.id) : undefined
        },
        busy,
      })
      if (r.refusal) {
        setNotice(REFUSAL[r.refusal])
        setAnnounce(REFUSAL[r.refusal])
        play('uiError')
        return
      }
      if (phase.kind === 'failed') resetRun()
      setSlots(r.slots)
      setNotice(null)
      const name = byId.get(id)?.creature.name
      if (name) setAnnounce(placedLine(name, slot))
      play('poke', { intensity: 0.5 })
      // from the shelf, the next action is the lever: do not make a keyboard user tab back across the page
      // from the picker sheet, focus is handed over when the sheet has closed (see onCloseAutoFocus below)
      const full = !!(r.slots.A && r.slots.B)
      if (from === 'shelf' && full) focusSoon('[data-stitch-cta]')
      else if (from === 'picker') focusAfterPicker.current = full ? '[data-stitch-cta]' : `[data-slot-well="${otherSlot(slot)}"] button`

    },
    [another, busy, byId, phase.kind, play, resetRun, slots, statusOf],
  )
  /* -- Collab Matchmaker: three rule-based pairs, one tap loads both slots -- */
  // one specimen already on the table (a manual pick or the Judge's Path ?a=): every pair keeps it
  const anchor = phase.kind !== 'revealed' && !!slots.A !== !!slots.B ? (slots.A ?? slots.B ?? undefined) : undefined
  const suggestions = useMemo(() => (ready ? suggestFor(shelfList, statusOf, anchor) : []), [shelfList, ready, statusOf, anchor])
  const stageRef = useRef<HTMLElement>(null)
  const loadPair = useCallback(
    (s: Suggestion) => {
      if (busy) return
      if (phase.kind === 'revealed') another()
      const ctx = {
        productOf: (cid: string) => byId.get(cid)?.product.id,
        status: (cid: string) => {
          const sp = byId.get(cid)
          return sp ? statusOf(sp.product.id) : undefined
        },
      }
      const first = placeInSlot(EMPTY_SLOTS, 'A', s.a.creature.id, ctx)
      const both = first.refusal ? first : placeInSlot(first.slots, 'B', s.b.creature.id, ctx)
      if (both.refusal) {
        setNotice(REFUSAL[both.refusal])
        setAnnounce(REFUSAL[both.refusal])
        play('uiError')
        return
      }
      if (phase.kind === 'failed') resetRun()
      setSlots(both.slots)
      setNotice(null)
      setAnnounce(pairLine(s.a.creature.name, s.b.creature.name))
      play('poke', { intensity: 0.6 })
      focusSoon('[data-stitch-cta]')
      // on a phone the list sits below the stage: bring the table back into view so the pair is seen landing
      if (phoneRef.current) stageRef.current?.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'start' })
    },
    [another, busy, byId, phase.kind, play, reduced, resetRun, statusOf],
  )
  const activeKey = a && b ? pairKeyOf(a.creature.id, b.creature.id) : null
  const suggested = suggestions.length > 0 && (
    <SuggestedPairs items={suggestions} status={statusOf} activeKey={activeKey} disabled={busy} onLoad={loadPair} />
  )

  const tap = useCallback((id: string) => placeAt(id, tapTarget(phase.kind === 'revealed' ? EMPTY_SLOTS : slots), 'shelf'), [phase.kind, placeAt, slots])
  const placeFromShelf = useCallback((id: string, slot: SlotId) => placeAt(id, slot, 'shelf'), [placeAt])
  const slotOf = useCallback((cid: string): SlotId | null => (phase.kind === 'revealed' ? null : slots.A === cid ? 'A' : slots.B === cid ? 'B' : null), [phase.kind, slots])

  /* ── ?a= ?b= ── */
  const params = useSlotParams()
  const inited = useRef(false)
  useEffect(() => {
    if (!ready || inited.current) return
    inited.current = true
    let s = EMPTY_SLOTS
    const bad: string[] = []
    let twin = false
    for (const [slot, id] of [['A', params.initial.a], ['B', params.initial.b]] as const) {
      if (!id) continue
      const r = placeInSlot(s, slot, id, { productOf: (cid) => byId.get(cid)?.product.id, status: () => undefined })
      if (r.refusal === 'same') twin = true
      else if (r.refusal) bad.push(id)
      else s = r.slots
    }
    setSlots(s)
    // a link that names the same soul twice is not "missing from the shelf": say what really happened
    if (bad.length) setNotice(`Not on the shelf: ${bad.join(', ')}. Pick from the Crypt instead.`)
    else if (twin) setNotice(COPY.same)
  }, [byId, params.initial, ready])
  useEffect(() => {
    if (inited.current) params.write(slots.A, slots.B)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slots.A, slots.B])

  /* ── gating ── */
  const side = (s: Specimen | null): FusionSide | null => {
    if (!s) return null
    const src = sources[s.product.id]
    return { creature: s.creature, product: s.product, cutout: src?.status === 'ready' ? src.image : undefined }
  }
  const sideA = side(a)
  const sideB = side(b)
  const stA = a ? statusOf(a.product.id) : undefined
  const stB = b ? statusOf(b.product.id) : undefined
  const pair = checkFusionPair(sideA, sideB)
  const reason = busy
    ? COPY.busy
    : !a && !b
      ? COPY.needTwo
      : !a || !b
        ? COPY.needOne
        : stA === 'missing'
          ? missingFor('A')
          : stB === 'missing'
            ? missingFor('B')
            : stA !== 'ready' || stB !== 'ready'
              ? COPY.checking
              : !pair.ok
                ? pair.code === 'same_creature'
                  ? COPY.same
                  : (pair.reasons[0] ?? COPY.needTwo)
                : null

  const pull = async () => {
    if (reason || !sideA || !sideB) return
    setNotice(null)
    // the 3D lever beat plays its own clunk
    if (sceneRef.current !== '3d') play('leverClunk')
    const outcome = await run.start(sideA, sideB)
    if (outcome === 'cancelled') toast(COPY.cancelled)
    if (outcome === 'failed') play('uiError')
  }
  const retry = () => {
    recheck()
    void pull()
  }

  /* ── Esc: cancel before the save, skip after ── */
  useEffect(() => {
    if (!busy) return
    const on = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return
      e.preventDefault()
      if (result) skipNow()
      else run.cancel()
    }
    window.addEventListener('keydown', on)
    return () => window.removeEventListener('keydown', on)
  }, [busy, result, run.cancel, skipNow])

  /* ── stage drop (left half = A, right half = B) ── */
  const stageDrop = useDrop((id, e) => {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect()
    placeAt(id, e.clientX < r.left + r.width / 2 ? 'A' : 'B')
  }, !busy)

  /* ── derived view ── */
  const revealed = phase.kind === 'revealed' && result && a && b
  const view = revealed ? resultView(result, a, b) : null
  if (view && nameOverride) {
    // the generated lines were written around the first name: show the new one in them too (display only, the saved concept is untouched)
    const from = view.name
    const swap = (t: string) => t.split(from).join(nameOverride)
    view.tagline = swap(view.tagline)
    view.pitch = swap(view.pitch)
    view.features = view.features.map(swap)
    view.collaboration = swap(view.collaboration)
    view.name = nameOverride
  }
  const describe = (s: Specimen | null) => (s ? `${s.creature.name}, ${getPersonality(s.creature.personalityCardId).name}, from ${s.product.name}` : 'empty')
  const stageLabel = view ? `Fused creature: ${view.name}. ${view.tagline} Stitched from ${view.parents[0]} and ${view.parents[1]}.` : `Operating table. Slot A: ${describe(a)}. Slot B: ${describe(b)}.`
  const imgOf = (s: Specimen | null) => {
    const src = s && sources[s.product.id]
    return s && src?.status === 'ready' && src.image ? { spec: s, image: src.image } : null
  }
  // stable props for the memoised scene: a beat or camera change must not re-render the creatures
  const hideParents = phase.kind === 'revealed'
  const imgA = useMemo(() => (hideParents ? null : imgOf(a)), [hideParents, a, sources]) // eslint-disable-line react-hooks/exhaustive-deps
  const imgB = useMemo(() => (hideParents ? null : imgOf(b)), [hideParents, b, sources]) // eslint-disable-line react-hooks/exhaustive-deps
  const onTableReady = useCallback(() => setScene((s) => (s === 'loading' ? '3d' : s)), [])
  const onTableError = useCallback(() => setScene('flat'), [])
  const postfx = useMemo(() => ({ bloom: bloomFor(phase.kind === 'revealed' ? 'wake' : beat) }), [beat, phase.kind])

  const camSet = CAMS[phone ? 'phone' : 'desk']
  const sceneNode =
    scene === 'flat' ? (
      <FlatTable a={a} b={b} result={phase.kind === 'revealed' ? result : null} />
    ) : (
      <LabStage
        camera={camSet[cam]}
        parallax={phone || reduced ? 0 : 0.5}
        postfx={postfx}
        postfxRef={postRef}
        fallback={<FlatTable a={a} b={b} result={phase.kind === 'revealed' ? result : null} />}
      >
        <TableScene
          rig={rig}
          slotA={imgA}
          slotB={imgB}
          result={result}
          reduced={reduced}
          midnight={midnight}
          onTableReady={onTableReady}
          onTableError={onTableError}
          onBodyReady={onBodyReady}
        />
      </LabStage>
    )

  const cta = busy ? (
    <div className="flex flex-wrap items-center justify-center gap-2">
      <StickerButton ref={skipRef} variant="secondary" size="md" icon={<FastForward strokeWidth={1.75} />} onClick={skipNow}>
        {COPY.skip}
      </StickerButton>
      {!result && (
        <StickerButton variant="ghost" size="md" icon={<X strokeWidth={1.75} />} onClick={run.cancel}>
          {COPY.cancel}
        </StickerButton>
      )}
    </div>
  ) : phase.kind === 'revealed' ? null : (
    <StickerButton variant="special" size="lg" sound={false} icon={<Sigil name="stitch" size={22} />} disabled={!!reason} disabledReason={reason ?? undefined} onClick={pull} data-stitch-cta="">
      {COPY.cta}
    </StickerButton>
  )

  const lock = busy || phase.kind === 'revealed'
  const wellA = <SlotWell id="A" spec={a} status={stA} disabled={lock} onOpen={() => setPicker('A')} onClear={() => setSlots((s) => clearSlot(s, 'A'))} onDropId={(id) => placeAt(id, 'A')} />
  const wellB = <SlotWell id="B" spec={b} status={stB} disabled={lock} onOpen={() => setPicker('B')} onClear={() => setSlots((s) => clearSlot(s, 'B'))} onDropId={(id) => placeAt(id, 'B')} />
  const swapBtn = a && b && !busy && phase.kind !== 'revealed' && <IconButton label="Swap slots" size="md" variant="secondary" icon={<ArrowLeftRight strokeWidth={1.75} />} onClick={() => setSlots(swapSlots)} />

  // a solid void plate (never translucent over the rail), candy text and a full-size dismiss
  const noticeNode = notice && (
    <div role="note" className="mx-auto flex w-fit max-w-full items-center gap-2 rounded-control border-2 border-candy bg-void py-1 pl-3 pr-1 shadow-hard-sm">
      <p className="font-sans text-small leading-snug text-candy">{notice}</p>
      <IconButton label="Dismiss" size="md" variant="ghost" icon={<X strokeWidth={1.75} />} onClick={() => setNotice(null)} className="shrink-0" />
    </div>
  )

  /* ── the result's actions sit under the stage, above the fold (the specimen keeps the facts) ── */
  const resultActions = view && result && (
    <div className="flex flex-col items-center gap-2" data-stitch-result-actions="">
      <StickerLink to={`/possess/${result.creature.id}`} size="lg" icon={<Sigil name="possess" size={20} />}>
        {COPY.openStudio}
      </StickerLink>
      <div className="flex flex-wrap justify-center gap-2">
        <StickerButton variant="secondary" size="md" icon={<Pencil strokeWidth={1.75} />} onClick={() => setRenameOpen(true)}>
          {COPY.rename}
        </StickerButton>
        <StickerButton variant="secondary" size="md" icon={<RotateCcw strokeWidth={1.75} />} onClick={anotherAndFocus}>
          {COPY.another}
        </StickerButton>
      </div>
    </div>
  )

  /* ── right column ── */
  const failure =
    phase.kind === 'failed' ? (
      <div ref={errorRef} tabIndex={-1} className="outline-none">
        <ErrorState
          {...failureCopy(phase.code)}
          dataSafe={<>{COPY.dataSafe}</>}
          suggestions={['Try again.', 'Pick a different pair.']}
          onRetry={retry}
          retryLabel={COPY.retry}
          code={phase.code}
        />
      </div>
    ) : null
  const right: ReactNode =
    view && result ? (
      <ResultSpecimen
        view={view}
        creatureId={result.creature.id}
        voiceCard={getPersonality(result.creature.personalityCardId).name}
        headingRef={headingRef}
        onRename={() => setRenameOpen(true)}
        onAnother={anotherAndFocus}
        reduced={reduced}
        // phone: the studio link rides the sticky bar; wider: all three actions sit under the stage
        showPrimary={false}
        showActions={phone}
        specimenNo={specimenNo}
      />
    ) : !a && !b && phase.kind !== 'failed' ? (
      <div className="flex flex-col gap-6">
        {/* the matchmaker's pairs replace the single demo-pair shortcut when it has any */}
        <EmptyCase compact={!!suggested} onDemoPair={!suggested && byId.has(DEMO_PAIR[0]) && byId.has(DEMO_PAIR[1]) ? () => setSlots({ A: DEMO_PAIR[0], B: DEMO_PAIR[1] }) : undefined} />
        {suggested}
      </div>
    ) : (
      <div className="flex flex-col gap-6">
        <CaseFile a={a} b={b} />
        {busy && <RunStatus step={phase.step} spiritLabel={run.spiritLabel} />}
        {failure}
        {!busy && phase.kind !== 'failed' && suggested}
      </div>
    )

  const shelf = !ready ? (
    cryptError ? (
      <ErrorState title={COPY.cryptError} whatFailed="The local database did not answer." dataSafe onRetry={retryCrypt} />
    ) : (
      <RitualLoader size="sm" label={COPY.cryptLoading} />
    )
  ) : (
    <SpecimenShelf list={shelfList} status={statusOf} slotOf={slotOf} busy={busy} onTap={tap} onPlace={placeFromShelf} />
  )

  const stage = (
    <section ref={stageRef} aria-labelledby="stitch-h1" className={cn('relative min-w-0', desktop && 'lg:sticky lg:top-(--shell-inset-top)')}>
      <Panel
        variant="inset"
        padding="none"
        {...stageDrop.props}
        data-stitch-phase={beat ?? phase.kind}
        className={cn(
          'relative isolate overflow-hidden transition-[border-color] duration-150',
          phone ? 'h-[56dvh] min-h-[360px]' : desktop ? 'h-[calc(100dvh-var(--shell-inset-top)-var(--shell-inset-bottom)-2.5rem)] min-h-[560px]' : 'h-[60dvh] min-h-[460px]',
          stageDrop.over && 'border-ecto',
        )}
      >
        <div role="img" aria-label={stageLabel} className="absolute inset-0">
          <div aria-hidden className="absolute inset-0">
            {sceneNode}
          </div>
        </div>
        <VisuallyHidden>{stageLabel}</VisuallyHidden>

        {/* the title steps back while the coils and bolts cross its band (charge to sew), then returns for the reveal */}
        <header className={cn('pointer-events-none absolute left-4 top-4 z-10 max-w-[70%] transition-opacity duration-300 md:left-6 md:top-5', beat && beat !== 'lever' && beat !== 'burst' && beat !== 'wake' && 'opacity-25')}>
          <h1 id="stitch-h1" className="font-display text-display leading-[0.95] text-bone [text-shadow:0_2px_18px_color-mix(in_oklab,var(--color-void)_90%,transparent)]">
            {COPY.title}
          </h1>
          {/* the lede is a specimen label taped under the title: paper, not a translucent box over the rail */}
          <p className="paper mt-3 w-fit max-w-[34ch] -rotate-1 rounded-stamp px-2.5 py-1 font-mono text-micro uppercase tracking-label text-void shadow-hard-sm">{COPY.lede}</p>
          {scene === 'flat' && <p className="mt-3 max-w-[40ch] font-mono text-micro uppercase tracking-label text-dust">{COPY.tableUnavailable}</p>}
        </header>

        {scene === 'loading' && (
          <div className="pointer-events-none absolute inset-0 z-10 grid place-items-center">
            <RitualLoader size="sm" label={COPY.tableLoading} />
          </div>
        )}

        {!phone && (
          // DOM order = keyboard order: slot A, swap, slot B, then the lever (shown above the wells)
          <div className="absolute inset-x-3 bottom-3 z-10 flex flex-col-reverse gap-3 md:inset-x-5 md:bottom-5">
            {resultActions || (
              <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2">
                <div className="min-w-0">{wellA}</div>
                <div className="flex w-11 justify-center">{swapBtn}</div>
                <div className="min-w-0">{wellB}</div>
              </div>
            )}
            {noticeNode}
            {cta && <div className="flex justify-center">{cta}</div>}
          </div>
        )}
      </Panel>
      {phone && !view && (
        <div className="mt-3 flex flex-col gap-2">
          <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2">
            {wellA}
            <span className="flex justify-center">{swapBtn || <span className="block w-2" />}</span>
            {wellB}
          </div>
          {noticeNode}
        </div>
      )}
    </section>
  )

  const liveRegion = (
    <VisuallyHidden role="status" aria-live="polite" data-stitch-announce="">
      {announce}
    </VisuallyHidden>
  )

  const overlays = (
    <>
      <SpecimenPicker slot={picker} side={phone ? 'bottom' : 'right'} list={shelfList} status={statusOf} slotOf={slotOf} onPick={(id, slot) => (placeAt(id, slot, 'picker'), setPicker(null))} onClose={() => setPicker(null)} onCloseAutoFocus={handlePickerClosed} />
      {result && (
        <RenameDialog
          open={renameOpen}
          name={nameOverride ?? result.creature.name}
          onClose={() => setRenameOpen(false)}
          onSave={async (name) => {
            const current = useCrypt.getState().getCreature(result.creature.id)?.creature ?? result.creature
            await useCrypt.getState().upsertCreature({ ...current, name })
            setNameOverride(name)
            setAnnounce(`Renamed to ${name}.`)
          }}
        />
      )}
    </>
  )

  if (phone)
    return (
      // overflow-x-clip: the stamp's thunk (scale 1.7) must not widen the phone's layout viewport
      <div className="flex flex-col gap-5 overflow-x-clip px-(--gutter) pb-28 pt-2">
        {liveRegion}
        {stage}
        <Tabs value={tab} onValueChange={setTab}>
          <TabsList aria-label="Operating table panels">
            <TabsTrigger value="case" className="min-h-11">{view ? 'Result' : 'Case file'}</TabsTrigger>
            <TabsTrigger value="shelf" className="min-h-11">Shelf</TabsTrigger>
          </TabsList>
          <TabsContent value="case" className="pt-4">
            {right}
          </TabsContent>
          <TabsContent value="shelf" className="pt-4">
            {shelf}
          </TabsContent>
        </Tabs>
        <div className="fixed inset-x-0 bottom-(--shell-inset-bottom) z-(--z-hud) border-t border-slab bg-void px-(--gutter) py-3">
          {view && result ? (
            <StickerLink to={`/possess/${result.creature.id}`} block icon={<Sigil name="possess" size={20} />}>
              {COPY.openStudio}
            </StickerLink>
          ) : (
            <div className="flex justify-center">{cta}</div>
          )}
        </div>
        {overlays}
      </div>
    )

  return (
    <div className="grid grid-cols-1 gap-6 overflow-x-clip px-(--gutter) pb-10 pt-2 md:grid-cols-2 lg:grid-cols-[minmax(260px,300px)_minmax(0,1fr)_minmax(300px,360px)] lg:items-start">
      {liveRegion}
      {/* DOM order shelf -> table -> case file, so Tab walks the ritual in order; the stage still shows first below lg */}
      <aside aria-label="Specimen shelf" className="min-w-0 lg:col-start-1 lg:row-start-1 lg:sticky lg:top-(--shell-inset-top)">
        <Panel padding="sm" className="p-4">{shelf}</Panel>
      </aside>
      <div className="order-first md:col-span-2 lg:order-none lg:col-span-1 lg:col-start-2 lg:row-start-1">{stage}</div>
      <div className="min-w-0 lg:col-start-3 lg:row-start-1">{right}</div>
      {overlays}
    </div>
  )
}

/* ───────────── no WebGL / no table: the same flow on a flat stage ───────────── */

function FlatTable({ a, b, result }: { a: Specimen | null; b: Specimen | null; result: FusionResult | null }) {
  // effect-owned object URL (a useMemo URL would be revoked by StrictMode's double effect)
  const [url, setUrl] = useState<string | null>(null)
  useEffect(() => {
    if (!result) return setUrl(null)
    const u = URL.createObjectURL(result.cutoutBlob)
    setUrl(u)
    return () => URL.revokeObjectURL(u)
  }, [result])
  return (
    <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_50%_70%,color-mix(in_oklab,var(--color-violet)_14%,transparent),transparent_60%)]">
      <div aria-hidden className="absolute inset-x-[8%] bottom-[26%] h-3 rounded-pill bg-slab" />
      {url ? (
        <img src={url} alt="" className="absolute bottom-[27%] left-1/2 h-[46%] -translate-x-1/2 object-contain motion-safe:animate-[fade-in_0.4s_ease-out]" />
      ) : (
        <div className="absolute inset-x-[10%] bottom-[27%] grid h-[42%] grid-cols-2 gap-[12%]">
          {[a, b].map((s, i) => (
            <div key={i} className="flex items-end justify-center">
              {s ? <CreatureThumb creature={s.creature} product={s.product} className="h-full w-full" /> : <div className="h-1/2 w-2/3 rounded-card border-2 border-dashed border-rune" />}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
