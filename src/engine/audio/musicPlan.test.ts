import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { MAX_BED_SECONDS, MIN_BED_SECONDS, MOODS, MUSIC_MOODS, degreeToMidi, midiToFreq, planMusic, type MusicMood, type MusicTrack } from './musicPlan'

const moods = fc.constantFrom(...MUSIC_MOODS)
const seeds = fc.integer({ min: 0, max: 0x7fffffff })
const PITCHED: MusicTrack[] = ['bass', 'pad', 'lead', 'arp']
const near = (x: number, eps = 1e-6) => Math.abs(x - Math.round(x)) < eps

describe('music theory helpers', () => {
  it('midiToFreq: A4 = 440, octave doubles', () => {
    expect(midiToFreq(69)).toBeCloseTo(440, 9)
    expect(midiToFreq(81) / midiToFreq(69)).toBeCloseTo(2, 9)
  })
  it('degreeToMidi walks a 7-note scale across octaves, including negatives', () => {
    const minor = [0, 2, 3, 5, 7, 8, 10]
    expect(degreeToMidi(50, minor, 0)).toBe(50)
    expect(degreeToMidi(50, minor, 7)).toBe(62)
    expect(degreeToMidi(50, minor, -7)).toBe(38)
    expect(degreeToMidi(50, minor, -1)).toBe(48)
    fc.assert(fc.property(fc.integer({ min: -30, max: 30 }), (d) => degreeToMidi(50, minor, d + 7) === degreeToMidi(50, minor, d) + 12))
  })
})

describe('planMusic: determinism', () => {
  it('property: same (mood, seed, duration) gives an identical plan', () => {
    fc.assert(
      fc.property(moods, seeds, fc.double({ min: 1, max: 45, noNaN: true }), (m, s, d) => {
        expect(planMusic(m, s, d)).toEqual(planMusic(m, s, d))
      }),
      { numRuns: 60 },
    )
  })

  it('different seeds give different scores (melody / tempo / key / chords vary)', () => {
    for (const m of MUSIC_MOODS) {
      const sigs = new Set<string>()
      for (let s = 1; s <= 8; s++) {
        const p = planMusic(m, s, 24)
        sigs.add(JSON.stringify([p.bpm, p.rootMidi, p.events.filter((e) => e.track === 'lead' || e.track === 'pad').map((e) => [e.t.toFixed(3), e.midi])]))
      }
      expect(sigs.size, m).toBeGreaterThan(4)
    }
  })

  it('moods sound different from each other for the same seed', () => {
    const sigs = new Set(MUSIC_MOODS.map((m) => planMusic(m, 1, 20).events.map((e) => e.inst).join(',')))
    expect(sigs.size).toBe(MUSIC_MOODS.length)
  })
})

