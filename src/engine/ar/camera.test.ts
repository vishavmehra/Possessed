import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { Matrix4, Quaternion, Vector3 } from 'three'
import {
  CameraError,
  HOLD_UP_GUIDE_CONFIG,
  HOLD_UP_GUIDE_MESSAGES,
  PREVIEW_MIRROR_TRANSFORM,
  cameraSupportProblem,
  classifyCameraError,
  classifyDevice,
  initialHoldUpGuide,
  measureGlare,
  mirrorClientX,
  mirrorPoseElements,
  preferredFacing,
  projectedTargetSize,
  readReportedFacing,
  resolvePreviewMirror,
  sizeVideoForTracker,
  stepHoldUpGuide,
  type HoldUpGuide,
  type HoldUpGuideInput,
  type HoldUpGuideState,
} from './camera'
import type { RgbaImage } from './quality'
import { controllerProjectionMatrix } from './viewport'

const dom = (name: string, message = '') => Object.assign(new Error(message), { name })

describe('classifyCameraError', () => {
  it.each([
    ['NotAllowedError', 'Permission denied', 'denied', true],
    ['NotAllowedError', 'Permission dismissed', 'dismissed', true],
    ['PermissionDeniedError', '', 'denied', true],
    ['SecurityError', '', 'insecure-context', false],
    ['NotFoundError', 'Requested device not found', 'not-found', false],
    ['NotReadableError', 'Could not start video source', 'in-use', true],
    ['OverconstrainedError', '', 'overconstrained', true],
    ['AbortError', '', 'aborted', true],
    ['TypeError', 'getUserMedia is not a function', 'unsupported', false],
    ['WeirdError', 'boom', 'unknown', true],
  ] as const)('%s (%s) -> %s', (name, message, kind, canRetry) => {
    const f = classifyCameraError(dom(name, message))
    expect(f.kind).toBe(kind)
    expect(f.canRetry).toBe(canRetry)
    expect(f.message.length).toBeGreaterThan(10)
  })
  it('handles non-Error values and keeps a short detail for logs', () => {
    expect(classifyCameraError('nope').kind).toBe('unknown')
    expect(classifyCameraError(undefined).kind).toBe('unknown')
    expect(classifyCameraError(dom('NotAllowedError', 'x'.repeat(500))).detail!.length).toBeLessThanOrEqual(200)
  })
  it('unwraps a CameraError', () => {
    const inner = classifyCameraError(dom('NotFoundError'))
    expect(classifyCameraError(new CameraError(inner))).toBe(inner)
  })
})

describe('cameraSupportProblem', () => {
  it('is null when a request can be attempted', () => {
    expect(cameraSupportProblem({ isSecureContext: true, hasGetUserMedia: true })).toBeNull()
  })
  it('reports an insecure context first (mediaDevices is undefined on http)', () => {
    expect(cameraSupportProblem({ isSecureContext: false, hasGetUserMedia: false })?.kind).toBe('insecure-context')
    expect(cameraSupportProblem({ isSecureContext: false, hasGetUserMedia: true })?.kind).toBe('insecure-context')
  })
  it('reports an unsupported browser on a secure page', () => {
    expect(cameraSupportProblem({ isSecureContext: true, hasGetUserMedia: false })?.kind).toBe('unsupported')
  })
})

describe('sizeVideoForTracker', () => {
  it('writes the video size into the width/height ATTRIBUTES MindAR reads (regression: blank frames, never locks)', () => {
    const attrs: Record<string, string> = {}
    sizeVideoForTracker({ videoWidth: 1280, videoHeight: 720, setAttribute: (k: string, v: string) => void (attrs[k] = v) })
    expect(attrs).toEqual({ width: '1280', height: '720' })
  })
})

