import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import gsap from 'gsap'
import type { FxHandle } from '@/components/fx3d'
import { BEATS, type Beat } from './model'
import { GLOW_REST, LAMP_ON, LAMP_REST, bloomFor, buildPost, buildPre, createRig, glowFor, restTable, type CamPose, type Cues, type Rig } from './timeline'

const handle = (): FxHandle => ({ progress: 0 }) as FxHandle

/** a rig with every FX handle present (node: no three.js objects, the timeline skips the missing meshes) */
function fakeRig(): Rig {
  const rig = createRig()
  rig.fx = {
    ...rig.fx,
    arc: handle(),
    boltA: handle(),
    boltB: handle(),
    seam: handle(),
    puff: handle(),
    ecto: handle(),
    coilA: handle(),
    coilB: handle(),
    rods: [handle(), handle(), handle()],
  }
  rig.body.stitchCount = 12
  return rig
}

function cues(log: Beat[]): Cues {
  return { beat: (b) => log.push(b), sound: () => undefined, camera: () => undefined, gate: () => undefined, wake: () => undefined }
}

/** pre + post on one master, the way the page builds it (gate label between them) */
function master(rig: Rig, log: Beat[], calm: boolean) {
  const m = gsap.timeline({ paused: true })
  m.add(buildPre(rig, cues(log), { calm }), 0)
  m.addLabel('gate')
  const post = buildPost(rig, cues(log), { calm })
  m.add(post, 'gate')
  return { m, post }
}

describe('stitch master timeline', () => {
  it.each([false, true])('plays every beat once, in order (calm=%s)', (calm) => {
    const log: Beat[] = []
    const { m } = master(fakeRig(), log, calm)
    m.progress(1)
    expect(log).toEqual([...BEATS])
  })

  it('stays within the 13 s budget without the hold, calm is shorter', () => {
    const full = master(fakeRig(), [], false).m.duration()
    const calm = master(fakeRig(), [], true).m.duration()
    expect(full).toBeLessThanOrEqual(13)
    expect(calm).toBeLessThan(full)
  })

  it('charges the machinery, strikes the rods at the merge (full motion only) and ends sewn', () => {
    const rig = fakeRig()
    const { m } = master(rig, [], false)
    let peakCharge = 0
    let rodPeak = 0
    let coilPeak = 0
    for (let t = 0; t <= m.duration(); t += 0.05) {
      m.seek(t, true)
      peakCharge = Math.max(peakCharge, rig.machine.charge)
      rodPeak = Math.max(rodPeak, ...rig.fx.rods.map((h) => h?.progress ?? 0))
      coilPeak = Math.max(coilPeak, rig.fx.coilA?.progress ?? 0, rig.fx.coilB?.progress ?? 0)
    }
    m.progress(1)
    expect(peakCharge).toBeCloseTo(1, 1)
    expect(coilPeak).toBeGreaterThan(0.9)
    expect(rodPeak).toBeGreaterThan(0.9)
    expect(rig.fx.seam?.progress).toBe(1)
    expect(rig.fx.coilA?.progress).toBe(0)
    expect(rig.machine.charge).toBeLessThan(0.3)

    const calm = fakeRig()
    const c = master(calm, [], true).m
    for (let t = 0; t <= c.duration(); t += 0.05) {
      c.seek(t, true)
      for (const h of calm.fx.rods) expect(h?.progress).toBe(0)
    }
  })

  it('seek is idempotent (Skip lands on the same state from anywhere)', () => {
    const snap = (r: Rig) => JSON.stringify({ fx: Object.fromEntries(Object.entries(r.fx).map(([k, v]) => [k, Array.isArray(v) ? v.map((h) => h?.progress) : v && 'progress' in v ? v.progress : null])), m: r.machine.charge, a: r.body.awake })
    const rig = fakeRig()
    const { m, post } = master(rig, [], false)
    const burst = (m.labels.gate ?? 0) + (post.labels.preburst ?? 0)
    m.seek(burst, true)
    const direct = snap(rig)
    m.seek(1.0, true)
    m.seek(m.duration(), true)
    m.seek(burst, true)
    expect(snap(rig)).toBe(direct)
  })

  it('restTable parks every effect and the machinery at zero', () => {
    const rig = fakeRig()
    master(rig, [], false).m.progress(0.6)
    restTable(rig)
    for (const h of [rig.fx.arc, rig.fx.boltA, rig.fx.boltB, rig.fx.seam, rig.fx.puff, rig.fx.ecto, rig.fx.coilA, rig.fx.coilB, ...rig.fx.rods]) expect(h?.progress).toBe(0)
    expect(rig.machine.charge).toBe(0)
    expect(rig.lever.t).toBe(0)
  })
})

describe('stitch glow, bloom and camera (glow = live energy only)', () => {
  it('glowFor idles low, reaches full at full charge and stays in range for any input', () => {
    expect(glowFor(0)).toBe(GLOW_REST)
    expect(glowFor(1)).toBe(1)
    fc.assert(
      fc.property(fc.double({ noNaN: false }), (c) => {
        const g = glowFor(c)
        return g >= GLOW_REST && g <= 1
      }),
    )
    fc.assert(fc.property(fc.double({ min: 0, max: 1, noNaN: true }), fc.double({ min: 0, max: 1, noNaN: true }), (x, y) => (x <= y ? glowFor(x) <= glowFor(y) : glowFor(x) >= glowFor(y))))
  })

  it('bloom is quiet at idle and after the wake, full only while lightning and the burst are live', () => {
    const live = (['strike', 'merge', 'sew', 'burst'] as const).map(bloomFor)
    for (const b of live) expect(b).toBe(0.85)
    expect(bloomFor(null)).toBeLessThan(0.5)
    expect(bloomFor('wake')).toBeLessThan(0.85)
    for (const b of BEATS) expect(bloomFor(null)).toBeLessThanOrEqual(bloomFor(b))
  })

  it('the full cinematic ends on the hero framing; calm never moves the camera', () => {
    for (const calm of [false, true]) {
      const poses: CamPose[] = []
      const m = gsap.timeline({ paused: true })
      const c: Cues = { ...cues([]), camera: (p) => poses.push(p) }
      m.add(buildPre(fakeRig(), c, { calm }), 0)
      m.addLabel('gate')
      m.add(buildPost(fakeRig(), c, { calm }), 'gate')
      m.progress(1)
      if (calm) expect(poses).toEqual([])
      else expect(poses.at(-1)).toBe('hero')
    }
  })

  it('restTable lights the lamp as a low candle, never dark and never live', () => {
    const rig = fakeRig()
    rig.lampLight = { intensity: LAMP_ON }
    restTable(rig)
    expect(rig.lampLight.intensity).toBe(LAMP_REST)
    expect(LAMP_REST).toBeGreaterThan(0)
    expect(LAMP_REST).toBeLessThan(LAMP_ON)
  })
})
