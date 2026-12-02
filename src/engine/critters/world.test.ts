import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { SPIDER } from './species'
import { clearPointer, createWorld, pokePointer, poseStill, setAnchors, setAvoid, setPointer, setView, stepWorld, type World } from './world'

const W = 900
const H = 600
const ANCHORS = [
  { x: 60, y: 80, w: 380, h: 120 },
  { x: 600, y: 470, w: 220, h: 60 },
  { x: 80, y: 430, w: 200, h: 110 },
]

type Ev = { at: number; kind: 'move' | 'poke' | 'leave'; x: number; y: number }
const script = fc.array(
  fc.record({
    at: fc.integer({ min: 0, max: 2399 }),
    kind: fc.constantFrom<'move' | 'poke' | 'leave'>('move', 'move', 'move', 'poke', 'leave'),
    x: fc.double({ min: -50, max: W + 50, noNaN: true }),
    y: fc.double({ min: -50, max: H + 50, noNaN: true }),
  }),
  { maxLength: 60 },
)

function run(seed: number, evs: Ev[], steps: number, opts: { scale?: number; maxThreads?: number; onStep?: (w: World) => void } = {}) {
  const w = createWorld({ species: SPIDER, width: W, height: H, seed, scale: opts.scale ?? 1.4, maxThreads: opts.maxThreads ?? 60, maxWebs: 2 })
  setAnchors(w, ANCHORS)
  const sorted = [...evs].sort((a, b) => a.at - b.at)
  let k = 0
  for (let i = 0; i < steps; i++) {
    while (k < sorted.length && sorted[k].at === i) {
      const e = sorted[k++]
      if (e.kind === 'move') setPointer(w, e.x, e.y)
      else if (e.kind === 'poke') pokePointer(w, e.x, e.y)
      else clearPointer(w)
    }
    stepWorld(w)
    opts.onStep?.(w)
  }
  return w
}

function check(ok: boolean, msg: string) {
  if (!ok) throw new Error(msg)
}

const snapshot = (w: World) =>
  JSON.stringify({
    t: w.time,
    mode: w.mode,
    b: w.walker.body,
    feet: w.walker.legs.map((l) => [l.fx, l.fy, l.planted, l.t]),
    th: w.silk.threads.map((t) => [t.ax, t.ay, t.bx, t.by, t.slack, t.sway]),
    webs: w.silk.webs.map((x) => [x.cx, x.cy, x.progress, Array.from(x.radials)]),
  })