describe('Hold It Up: device and camera choice', () => {
  it.each([
    ['laptop (fine pointer, no touch)', { coarsePointer: false, maxTouchPoints: 0 }, 'desktop'],
    ['touch laptop (fine primary pointer)', { coarsePointer: false, maxTouchPoints: 10 }, 'desktop'],
    ['phone (coarse + touch)', { coarsePointer: true, maxTouchPoints: 5 }, 'handheld'],
    ['iPad with desktop UA', { coarsePointer: true, maxTouchPoints: 5, uaMobile: false }, 'handheld'],
    ['UA-CH says mobile', { coarsePointer: false, maxTouchPoints: 0, uaMobile: true }, 'handheld'],
  ] as const)('%s -> %s', (_n, env, cls) => {
    expect(classifyDevice(env)).toBe(cls)
  })

  it('asks for the user-facing camera on a desktop and the rear camera on a phone', () => {
    expect(preferredFacing('desktop')).toBe('user')
    expect(preferredFacing('handheld')).toBe('environment')
  })

  it.each([
    ['explicit preference wins', { reportedFacing: 'user', requestedFacing: 'user', device: 'desktop', preference: false }, false, 'user-preference'],
    ['track reports user', { reportedFacing: 'user', requestedFacing: 'environment', device: 'handheld' }, true, 'reported-user'],
    ['track reports environment', { reportedFacing: 'environment', requestedFacing: 'user', device: 'desktop' }, false, 'reported-environment'],
    ['desktop webcam reports nothing', { requestedFacing: 'user', device: 'desktop' }, true, 'desktop-webcam'],
    ['phone rear camera reports nothing', { requestedFacing: 'environment', device: 'handheld' }, false, 'requested-facing'],
    ['phone selfie camera reports nothing', { requestedFacing: 'user', device: 'handheld' }, true, 'requested-facing'],
  ] as const)('mirror: %s', (_n, input, mirrored, reason) => {
    expect(resolvePreviewMirror(input)).toEqual({ mirrored, reason })
  })

  it('reads the live track facing and tolerates browsers without getSettings', () => {
    const stream = (facingMode?: string) => ({ getVideoTracks: () => [{ getSettings: () => ({ facingMode }) }] }) as unknown as MediaStream
    expect(readReportedFacing(stream('user'))).toBe('user')
    expect(readReportedFacing(stream(undefined))).toBeUndefined()
    expect(readReportedFacing({ getVideoTracks: () => [] } as unknown as MediaStream)).toBeUndefined()
    expect(readReportedFacing(null)).toBeUndefined()
  })
})

/* ───── mirror maths ───── */

const W = 1280
const H = 720
const PROJ = controllerProjectionMatrix(W, H)

