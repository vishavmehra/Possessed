import { describe, expect, it } from 'vitest'
import { createExorcismSequence, createStitchSequence, createSummonSequence } from './sequences'

const fx = () => ({ progress: 0, intensity: 1 })
const post = () => ({ glitch: 0 })

/** step a paused timeline through time, recording when the glitch handle is mid-pulse */
function pulses(tl: gsap.core.Timeline, p: { glitch: number }) {
  const starts: number[] = []
  let on = false
  for (let t = 0; t <= tl.duration() + 1e-9; t += 1 / 120) {
    tl.seek(t, false)
    const live = p.glitch > 0 && p.glitch < 1
    if (live && !on) starts.push(t)
    on = live
  }
  return starts
}

const labelsInOrder = (tl: gsap.core.Timeline, names: string[]) => {
  const times = names.map((n) => tl.labels[n])
  times.forEach((t) => expect(t).toBeTypeOf('number'))
  for (let i = 1; i < times.length; i++) expect(times[i]).toBeGreaterThanOrEqual(times[i - 1])
}

describe('ritual sequences', () => {
  it('summon drives every handle to its end state, one glitch pulse', () => {
    const h = { circle: fx(), smoke: fx(), puff: fx(), ecto: fx(), bolt: fx(), post: post() }
    const tl = createSummonSequence(h)
    expect(tl.paused()).toBe(true)
    labelsInOrder(tl, ['ignite', 'smoke', 'seal', 'liftoff', 'strike'])
    expect(pulses(tl, h.post)).toHaveLength(1)
    tl.progress(1)
    for (const k of ['circle', 'smoke', 'puff', 'ecto', 'bolt'] as const) expect(h[k].progress).toBe(1)
    expect(createSummonSequence(h, { calm: true }).duration()).toBeLessThan(tl.duration())
  })

  it('stitch: arc charges then releases, glitch pulses ≥ 0.4 s apart, seam ends sewn', () => {
    const h = { arc: fx(), bolts: [fx(), fx()], seam: fx(), puff: fx(), ecto: fx(), post: post() }
    for (const calm of [false, true]) {
      const tl = createStitchSequence(h, { calm })
      labelsInOrder(tl, ['charge', 'strike', 'sew', 'reveal'])
      const starts = pulses(tl, h.post)
      expect(starts).toHaveLength(2)
      expect(starts[1] - starts[0]).toBeGreaterThanOrEqual(0.4)
      tl.progress(1)
      expect([h.seam.progress, h.bolts[0].progress, h.bolts[1].progress, h.arc.progress]).toEqual([1, 1, 1, 0])
    }
  })

  it('exorcism: salt holds at 0.85 through the plea, then seals and dissolves; reverse restores', () => {
    const h = { salt: fx(), dissolve: fx(), ecto: fx(), post: post() }
    const tl = createExorcismSequence(h, { plea: 2 })
    labelsInOrder(tl, ['salt', 'plea', 'seal', 'vaporise', 'gone'])
    tl.seek((tl.labels.plea + tl.labels.seal) / 2, false)
    expect(h.salt.progress).toBeCloseTo(0.85)
    expect(h.dissolve.progress).toBe(0)
    tl.progress(1)
    expect([h.salt.progress, h.dissolve.progress, h.ecto.progress]).toEqual([1, 1, 1])
    tl.progress(0)
    expect([h.salt.progress, h.dissolve.progress]).toEqual([0, 0])
  })

  it('missing handles are skipped without throwing', () => {
    expect(() => createSummonSequence({}).progress(1)).not.toThrow()
    expect(() => createStitchSequence({ bolts: [null] }).progress(1)).not.toThrow()
    expect(() => createExorcismSequence({ salt: null }).progress(1)).not.toThrow()
  })
})
