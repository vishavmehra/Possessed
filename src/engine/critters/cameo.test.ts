import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { advanceCameo, CAMEO_KINDS, createCameo, createScheduler, endCameo, stepCameo, tickScheduler, type Cameo, type CameoKind, type Stage } from './cameo'
import { CENTIPEDE, GECKO, ROACH } from './species'

const W = 1100
const H = 700

function stage(oy = 0): Stage {
  return {
    ox: 0,
    oy,
    width: W,
    height: H,
    anchors: [
      { x: 80, y: oy + 90, w: 420, h: 150, id: 1 },
      { x: 640, y: oy + 460, w: 300, h: 160, id: 2 },
    ],
    avoid: [{ x: 120, y: oy + 300, w: 260, h: 70, id: 3 }],
    pointer: { x: 0, y: 0, has: false, poke: false },
  }
}

type Ev = { at: number; kind: 'move' | 'poke' | 'leave' | 'flick'; x: number; y: number }
const script = fc.array(
  fc.record({
    at: fc.integer({ min: 0, max: 2399 }),
    kind: fc.constantFrom<Ev['kind']>('move', 'move', 'flick', 'poke', 'leave'),
    x: fc.double({ min: -50, max: W + 50, noNaN: true }),
    y: fc.double({ min: -50, max: H + 50, noNaN: true }),
  }),
  { maxLength: 40 },
)

function check(ok: boolean, msg: string) {
  if (!ok) throw new Error(msg)
}

/** Drive a cameo through a pointer script, calling `each` after every fixed step. */
function run(c: Cameo, s: Stage, evs: Ev[], steps: number, each: (c: Cameo) => void) {
  const sorted = [...evs].sort((a, b) => a.at - b.at)
  let k = 0
  for (let i = 0; i < steps && c.mode !== 'gone'; i++) {
    s.pointer.poke = false
    while (k < sorted.length && sorted[k].at === i) {
      const e = sorted[k++]
      if (e.kind === 'leave') s.pointer.has = false
      else {
        // a flick: the pointer jumps 60 px in one step right next to the critter
        const at = c.chain ? { x: c.chain.x[0], y: c.chain.y[0] } : { x: c.walker!.body.x, y: c.walker!.body.y }
        Object.assign(s.pointer, e.kind === 'flick' ? { x: at.x + 60, y: at.y + 20, has: true } : { x: e.x, y: e.y, has: true, poke: e.kind === 'poke' })
      }
    }
    stepCameo(c, s)
    each(c)
  }
}

/** Invariants for a legged walker body (roach: tripod, gecko: diagonal pairs). */
function walkerChecker() {
  let prev: { x: number; y: number; planted: boolean }[] | null = null
  return (c: Cameo) => {
    const wk = c.walker!
    const b = wk.body
    const at = `${c.kind} t=${c.time.toFixed(3)} mode=${c.mode}`
    for (const v of [b.x, b.y, b.vx, b.vy, b.heading, b.z]) check(Number.isFinite(v), `body not finite ${at}`)
    const hipZ = wk.species.gait.bodyHeight * wk.u * b.z
    for (const l of wk.legs) {
      for (const v of [l.fx, l.fy, l.kx, l.ky, l.ex, l.ey, l.lift]) check(Number.isFinite(v), `leg not finite ${at}`)
      const { kx: ks, ky: kz, ex: es, ey: ez } = l.ik
      check(Math.abs(Math.hypot(ks, kz - hipZ) - l.upper) < 1e-6 * l.upper, `femur length ${at}`)
      check(Math.abs(Math.hypot(es - ks, ez - kz) - l.lower) < 1e-6 * l.lower, `tibia length ${at}`)
      check(Math.hypot(es, ez - hipZ) <= l.upper + l.lower, `reach exceeded ${at}`)
    }
    if (!wk.landing) {
      const up = [false, false]
      for (const l of wk.legs) if (l.swinging) up[l.group] = true
      check(!(up[0] && up[1]), `both gait groups in the air ${at}`)
    }
    if (prev) {
      for (let i = 0; i < wk.legs.length; i++) {
        const l = wk.legs[i]
        if (prev[i].planted && l.planted) check(l.fx === prev[i].x && l.fy === prev[i].y, `planted foot ${i} slid ${at}`)
      }
    }
    prev = wk.legs.map((l) => ({ x: l.fx, y: l.fy, planted: l.planted }))
    for (let i = 0; i < c.tailX.length; i++) check(Number.isFinite(c.tailX[i]) && Number.isFinite(c.tailY[i]), `tail not finite ${at}`)
  }
}

function chainChecker() {
  let prev: { x: number; y: number; planted: boolean }[] | null = null
  return (c: Cameo) => {
    const ch = c.chain!
    const at = `centipede t=${c.time.toFixed(3)} mode=${c.mode}`
    for (let i = 0; i < ch.x.length; i++) {
      check(Number.isFinite(ch.x[i]) && Number.isFinite(ch.y[i]) && Number.isFinite(ch.a[i]), `plate not finite ${at}`)
      // follow-the-leader: every plate exactly one gap behind the one in front
      if (i > 0) check(Math.abs(Math.hypot(ch.x[i] - ch.x[i - 1], ch.y[i] - ch.y[i - 1]) - ch.gap) < 1e-6 * ch.gap, `segment spacing out of bounds ${at}`)
    }
    for (const l of ch.legs) {
      for (const v of [l.fx, l.fy, l.kx, l.ky, l.ex, l.ey, l.lift]) check(Number.isFinite(v), `leg not finite ${at}`)
      const { kx: ks, ky: kz, ex: es, ey: ez } = l.ik
      check(Math.abs(Math.hypot(ks, kz - ch.hipZ) - ch.upper) < 1e-6 * ch.upper, `femur length ${at}`)
      check(Math.hypot(es, ez - ch.hipZ) <= ch.upper + ch.lower, `reach exceeded ${at}`)
    }
    if (prev) {
      for (let i = 0; i < ch.legs.length; i++) {
        const l = ch.legs[i]
        if (prev[i].planted && l.planted) check(l.fx === prev[i].x && l.fy === prev[i].y, `planted foot ${i} slid ${at}`)
      }
    }
    prev = ch.legs.map((l) => ({ x: l.fx, y: l.fy, planted: l.planted }))
  }
}