/** column-major pose: rotation from a unit quaternion, uniform scale, translation */
function poseElements(q: [number, number, number, number], s: number, t: [number, number, number]): number[] {
  const n = Math.hypot(...q) || 1
  const [x, y, z, w] = q.map((v) => v / n)
  const r = [
    [1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
    [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
    [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)],
  ]
  return [r[0][0] * s, r[1][0] * s, r[2][0] * s, 0, r[0][1] * s, r[1][1] * s, r[2][1] * s, 0, r[0][2] * s, r[1][2] * s, r[2][2] * s, 0, t[0], t[1], t[2], 1]
}

function project(pose: number[], p: [number, number, number]): { x: number; y: number } {
  const c = [0, 1, 2, 3].map((r) => pose[r] * p[0] + pose[4 + r] * p[1] + pose[8 + r] * p[2] + pose[12 + r])
  const clip = [0, 1, 3].map((r) => PROJ[r] * c[0] + PROJ[4 + r] * c[1] + PROJ[8 + r] * c[2] + PROJ[12 + r] * c[3])
  return { x: clip[0] / clip[2], y: clip[1] / clip[2] }
}

const det3 = (e: number[]) =>
  e[0] * (e[5] * e[10] - e[9] * e[6]) - e[4] * (e[1] * e[10] - e[9] * e[2]) + e[8] * (e[1] * e[6] - e[5] * e[2])

const arbQuat = fc.tuple(fc.double({ min: -1, max: 1, noNaN: true }), fc.double({ min: -1, max: 1, noNaN: true }), fc.double({ min: -1, max: 1, noNaN: true }), fc.double({ min: 0.1, max: 1, noNaN: true }))
const arbPose = fc
  .record({
    q: arbQuat,
    s: fc.double({ min: 50, max: 600, noNaN: true }),
    t: fc.tuple(fc.double({ min: -300, max: 300, noNaN: true }), fc.double({ min: -300, max: 300, noNaN: true }), fc.double({ min: -4000, max: -800, noNaN: true })),
  })
  .map(({ q, s, t }) => poseElements(q, s, t))
const arbLocal = fc.tuple(fc.double({ min: -0.5, max: 0.5, noNaN: true }), fc.double({ min: -0.5, max: 0.5, noNaN: true }), fc.double({ min: 0, max: 0.3, noNaN: true }))

describe('mirrorPoseElements', () => {
  it('negates exactly the x row and x column off the diagonal', () => {
    const e = Array.from({ length: 16 }, (_, i) => i + 1)
    // column-major: col 0 = [1,2,3,4], row 0 = [1,5,9,13]
    expect(mirrorPoseElements(e)).toEqual([1, -2, -3, -4, -5, 6, 7, 8, -9, 10, 11, 12, -13, 14, 15, 16])
    expect(e[1]).toBe(2) // input untouched
  })

  it('property: mirroring twice is the identity, and the determinant (handedness) is preserved', () => {
    fc.assert(
      fc.property(arbPose, (pose) => {
        expect(mirrorPoseElements(mirrorPoseElements(pose))).toEqual(pose)
        const m = mirrorPoseElements(pose)
        expect(Math.sign(det3(m))).toBe(Math.sign(det3(pose)))
        expect(det3(m)).toBeCloseTo(det3(pose), 3)
      }),
    )
  })

  it('property: on screen the mirrored pose lands every label point on its mirror image (NDC x negated, y kept)', () => {
    fc.assert(
      fc.property(arbPose, arbLocal, (pose, [x, y, z]) => {
        const raw = project(pose, [x, y, z])
        // the label point that appears at the mirror image of raw is the x-flipped local point under the mirrored pose
        const mirrored = project(mirrorPoseElements(pose), [-x, y, z])
        expect(mirrored.x).toBeCloseTo(-raw.x, 9)
        expect(mirrored.y).toBeCloseTo(raw.y, 9)
      }),
    )
  })

  it('property: the mirrored anchor matrix is still a proper pose, so three draws the creature unmirrored (same positive scale, x moved to its mirror)', () => {
    fc.assert(
      fc.property(arbPose, (pose) => {
        const decompose = (e: number[]) => {
          const p = new Vector3()
          const s = new Vector3()
          new Matrix4().fromArray(e).decompose(p, new Quaternion(), s)
          return { p, s }
        }
        const a = decompose(pose)
        const b = decompose(mirrorPoseElements(pose))
        for (const k of ['x', 'y', 'z'] as const) {
          expect(b.s[k]).toBeGreaterThan(0)
          expect(b.s[k]).toBeCloseTo(a.s[k], 6)
        }
        expect(b.p.x).toBeCloseTo(-a.p.x, 9)
        expect(b.p.y).toBeCloseTo(a.p.y, 9)
        expect(b.p.z).toBeCloseTo(a.p.z, 9)
      }),
    )
  })

  it('a creature offset to the right (as the user sees it) stays on the right in the mirrored preview', () => {
    const pose = poseElements([0, 0, 0, 1], 300, [0, 0, -1500]) // label facing the camera, centred
    const rightOfLabel: [number, number, number] = [0.4, 0, 0]
    expect(project(pose, rightOfLabel).x).toBeGreaterThan(0)
    expect(project(mirrorPoseElements(pose), rightOfLabel).x).toBeGreaterThan(0)
  })

  it('mirrorClientX mirrors about the container centre', () => {
    expect(mirrorClientX(100, 800)).toBe(700)
    expect(mirrorClientX(400, 800)).toBe(400)
    expect(PREVIEW_MIRROR_TRANSFORM).toBe('scaleX(-1)')
  })
})

describe('projectedTargetSize', () => {
  const f = H / 2 / Math.tan(Math.PI / 8) // Controller: 45 degree vertical FOV

  it('measures a square label facing the camera as a fraction of the frame', () => {
    // a square label s wide at distance d spans f*s/d px; as a fraction of the 720px frame height: f*s/(d*H)
    const s = 300
    const d = (f * s) / (0.5 * H) // half the frame height
    const size = projectedTargetSize(poseElements([0, 0, 0, 1], s, [0, 0, -d]), PROJ, 1)
    expect(size).toBeCloseTo(0.5, 6)
  })

  it('uses the larger axis, so a wide label is judged by its width', () => {
    const s = 300
    const d = (f * s) / (0.5 * W) // width = half the frame width; height is a quarter of the width
    expect(projectedTargetSize(poseElements([0, 0, 0, 1], s, [0, 0, -d]), PROJ, 4)).toBeCloseTo(0.5, 6)
  })

  it('is null behind the camera or for a bad aspect', () => {
    expect(projectedTargetSize(poseElements([0, 0, 0, 1], 300, [0, 0, 1500]), PROJ, 1)).toBeNull()
    expect(projectedTargetSize(poseElements([0, 0, 0, 1], 300, [0, 0, -1500]), PROJ, 0)).toBeNull()
    expect(projectedTargetSize(poseElements([0, 0, 0, 1], 300, [0, 0, -1500]), PROJ, Number.NaN)).toBeNull()
  })

  it('property: mirroring does not change the measured size', () => {
    fc.assert(
      fc.property(arbPose, fc.double({ min: 0.3, max: 3, noNaN: true }), (pose, aspect) => {
        const a = projectedTargetSize(pose, PROJ, aspect)
        const b = projectedTargetSize(mirrorPoseElements(pose), PROJ, aspect)
        if (a === null) expect(b).toBeNull()
        else expect(b).toBeCloseTo(a, 9)
      }),
    )
  })
})

/* ───── glare ───── */

function frame(w: number, h: number, lumaAt: (x: number, y: number) => number): RgbaImage {
  const data = new Uint8ClampedArray(w * h * 4)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const v = lumaAt(x, y)
      const p = (y * w + x) * 4
      data[p] = data[p + 1] = data[p + 2] = v
      data[p + 3] = 255
    }
  return { data, width: w, height: h }
}

