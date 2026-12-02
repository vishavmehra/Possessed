import { existsSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import {
  dressingPlan,
  flameFlicker,
  halfWidthAt,
  KIT_URL,
  hallCamera,
  lampHum,
  lampSway,
  MAX_LIGHTS,
  MAX_PROPS,
  MOUNT,
  revealStep,
  SHELF_SLOTS,
  stagePoint,
  SUMMON_CAMERA,
  type DressingLevel,
  type DressingPreset,
  type V3,
} from './dressingModel'
import { QUALITY } from './quality'

const PRESETS: DressingPreset[] = ['summon', 'crypt', 'possess']
const LEVELS: Exclude<DressingLevel, 'none'>[] = ['lite', 'full']

// the numbers the Blender build wrote next to the GLBs: the model's constants must be the same ones
const manifest = JSON.parse(readFileSync('public/assets/models/lab/manifest.json', 'utf8')) as {
  assets: { file: string; empties?: Record<string, V3> }[]
}
const empties = (file: string) => manifest.assets.find((a) => a.file === `lab/${file}`)!.empties!

describe('mount points match the shipped backdrop and shelf', () => {
  it('copies mount_candle / mount_lamp / mount_shelf / mount_pedestal from manifest.json', () => {
    const e = empties('env-lab-backdrop-v01.glb')
    MOUNT.candle.forEach((p, i) => expect(p).toEqual(e[`mount_candle_${i + 1}`]))
    MOUNT.lamp.forEach((p, i) => expect(p).toEqual(e[`mount_lamp_${i + 1}`]))
    expect(MOUNT.shelf[0]).toEqual(e.mount_shelf_L)
    expect(MOUNT.shelf[1]).toEqual(e.mount_shelf_R)
    expect(MOUNT.pedestal).toEqual(e.mount_pedestal)
    expect(MOUNT.wallZ).toBe(e.sigil_center![2])
  })
  it('copies shelf slot_1..6', () => {
    const e = empties('prop-crypt-shelf-v01.glb')
    SHELF_SLOTS.forEach((p, i) => expect(p).toEqual(e[`slot_${i + 1}`]))
  })
})

describe('the kit files', () => {
  it('every URL points at a GLB that ships in public/ and is listed in manifest.json (a typo would silently show nothing)', () => {
    for (const [kind, url] of Object.entries(KIT_URL)) {
      expect(existsSync(`public${url}`), `${kind}: ${url}`).toBe(true)
      expect(manifest.assets.some((a) => `/assets/models/${a.file}` === url), `${kind} in manifest`).toBe(true)
    }
  })
  it('every kind a plan can place has a URL', () => {
    for (const preset of PRESETS) for (const p of dressingPlan(preset, 'full', 1.5, 1200)!.props) expect(KIT_URL[p.kind]).toBeTruthy()
  })
})

describe('quality tiers', () => {
  it('the lowest tier skips the dressing, mid is lite, high is full', () => {
    expect(QUALITY.low.dressing).toBe('none')
    expect(QUALITY.mid.dressing).toBe('lite')
    expect(QUALITY.high.dressing).toBe('full')
  })
  it('dressingPlan returns nothing for the lowest tier, whatever the screen', () => {
    for (const p of PRESETS) expect(dressingPlan(p, 'none', 1.2)).toBeNull()
  })
})

describe('dressingPlan', () => {
  it('never exceeds the prop and light caps, on any tier, preset or aspect', () => {
    fc.assert(
      fc.property(fc.constantFrom(...PRESETS), fc.constantFrom(...LEVELS), fc.double({ min: 0.3, max: 3, noNaN: true }), fc.integer({ min: 240, max: 2400 }), (preset, level, aspect, width) => {
        const plan = dressingPlan(preset, level, aspect, width)!
        expect(plan.props.length).toBeLessThanOrEqual(MAX_PROPS[level])
        // the back-wall wash is one of the lights
        expect(plan.props.filter((p) => p.light).length + 1).toBeLessThanOrEqual(MAX_LIGHTS[level])
        // only candles and lamps can own a light
        for (const p of plan.props) if (p.light) expect(['candle', 'lamp']).toContain(p.kind)
        for (const p of plan.props) expect(p.position.every(Number.isFinite)).toBe(true)
      }),
    )
  })
  it('lite never has more than full, and a phone-sized stage never has more than a desktop one', () => {
    for (const preset of PRESETS) {
      const full = dressingPlan(preset, 'full', 1.5, 1200)!.props.length
      expect(dressingPlan(preset, 'lite', 1.5, 1200)!.props.length).toBeLessThanOrEqual(full)
      expect(dressingPlan(preset, 'full', 0.9, 390)!.props.length).toBeLessThanOrEqual(full)
    }
  })
  it('a phone gets candles only: no lamps, shelves, jars, pedestal or lever', () => {
    for (const preset of PRESETS) {
      const kinds = new Set(dressingPlan(preset, 'full', 0.9, 390)!.props.map((p) => p.kind))
      for (const k of ['lamp', 'shelf', 'jar', 'pedestal', 'lever'] as const) expect(kinds.has(k)).toBe(false)
    }
  })
  it('Summon keeps every prop inside the visible stage', () => {
    for (const aspect of [0.97, 1.2, 1.6]) {
      const plan = dressingPlan('summon', 'full', aspect, 1000)!
      for (const p of plan.props) {
        const [x, , z] = p.position
        // the camera is 6.6 m out: nearer props see less width, so test against the width at their own depth
        const depth = SUMMON_CAMERA.position[2] - z
        expect(Math.abs(x)).toBeLessThanOrEqual(halfWidthAt(aspect, depth) * 1.2)
      }
    }
  })
  it('puts the jars on the shelf slots, never floating', () => {
    const plan = dressingPlan('crypt', 'full', 1.6, 1000)!
    const jars = plan.props.filter((p) => p.kind === 'jar')
    expect(jars.length).toBeGreaterThan(0)
    const slots = MOUNT.shelf.flatMap((s) => SHELF_SLOTS.map((l) => [s[0] + l[0], s[1] + l[1], s[2] + l[2]]))
    for (const j of jars) expect(slots).toContainEqual(j.position)
  })
})

describe('stagePoint', () => {
  it('maps the stage centre onto the look-at ray and is monotonic across the stage', () => {
    const centre = stagePoint(SUMMON_CAMERA, 1, 0.5, 0.5, 0.95)
    expect(centre[0]).toBeCloseTo(0, 6)
    expect(centre[2]).toBeCloseTo(0, 6)
    const left = stagePoint(SUMMON_CAMERA, 1, 0.1, 0.7)
    const right = stagePoint(SUMMON_CAMERA, 1, 0.9, 0.7)
    expect(left[0]).toBeLessThan(0)
    expect(right[0]).toBeGreaterThan(0)
    expect(left[0]).toBeCloseTo(-right[0], 6)
    // lower on the screen = nearer the camera
    expect(stagePoint(SUMMON_CAMERA, 1, 0.5, 0.9)[2]).toBeGreaterThan(stagePoint(SUMMON_CAMERA, 1, 0.5, 0.5)[2])
  })
  it('a wider stage pushes the same stage fraction further out', () => {
    expect(stagePoint(SUMMON_CAMERA, 1.6, 0.9, 0.7)[0]).toBeGreaterThan(stagePoint(SUMMON_CAMERA, 0.9, 0.9, 0.7)[0])
  })
})

describe('hallCamera', () => {
  it('keeps the wall centred and frames the same width at every aspect', () => {
    fc.assert(
      fc.property(fc.double({ min: 0.5, max: 3, noNaN: true }), fc.double({ min: 4, max: 10, noNaN: true }), (aspect, width) => {
        const { position, target } = hallCamera(aspect, width)
        expect(position[0]).toBe(0)
        expect(target[2]).toBe(MOUNT.wallZ)
        const d = position[2] - MOUNT.wallZ
        expect(d).toBeGreaterThan(0)
        // visible width at the wall <= requested (only the 12 m depth cap can make it smaller)
        expect(halfWidthAt(aspect, d) * 2).toBeLessThanOrEqual(width + 1e-6)
      }),
    )
  })
})

describe('life: flicker, hum, sway, reveal', () => {
  it('flame flicker stays inside [0.62, 1] and is deterministic', () => {
    fc.assert(
      fc.property(fc.double({ min: 0, max: 5000, noNaN: true }), fc.integer({ min: 0, max: 99 }), (t, seed) => {
        const v = flameFlicker(t, seed, false)
        expect(v).toBeGreaterThanOrEqual(0.62)
        expect(v).toBeLessThanOrEqual(1)
        expect(flameFlicker(t, seed, false)).toBe(v)
      }),
    )
  })
  it('two candles do not flicker in lockstep', () => {
    let apart = 0
    for (let i = 0; i < 200; i++) if (Math.abs(flameFlicker(i * 0.05, 1, false) - flameFlicker(i * 0.05, 2, false)) > 0.05) apart++
    expect(apart).toBeGreaterThan(50)
  })
  it('lamp hum is a shimmer, never a blink', () => {
    fc.assert(
      fc.property(fc.double({ min: 0, max: 5000, noNaN: true }), fc.integer({ min: 0, max: 99 }), (t, seed) => {
        const v = lampHum(t, seed, false)
        expect(v).toBeGreaterThanOrEqual(0.94)
        expect(v).toBeLessThanOrEqual(1)
        expect(Math.abs(lampSway(t, seed, false))).toBeLessThanOrEqual(0.012 + 1e-9)
      }),
    )
  })
  it('reduced motion holds a still resting state', () => {
    for (const t of [0, 1.7, 99]) {
      expect(flameFlicker(t, 3, true)).toBe(flameFlicker(0, 3, true))
      expect(lampHum(t, 3, true)).toBe(1)
      expect(lampSway(t, 3, true)).toBe(0)
    }
    expect(revealStep(0, 0.016, true)).toBe(1)
  })
  it('reveal climbs monotonically to exactly 1 and ignores a long pause', () => {
    let r = 0
    let prev = 0
    for (let i = 0; i < 200; i++) {
      r = revealStep(r, 1 / 60, false)
      expect(r).toBeGreaterThanOrEqual(prev)
      prev = r
    }
    expect(r).toBe(1)
    expect(revealStep(0, 30, false)).toBeLessThan(0.2)
  })
})