describe('planMusic: invariants', () => {
  it('property: events are sorted, inside the requested duration, well-formed and not absurdly dense', () => {
    fc.assert(
      fc.property(moods, seeds, fc.double({ min: 0, max: 90, noNaN: true }), (m, s, d) => {
        const p = planMusic(m, s, d)
        const dur = Math.min(MAX_BED_SECONDS, Math.max(MIN_BED_SECONDS, d))
        expect(p.durationSec).toBeCloseTo(dur, 9)
        expect(p.bars).toBeGreaterThanOrEqual(1)
        let prev = -Infinity
        for (const e of p.events) {
          expect(e.t).toBeGreaterThanOrEqual(prev)
          prev = e.t
          expect(e.t).toBeGreaterThanOrEqual(0)
          expect(e.t).toBeLessThan(dur)
          expect(e.dur).toBeGreaterThan(0)
          expect(e.vel).toBeGreaterThan(0)
          expect(e.vel).toBeLessThanOrEqual(1)
          expect(Number.isFinite(e.midi)).toBe(true)
        }
        expect(p.events.length).toBeLessThanOrEqual(Math.ceil(dur) * 40 + 40)
      }),
      { numRuns: 80 },
    )
  })

  it('property: every pitched note (bass, pad, lead, arp) is in the mood scale and in a playable register', () => {
    fc.assert(
      fc.property(moods, seeds, (m, s) => {
        const p = planMusic(m, s, 30)
        for (const e of p.events) {
          if (!PITCHED.includes(e.track)) continue
          const pc = (((e.midi - p.rootMidi) % 12) + 12) % 12
          expect(p.scalePcs, `${m} ${e.track} midi ${e.midi}`).toContain(pc)
          expect(e.midi).toBeGreaterThanOrEqual(28)
          expect(e.midi).toBeLessThanOrEqual(100)
        }
      }),
      { numRuns: 80 },
    )
  })

  it('cozy melody stays pentatonic (no 4th or 7th scale degree)', () => {
    for (let s = 1; s <= 20; s++) {
      const p = planMusic('cozy', s, 30)
      const forbidden = new Set([5, 11]) // F and B relative to a major root: degrees 4 and 7
      for (const e of p.events.filter((x) => x.track === 'lead')) {
        expect(forbidden.has((((e.midi - p.rootMidi) % 12) + 12) % 12), `seed ${s}`).toBe(false)
      }
    }
  })

  it('drums, arpeggio and bass sit on the 16th-note grid (plus the mood swing on off-beat eighths)', () => {
    for (const m of MUSIC_MOODS) {
      for (let s = 1; s <= 5; s++) {
        const p = planMusic(m, s, 20)
        const sixteenth = p.beatSec / 4
        const swing = MOODS[m].swing * 2
        for (const e of p.events) {
          if (!['kick', 'snare', 'hat', 'arp', 'bass', 'pump'].includes(e.track)) continue
          const q = e.t / sixteenth
          expect(near(q) || near(q - swing), `${m} ${e.track} at ${e.t}`).toBe(true)
        }
      }
    }
  })

  it('tempo is within the mood range and bars * barSec covers the duration', () => {
    for (const m of MUSIC_MOODS) {
      for (let s = 1; s <= 10; s++) {
        const p = planMusic(m, s, 17.3)
        expect(p.bpm).toBeGreaterThanOrEqual(MOODS[m].bpm[0])
        expect(p.bpm).toBeLessThanOrEqual(MOODS[m].bpm[1])
        expect(p.bars * p.barSec).toBeGreaterThanOrEqual(p.durationSec)
        expect((p.bars - 1) * p.barSec).toBeLessThan(p.durationSec)
        expect(p.barSec).toBeCloseTo((60 / p.bpm) * 4, 9)
      }
    }
  })

  it('has a thinner intro: no drums or lead in the first bar of a long bed, and they arrive later', () => {
    for (const m of MUSIC_MOODS) {
      const p = planMusic(m, 3, 40)
      const first = p.events.filter((e) => e.t < p.barSec * 0.99)
      expect(first.some((e) => ['kick', 'snare', 'hat', 'lead', 'arp'].includes(e.track)), m).toBe(false)
      expect(p.events.some((e) => e.track === 'kick'), m).toBe(true)
      expect(p.events.some((e) => e.track === 'lead'), m).toBe(true)
    }
  })

  it('very short beds still produce music and never crash', () => {
    for (const m of MUSIC_MOODS) {
      for (const d of [0, 0.1, 0.5, 1, 2.5, Number.NaN]) {
        const p = planMusic(m, 5, d)
        expect(p.events.length, `${m} ${d}`).toBeGreaterThan(0)
      }
    }
  })

  it('hype pumps on every kick; other moods do not', () => {
    const hype = planMusic('hype', 2, 20)
    expect(hype.events.filter((e) => e.track === 'pump').length).toBe(hype.events.filter((e) => e.track === 'kick').length)
    for (const m of MUSIC_MOODS.filter((x) => x !== 'hype')) expect(planMusic(m, 2, 20).events.some((e) => e.track === 'pump')).toBe(false)
  })
})

describe('planMusic: live segments and bars option', () => {
  it('bars option plans exactly that many bars', () => {
    const p = planMusic('cozy', 4, 0, { bars: 16 })
    expect(p.bars).toBe(16)
    expect(p.durationSec).toBeCloseTo(16 * p.barSec, 9)
    expect(Math.max(...p.events.map((e) => e.t))).toBeLessThan(p.durationSec)
  })

  it('segments of one seed keep tempo, key and chords but change the melody', () => {
    for (const m of MUSIC_MOODS) {
      const a = planMusic(m, 9, 0, { bars: 16, segment: 0, intro: false })
      const b = planMusic(m, 9, 0, { bars: 16, segment: 1, intro: false })
      expect(b.bpm).toBe(a.bpm)
      expect(b.rootMidi).toBe(a.rootMidi)
      const pads = (p: typeof a) => p.events.filter((e) => e.track === 'pad').map((e) => [e.t, e.midi])
      expect(pads(b)).toEqual(pads(a))
      const lead = (p: typeof a) => JSON.stringify(p.events.filter((e) => e.track === 'lead').map((e) => [e.t, e.midi]))
      expect(lead(b)).not.toEqual(lead(a))
    }
  })

  it('intro: false starts at full density from bar 0', () => {
    const p = planMusic('hype', 1, 0, { bars: 8, intro: false })
    expect(p.events.some((e) => e.track === 'kick' && e.t < p.barSec)).toBe(true)
  })
})

describe('mood catalogue', () => {
  it('has the five moods with label, description and a progression/scale', () => {
    expect([...MUSIC_MOODS]).toEqual(['spooky-fun', 'hype', 'dramatic', 'cozy', 'cursed'])
    for (const m of MUSIC_MOODS as readonly MusicMood[]) {
      expect(MOODS[m].label.length).toBeGreaterThan(2)
      expect(MOODS[m].description.length).toBeGreaterThan(20)
      expect(MOODS[m].scale).toHaveLength(7)
      expect(MOODS[m].progressions.length).toBeGreaterThan(0)
      expect(MOODS[m].trim).toBeGreaterThan(0)
    }
  })
})