describe('measureGlare', () => {
  it('is 0 for a dark frame and 1 for a blown-out frame', () => {
    expect(measureGlare(frame(160, 90, () => 40))).toBe(0)
    expect(measureGlare(frame(160, 90, () => 255))).toBe(1)
  })
  it('ignores highlights at the frame edge (a window behind the user) and counts the centre', () => {
    const edgeOnly = frame(160, 90, (x) => (x < 20 ? 255 : 60))
    expect(measureGlare(edgeOnly)).toBe(0)
    const hotspot = frame(160, 90, (x, y) => (x >= 64 && x < 96 && y >= 27 && y < 63 ? 255 : 60))
    const g = measureGlare(hotspot)
    expect(g).toBeGreaterThan(0.1)
    expect(g).toBeLessThan(0.5)
  })
  it('returns 0 for an empty or truncated frame instead of throwing', () => {
    expect(measureGlare({ data: new Uint8ClampedArray(0), width: 0, height: 0 })).toBe(0)
    expect(measureGlare({ data: new Uint8ClampedArray(8), width: 10, height: 10 })).toBe(0)
  })
  it('property: always a fraction in [0, 1]', () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 40 }), fc.integer({ min: 1, max: 40 }), fc.integer({ min: 0, max: 2 ** 31 - 1 }), (w, h, seed) => {
        const g = measureGlare(frame(w, h, (x, y) => ((x * 73 + y * 151 + seed) % 256)))
        expect(g).toBeGreaterThanOrEqual(0)
        expect(g).toBeLessThanOrEqual(1)
      }),
    )
  })
})