const seed = fc.integer({ min: 0, max: 2 ** 31 - 1 })
const scale = fc.double({ min: 0.6, max: 2.6, noNaN: true })

describe('cameo gaits', () => {
  for (const kind of ['roach', 'gecko'] as const) {
    it(`${kind}: never NaN, never past reach, planted feet never slide, ${kind === 'roach' ? 'tripods' : 'diagonal pairs'} alternate`, () => {
      fc.assert(
        fc.property(seed, script, scale, fc.boolean(), (sd, evs, sc, roam) => {
          const s = stage()
          run(createCameo(kind, s, { seed: sd, scale: sc, roam }), s, evs, 2400, walkerChecker())
        }),
        { numRuns: 14 },
      )
    })
  }

  it('centipede: never NaN, never past reach, planted feet never slide, plates keep their spacing', () => {
    fc.assert(
      fc.property(seed, script, scale, fc.boolean(), (sd, evs, sc, roam) => {
        const s = stage()
        run(createCameo('centipede', s, { seed: sd, scale: sc, roam }), s, evs, 2400, chainChecker())
      }),
      { numRuns: 14 },
    )
  })

  it('species are wired to the gaits they claim', () => {
    // roach tripod: R1 L2 R3 | L1 R2 L3 (legPair lists right then left)
    expect(ROACH.legs.map((l) => l.group)).toEqual([0, 1, 1, 0, 0, 1])
    // gecko trot: RF + LH | LF + RH
    expect(GECKO.legs.map((l) => l.group)).toEqual([0, 1, 1, 0])
    expect(CENTIPEDE.segments).toBeGreaterThan(10)
  })

  it('actually travels: each species crosses the window and leaves (or slips under an element)', () => {
    for (const kind of CAMEO_KINDS) {
      for (const sd of [1, 2, 3]) {
        const s = stage()
        const c = createCameo(kind, s, { seed: sd, scale: 1.4 })
        let moved = 0
        let px = c.chain ? c.chain.x[0] : c.walker!.body.x
        let py = c.chain ? c.chain.y[0] : c.walker!.body.y
        for (let i = 0; i < 240 * 40 && c.mode !== 'gone'; i++) {
          advanceCameo(c, s, 1 / 240)
          const x = c.chain ? c.chain.x[0] : c.walker!.body.x
          const y = c.chain ? c.chain.y[0] : c.walker!.body.y
          moved += Math.hypot(x - px, y - py)
          px = x
          py = y
        }
        expect(c.mode, `${kind} seed ${sd}`).toBe('gone')
        expect(moved, `${kind} seed ${sd}`).toBeGreaterThan(300)
      }
    }
  })
})

describe('cameo scheduler', () => {
  type Tick = { dt: number; midnight: boolean; entered: boolean; end: boolean }
  const ticks = fc.array(
    fc.record({ dt: fc.double({ min: 0, max: 3, noNaN: true }), midnight: fc.boolean(), entered: fc.boolean(), end: fc.boolean() }),
    { maxLength: 400 },
  )

  it('never shows more than one cameo at a time, and none with reduced motion', () => {
    fc.assert(
      fc.property(seed, ticks, fc.boolean(), (sd, ts: Tick[], reduced) => {
        const s = createScheduler(sd)
        let onStage = 0
        for (const t of ts) {
          const k = tickScheduler(s, t.dt, { midnight: t.midnight, reduced, entered: t.entered })
          if (k) {
            expect(CAMEO_KINDS).toContain(k)
            onStage++
          }
          expect(onStage).toBeLessThanOrEqual(1)
          if (reduced) expect(k).toBeNull()
          if (t.end && onStage) {
            endCameo(s, t.midnight)
            onStage--
          }
        }
      }),
      { numRuns: 400 },
    )
  })

  it('brings cameos more often in Midnight Mode, and never the same species twice in a row', () => {
    const visits = (midnight: boolean) => {
      const s = createScheduler(11)
      const kinds: CameoKind[] = []
      let left = 0
      for (let t = 0; t < 600; t += 0.25) {
        if (left > 0) {
          left -= 0.25
          if (left <= 0) endCameo(s, midnight)
          tickScheduler(s, 0.25, { midnight, reduced: false })
          continue
        }
        const k = tickScheduler(s, 0.25, { midnight, reduced: false })
        if (k) {
          kinds.push(k)
          left = 12 // each visit lasts a while
        }
      }
      return kinds
    }
    const normal = visits(false)
    const midnight = visits(true)
    expect(normal.length).toBeGreaterThan(20) // a visitor at least every ~30 s
    expect(midnight.length).toBeGreaterThan(normal.length * 1.25)
    for (const ks of [normal, midnight]) for (let i = 1; i < ks.length; i++) expect(ks[i]).not.toBe(ks[i - 1])
  })
})