describe('critter world', () => {
  it('keeps every invariant while she rappels, follows, wanders, flinches and spins', () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 2 ** 31 - 1 }), script, fc.double({ min: 0.6, max: 2.4, noNaN: true }), fc.integer({ min: 5, max: 80 }), (seed, evs, scale, cap) => {
        let prev: { x: number; y: number; planted: boolean }[] | null = null
        run(seed, evs, 2400, {
          scale,
          maxThreads: cap,
          onStep: (w) => {
            // plain checks (expect() per step is too slow for 2400 steps × 8 legs)
            const legs = w.walker.legs
            const b = w.walker.body
            const at = `t=${w.time.toFixed(3)} mode=${w.mode}`
            for (const v of [b.x, b.y, b.vx, b.vy, b.heading, b.z, b.sway, b.leanX, b.leanY]) check(Number.isFinite(v), `body not finite ${at}`)
            const hipZ = SPIDER.gait.bodyHeight * w.walker.u * b.z
            for (const l of legs) {
              for (const v of [l.fx, l.fy, l.hx, l.hy, l.kx, l.ky, l.kz, l.ex, l.ey, l.lift]) check(Number.isFinite(v), `leg not finite ${at}`)
              // in the leg plane (s along the ground, z up): bones keep their length, the leg never reaches past upper + lower
              const { kx: ks, ky: kz, ex: es, ey: ez } = l.ik
              check(Math.abs(Math.hypot(ks, kz - hipZ) - l.upper) < 1e-6 * l.upper, `femur length ${at}`)
              check(Math.abs(Math.hypot(es - ks, ez - kz) - l.lower) < 1e-6 * l.lower, `tibia length ${at}`)
              check(Math.hypot(es, ez - hipZ) <= l.upper + l.lower, `reach exceeded ${at}`)
            }
            // alternating gait: both groups are never in the air together (except unfurling after a landing)
            if (!w.walker.landing) {
              const up = [false, false]
              for (const l of legs) if (l.swinging) up[l.group] = true
              check(!(up[0] && up[1]), `both gait groups swinging ${at}`)
            }
            // a planted foot stays exactly where it was planted while its group is in stance
            if (prev) {
              for (let i = 0; i < legs.length; i++) {
                const l = legs[i]
                if (prev[i].planted && l.planted) check(l.fx === prev[i].x && l.fy === prev[i].y, `planted foot ${i} slid ${at}`)
              }
            }
            prev = legs.map((l) => ({ x: l.fx, y: l.fy, planted: l.planted }))
            // bounded silk
            check(w.silk.threads.length <= cap, `threads ${w.silk.threads.length} > cap ${cap}`)
            check(w.silk.webs.length <= 2, `webs over cap`)
            if (w.mode !== 'rappel') check(b.x >= 0 && b.x <= W && b.y >= 0 && b.y <= H, `body left the stage ${at}`)
          },
        })
      }),
      { numRuns: 16 },
    )
  })

  it('is deterministic for a seed and an input script', () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 2 ** 31 - 1 }), script, (seed, evs) => {
        expect(snapshot(run(seed, evs, 1800))).toBe(snapshot(run(seed, evs, 1800)))
      }),
      { numRuns: 8 },
    )
  })

  it('actually walks, lays silk and spins a web when the pointer leads her and then rests', () => {
    const evs: Ev[] = []
    const path = [
      [700, 150],
      [200, 300],
      [650, 400],
      [300, 520],
    ]
    path.forEach(([x, y], i) => {
      for (let s = 0; s < 120; s++) evs.push({ at: 600 + i * 480 + s, kind: 'move', x: x + s * 0.5, y })
    })
    let maxSpeed = 0
    let spun = false
    const w = run(3, evs, 240 * 14, {
      onStep: (w) => {
        maxSpeed = Math.max(maxSpeed, Math.hypot(w.walker.body.vx, w.walker.body.vy))
        spun ||= w.mode === 'spin'
      },
    })
    expect(maxSpeed).toBeGreaterThan(150)
    expect(w.silk.threads.length).toBeGreaterThan(3)
    expect(spun).toBe(true)
  })

  it('rears up her front legs when the cursor hovers over her, and plants them again when it leaves', () => {
    const w = createWorld({ species: SPIDER, width: W, height: H, seed: 9, scale: 1.4, intro: false })
    for (let i = 0; i < 240; i++) stepWorld(w)
    const b = w.walker.body
    const hx = b.x + Math.cos(b.heading) * 0.6 * w.walker.u
    const hy = b.y + Math.sin(b.heading) * 0.6 * w.walker.u
    let raised = 0
    for (let i = 0; i < 240; i++) {
      setPointer(w, hx + Math.sin(i / 30), hy)
      stepWorld(w)
      raised = Math.max(raised, w.walker.legs.filter((l) => l.raised).length)
    }
    expect(raised).toBe(2)
    clearPointer(w)
    for (let i = 0; i < 480; i++) stepWorld(w)
    expect(w.walker.legs.some((l) => l.raised)).toBe(false)
  })

  it('poses a finite reduced-motion still with finished webs', () => {
    const w = createWorld({ species: SPIDER, width: W, height: H, seed: 5, scale: 1.5, intro: false })
    setAnchors(w, ANCHORS)
    poseStill(w)
    expect(w.silk.webs.length).toBe(2)
    expect(w.silk.webs.every((x) => x.progress === 1 && !x.building)).toBe(true)
    expect(w.walker.legs.every((l) => l.planted && Number.isFinite(l.kx))).toBe(true)
  })
})