/* ───── guide state machine ───── */

describe('stepHoldUpGuide', () => {
  const cfg = HOLD_UP_GUIDE_CONFIG
  type In = Omit<HoldUpGuideInput, 'now'>
  const run = (inputs: Array<[number, In]>, s: HoldUpGuideState = initialHoldUpGuide()) => {
    const out: HoldUpGuide[] = []
    for (const [now, i] of inputs) {
      s = stepHoldUpGuide(s, { now, ...i })
      out.push(s.guide)
    }
    return { s, out }
  }
  const searching = (glare: number | null = 0): In => ({ phase: 'searching', targetSize: null, glare })
  const tracking = (targetSize: number | null): In => ({ phase: 'tracking', targetSize, glare: null })

  it('starts by asking for the label and locks immediately on a big enough label', () => {
    expect(initialHoldUpGuide().guide).toBe('show-label')
    expect(run([[0, searching()], [16, tracking(0.5)]]).out).toEqual(['show-label', 'locked'])
  })

  it('a small tracked label says "too far" at once, then "locked" once it grows past the exit threshold', () => {
    const { out } = run([
      [0, tracking(0.1)],
      [16, tracking(cfg.tooFarEnter + 0.01)], // still inside the hysteresis band: stays too-far
      [32, tracking(cfg.tooFarExit + 0.01)],
    ])
    expect(out).toEqual(['too-far', 'too-far', 'locked'])
  })

  it('locked -> too-far needs the label to stay small for the dwell (no flicker)', () => {
    const start = run([[0, tracking(0.5)]]).s
    const { out } = run(
      [
        [100, tracking(0.1)],
        [100 + cfg.dwellMs - 1, tracking(0.1)],
        [100 + cfg.dwellMs, tracking(0.1)],
      ],
      start,
    )
    expect(out).toEqual(['locked', 'locked', 'too-far'])
  })

  it('glare shows only after it persists, and clears with hysteresis', () => {
    const { out } = run([
      [0, searching(0.2)],
      [cfg.dwellMs, searching(0.2)],
      [cfg.dwellMs + 10, searching(cfg.glareEnter - 0.01)], // between exit and enter: still glare
      [cfg.dwellMs + 20, searching(0)],
      [2 * cfg.dwellMs + 20, searching(0)],
    ])
    expect(out).toEqual(['show-label', 'glare', 'glare', 'glare', 'show-label'])
  })

  it('a blip shorter than the dwell never changes the guide', () => {
    const { out } = run([
      [0, searching(0.2)],
      [100, searching(0)],
      [cfg.dwellMs + 50, searching(0.2)],
    ])
    expect(out).toEqual(['show-label', 'show-label', 'show-label'])
  })

  it('keeps "locked" through a short loss, then asks for the label again', () => {
    const start = run([[0, tracking(0.5)]]).s
    const lost: In = { phase: 'lost', targetSize: null, glare: 0 }
    expect(run([[10, lost], [10 + cfg.dwellMs, lost]], start).out).toEqual(['locked', 'show-label'])
  })

  it('a tracking frame with no size reading keeps an established guide (the size goes null a frame before the phase flips to lost)', () => {
    expect(run([[0, tracking(0.1)], [16, tracking(null)], [32, tracking(Number.NaN)]]).out).toEqual(['too-far', 'too-far', 'too-far'])
    expect(run([[0, tracking(0.5)], [16, tracking(null)]]).out).toEqual(['locked', 'locked'])
    // and the loss that follows is still a small label lost
    expect(run([[0, tracking(0.1)], [16, tracking(null)], [32, { phase: 'lost', targetSize: null, glare: 0 }]]).out).toEqual(['too-far', 'too-far', 'too-far'])
  })

  it('treats non-finite measurements as unknown', () => {
    expect(run([[0, tracking(Number.NaN)]]).out).toEqual(['locked'])
    expect(run([[0, searching(Number.POSITIVE_INFINITY)], [cfg.dwellMs, searching(Number.NaN)]]).out).toEqual(['show-label', 'show-label'])
  })

  it('has plain copy for every guide (no em dashes)', () => {
    for (const g of ['show-label', 'too-far', 'glare', 'locked'] as const) {
      expect(HOLD_UP_GUIDE_MESSAGES[g].length).toBeGreaterThan(10)
      expect(HOLD_UP_GUIDE_MESSAGES[g]).not.toMatch(/\u2014/)
    }
  })

  it('thresholds sit above the tracker floor (it cannot lock below about 0.23 of the frame) with a real hysteresis band', () => {
    expect(cfg.tooFarEnter).toBeGreaterThan(0.23)
    expect(cfg.tooFarExit - cfg.tooFarEnter).toBeGreaterThanOrEqual(0.05)
    expect(cfg.glareExit).toBeLessThan(cfg.glareEnter)
  })

  it('says "too far" for a label that is locked but small (0.25), holds it inside the band (0.33) and locks past the exit (0.4)', () => {
    expect(run([[0, tracking(0.25)], [16, tracking(0.33)], [32, tracking(0.4)]]).out).toEqual(['too-far', 'too-far', 'locked'])
    // the band only keeps an existing too-far: a label first seen at 0.33 is simply close enough
    expect(run([[0, tracking(0.33)]]).out).toEqual(['locked'])
  })

  describe('a small label that is then lost', () => {
    const lost: In = { phase: 'lost', targetSize: null, glare: 0 }
    const tooFarSince = () => run([[0, tracking(0.25)]]).s
    const hold = cfg.lostHoldMs

    it('keeps saying "too far" for lostHoldMs after the last reading, then asks for the label again (after the dwell)', () => {
      const { out } = run(
        [
          [100, lost],
          [hold, lost], // 1500 ms after the last small reading: still inside the hold
          [hold + 1, lost],
          [hold + cfg.dwellMs, lost], // dwell not over yet (counted from hold + 1)
          [hold + 1 + cfg.dwellMs, lost],
        ],
        tooFarSince(),
      )
      expect(out).toEqual(['too-far', 'too-far', 'too-far', 'too-far', 'show-label'])
    })

    it('holds through the searching phase that follows the lost fade, not just "lost"', () => {
      const searchingAfter: In = { phase: 'searching', targetSize: null, glare: 0 }
      expect(run([[100, lost], [900, searchingAfter]], tooFarSince()).out).toEqual(['too-far', 'too-far'])
    })

    it('is immediate even when the guide never showed "too far" before the label was lost (searching guide to tracking guide)', () => {
      const s = { ...initialHoldUpGuide(), lastSize: 0.2, lastSizeAt: 1000 }
      expect(run([[1000 + hold, lost]], s).out).toEqual(['too-far'])
      expect(run([[1000 + hold + 1, lost]], s).out).toEqual(['show-label']) // a reading older than the hold is not resurrected
    })

    it('does not hold for a label that was big enough, and clears the moment the label is found again', () => {
      expect(run([[100, lost]], { ...initialHoldUpGuide(), lastSize: 0.5, lastSizeAt: 0 }).out).toEqual(['show-label'])
      expect(run([[100, lost], [116, tracking(0.5)]], tooFarSince()).out).toEqual(['too-far', 'locked'])
    })

    it('uses the same hysteresis as tracking: a reading in the band counts as small only if the guide was already too-far', () => {
      const inBand = (guide: HoldUpGuide) => ({ ...initialHoldUpGuide(), guide, lastSize: (cfg.tooFarEnter + cfg.tooFarExit) / 2, lastSizeAt: 0 })
      expect(run([[100, lost]], inBand('too-far')).out).toEqual(['too-far'])
      expect(run([[100, lost]], inBand('show-label')).out).toEqual(['show-label'])
    })

    it('a lost label with no size ever read has nothing to hold', () => {
      expect(run([[0, tracking(null)], [100, lost], [100 + cfg.dwellMs, lost]]).out).toEqual(['locked', 'locked', 'show-label'])
    })
  })

  it('property: on a monotone size sequence the guide changes at most once (the hysteresis never flickers)', () => {
    fc.assert(
      fc.property(fc.array(fc.double({ min: 0, max: 1.2, noNaN: true }), { minLength: 1, maxLength: 60 }), fc.boolean(), fc.integer({ min: 1, max: 300 }), (sizes, ascending, dt) => {
        const seq = [...sizes].sort((a, b) => (ascending ? a - b : b - a))
        let s = initialHoldUpGuide()
        let now = 0
        let prev: HoldUpGuide | null = null
        let changes = 0
        for (const size of seq) {
          s = stepHoldUpGuide(s, { now, ...tracking(size) })
          now += dt
          if (prev !== null && s.guide !== prev) changes++
          prev = s.guide
        }
        expect(changes).toBeLessThanOrEqual(1)
      }),
      { numRuns: 300 },
    )
  })

  it('property: jitter inside the hysteresis band never changes an established guide, whichever side it was on', () => {
    fc.assert(
      fc.property(fc.constantFrom(0.1, 0.9), fc.array(fc.double({ min: cfg.tooFarEnter, max: cfg.tooFarExit, noNaN: true, maxExcluded: true }), { minLength: 1, maxLength: 80 }), fc.integer({ min: 1, max: 600 }), (first, jitter, dt) => {
        let s = stepHoldUpGuide(initialHoldUpGuide(), { now: 0, ...tracking(first) })
        const established = s.guide
        expect(established).toBe(first < cfg.tooFarEnter ? 'too-far' : 'locked')
        let now = 0
        for (const size of jitter) {
          now += dt
          s = stepHoldUpGuide(s, { now, ...tracking(size) })
          expect(s.guide).toBe(established)
        }
      }),
    )
  })

  it('property: tracking guides only while tracking (a lost "locked" within the dwell, a lost small label within the hold), never glare while tracking, changes are rate-limited', () => {
    const arbInput = fc.record({
      dt: fc.integer({ min: 0, max: 400 }),
      phase: fc.constantFrom('idle', 'searching', 'tracking', 'lost') as fc.Arbitrary<HoldUpGuideInput['phase']>,
      targetSize: fc.option(fc.double({ min: 0, max: 1.5, noNaN: true }), { nil: null }),
      glare: fc.option(fc.double({ min: 0, max: 1, noNaN: true }), { nil: null }),
    })
    fc.assert(
      fc.property(fc.array(arbInput, { minLength: 1, maxLength: 60 }), (steps) => {
        let s = initialHoldUpGuide()
        let now = 0
        let firstNonTrackingAt: number | null = null
        let lastChangeAt = -Infinity
        for (const st of steps) {
          now += st.dt
          const prev = s.guide
          s = stepHoldUpGuide(s, { now, phase: st.phase, targetSize: st.targetSize, glare: st.glare })
          if (st.phase === 'tracking') {
            firstNonTrackingAt = null
            expect(['locked', 'too-far']).toContain(s.guide)
          } else if (firstNonTrackingAt === null) firstNonTrackingAt = now
          // after the label is lost, "locked" survives less than the dwell (counted from the first lost frame); "too far"
          // may also ride out the hold, plus the dwell, plus one coarse step of this test's clock (dt up to 400)
          if (firstNonTrackingAt !== null && s.guide === 'locked') expect(now - firstNonTrackingAt).toBeLessThan(cfg.dwellMs)
          if (firstNonTrackingAt !== null && s.guide === 'too-far') expect(now - firstNonTrackingAt).toBeLessThan(cfg.lostHoldMs + cfg.dwellMs + 400)
          if (s.guide !== prev) {
            const immediate = s.guide === 'locked' || ((s.guide === 'too-far') && (prev === 'show-label' || prev === 'glare'))
            if (!immediate) expect(now - lastChangeAt).toBeGreaterThanOrEqual(cfg.dwellMs)
            lastChangeAt = now
          }
        }
      }),
    )
  })
})
