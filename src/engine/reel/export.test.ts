import { describe, expect, it } from 'vitest'
import { makeTestPlan } from './__fixtures__/plan'
import { checkExportSupport, exportReel, ReelExportError, validateExport } from './export'

// Node has no WebCodecs: these tests pin the HONEST-FAILURE contract (never a fake file, never a false "validated").
// The real encode + read-back is verified in a browser (docs/_handoff/REEL.md).

describe('capability check', () => {
  it('reports unsupported with a readable reason when WebCodecs is missing', async () => {
    const s = await checkExportSupport()
    expect(s.supported).toBe(false)
    expect(s.container).toBeNull()
    expect(s.note).toMatch(/WebCodecs/)
  })
})

describe('exportReel failure modes', () => {
  const plan = makeTestPlan('roast_battle', 'question')

  it('throws "unsupported" instead of producing a file when the encoder is missing', async () => {
    const stages: string[] = []
    const err = await exportReel(plan, { onProgress: (p) => stages.push(p.stage) }).catch((e) => e)
    expect(err).toBeInstanceOf(ReelExportError)
    expect(err.code).toBe('unsupported')
    expect(stages).toEqual(['checking'])
  })

  it('rejects a frame rate that differs from the plan', async () => {
    const err = await exportReel(plan, { fps: 24 }).catch((e) => e)
    expect(err).toBeInstanceOf(ReelExportError)
    expect(err.code).toBe('bad_options')
  })

  it('rejects odd or non-9:16 sizes', async () => {
    for (const [width, height] of [[1081, 1921], [1080, 1080], [540, 961]] as const) {
      const err = await exportReel(plan, { width, height }).catch((e) => e)
      expect(err).toBeInstanceOf(ReelExportError)
      expect(err.code).toBe('bad_options')
    }
  })
})

describe('validateExport never calls a bad file ok', () => {
  it('garbage bytes are unreadable, not valid', async () => {
    const v = await validateExport(new Blob([new Uint8Array(4096).fill(7)]), 732, 30, true)
    expect(v.ok).toBe(false)
    expect(v.measuredFrames).toBe(0)
    expect(v.issues.length).toBeGreaterThan(0)
    expect(v.expectedFrames).toBe(732)
    expect(v.expectedDurationMs).toBeCloseTo(24_400, 5)
  })

  it('an empty blob is not valid either', async () => {
    const v = await validateExport(new Blob([]), 30, 30, false)
    expect(v.ok).toBe(false)
  })
})