describe('critter world, viewport mode (the spider that roams the whole window)', () => {
  const VW = 1440
  const VH = 900
  // a long page: anchors and keep-out boxes in every section
  const PAGE_ANCHORS = Array.from({ length: 12 }, (_, i) => ({ x: 120 + (i % 3) * 420, y: 140 + i * 520, w: 340, h: 90, id: i + 1 }))
  const PAGE_AVOID = Array.from({ length: 6 }, (_, i) => ({ x: 160, y: 300 + i * 1000, w: 520, h: 110, id: 100 + i }))
  type Scroll = { at: number; to: number; drop: number }
  const scrolls = fc.array(fc.record({ at: fc.integer({ min: 0, max: 3600 }), to: fc.integer({ min: 0, max: 5400 }), drop: fc.integer({ min: 0, max: 4095 }) }), { maxLength: 30 })

  it('follows the view down and up the page, keeps silk bounded and only on live elements, never parks on copy', () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 2 ** 31 - 1 }), scrolls, fc.integer({ min: 5, max: 140 }), (seed, evs: Scroll[], cap) => {
        const w = createWorld({ species: SPIDER, width: VW, height: VH, seed, scale: 1.6, maxThreads: cap, viewport: true })
        let anchors = PAGE_ANCHORS
        setAnchors(w, anchors)
        setAvoid(w, PAGE_AVOID)
        const sorted = [...evs].sort((a, b) => a.at - b.at)
        let k = 0
        let parked = 0
        const total = 240 * 24
        for (let i = 0; i < total; i++) {
          while (k < sorted.length && sorted[k].at === i) {
            const e = sorted[k++]
            setView(w, 0, e.to, VW, VH)
            // lazy sections come and go: some anchor elements vanish
            anchors = PAGE_ANCHORS.filter((a) => !((e.drop >> (a.id - 1)) & 1) || a.id < 3)
            setAnchors(w, anchors)
          }
          stepWorld(w)
          const b = w.walker.body
          const at = `t=${w.time.toFixed(2)} mode=${w.mode}`
          check(Number.isFinite(b.x) && Number.isFinite(b.y), `body not finite ${at}`)
          check(b.x >= w.ox && b.x <= w.ox + w.width, `left the window sideways ${at}`)
          check(w.silk.threads.length <= cap, `threads over cap ${at}`)
          const live = new Set(anchors.map((a) => a.id))
          for (const t of w.silk.threads) check((t.ra === -1 || live.has(t.ra)) && (t.rb === -1 || live.has(t.rb)), `thread on a removed element ${at}`)
          // never sits on a keep-out box for long
          const onCopy = PAGE_AVOID.some((r) => b.x > r.x && b.x < r.x + r.w && b.y > r.y && b.y < r.y + r.h)
          parked = onCopy && (w.mode === 'rest' || w.mode === 'spin') ? parked + 1 : 0
          check(parked < 240 * 1.2, `parked on copy ${at}`)
        }
        // the scrolling stopped at least 9 s ago: she is back in the view
        const b = w.walker.body
        const u = w.walker.u
        expect(b.y).toBeGreaterThanOrEqual(w.oy - 0.25 * u)
        expect(b.y).toBeLessThanOrEqual(w.oy + w.height + 0.25 * u)
      }),
      { numRuns: 12 },
    )
  })

  it('rappels down on a thread from where she was when the visitor jumps far down the page', () => {
    const w = createWorld({ species: SPIDER, width: VW, height: VH, seed: 4, scale: 1.6, viewport: true, intro: false })
    setAnchors(w, PAGE_ANCHORS)
    setAvoid(w, PAGE_AVOID)
    for (let i = 0; i < 240; i++) stepWorld(w)
    const was = w.walker.body.y
    setView(w, 0, 3000, VW, VH)
    stepWorld(w)
    expect(w.mode).toBe('rappel')
    const top = w.rappel!.topY
    expect(top).toBeCloseTo(Math.max(was, 3000 - 1.5 * VH), 0)
    for (let i = 0; i < 240 * 3; i++) stepWorld(w)
    expect(w.mode).not.toBe('rappel')
    expect(w.walker.body.y).toBeGreaterThan(3000)
    expect(w.walker.body.y).toBeLessThan(3000 + VH)
    // the drop line hangs from where she was
    expect(w.silk.threads.some((t) => Math.abs(t.ay - top) < 1 && t.by > 3000)).toBe(true)
  })

  it('poses the reduced-motion still off every keep-out box', () => {
    const w = createWorld({ species: SPIDER, width: VW, height: VH, seed: 5, scale: 1.6, viewport: true, intro: false })
    const hero = [
      { x: 60, y: 160, w: 760, h: 300, id: 1 },
      { x: 60, y: 520, w: 320, h: 64, id: 2 },
    ]
    setAnchors(w, hero)
    setAvoid(w, [{ x: 900, y: 200, w: 380, h: 560, id: 9 }])
    poseStill(w)
    const b = w.walker.body
    for (const r of [...hero, { x: 900, y: 200, w: 380, h: 560 }]) expect(b.x > r.x && b.x < r.x + r.w && b.y > r.y && b.y < r.y + r.h).toBe(false)
    expect(w.silk.webs.length).toBe(2)
  })
})
