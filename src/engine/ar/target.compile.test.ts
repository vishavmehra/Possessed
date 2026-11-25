/**
 * Orchestration of the compile path in Node, with a fake MindAR Compiler and a fake canvas. This proves what OUR code
 * does around the compiler: sizing, grey fill of transparency, monotonic progress, exact .mind bytes, quality
 * warnings, error mapping, abort, and the ensure/save/reuse logic. The REAL compiler (TensorFlow.js on WebGL) is
 * browser-only: it was exercised in headless Chromium (see docs/_handoff/AR.md "Verified in a real browser").
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const compileImageTargets = vi.fn()
const exportData = vi.fn()
const loadMindAr = vi.fn()
vi.mock('./mindar', () => ({ loadMindAr: (...a: unknown[]) => loadMindAr(...a) }))

const putBlob = vi.fn(async () => 'blob_new')
const blobsGet = vi.fn()
vi.mock('@/services/db', () => ({ putBlob: (...a: unknown[]) => putBlob(...(a as [])), db: { blobs: { get: (...a: unknown[]) => blobsGet(...a) } } }))

import { TargetCompileError, compileTrackingTarget, ensureTrackingTarget, saveTrackingTarget } from './target'

interface FakeCanvas {
  width: number
  height: number
  getContext: () => unknown
}
let canvases: FakeCanvas[]
let ctxCalls: { fillRect: number; drawImage: Array<[number, number]> }
let alphaOpaqueFraction = 1

function installDom(srcW: number, srcH: number) {
  canvases = []
  ctxCalls = { fillRect: 0, drawImage: [] }
  vi.stubGlobal('document', {
    createElement: () => {
      const c: FakeCanvas = {
        width: 0,
        height: 0,
        getContext: () => ({
          imageSmoothingQuality: '',
          globalCompositeOperation: 'source-over',
          fillStyle: '',
          drawImage: (_: unknown, __: number, ___: number, w: number, h: number) => ctxCalls.drawImage.push([w, h]),
          fillRect: () => ctxCalls.fillRect++,
          getImageData: (_x: number, _y: number, w: number, h: number) => {
            const data = new Uint8ClampedArray(w * h * 4)
            let s = 12345
            for (let i = 0; i < w * h; i++) {
              s = (s * 1103515245 + 12345) & 0x7fffffff // textured, so quality does not warn about flat images
              const v = (s >> 8) & 255
              data.set([v, (v * 3) & 255, (v * 7) & 255, i / (w * h) < alphaOpaqueFraction ? 255 : 0], i * 4)
            }
            return { data, width: w, height: h }
          },
        }),
      }
      canvases.push(c)
      return c
    },
  })
  vi.stubGlobal('createImageBitmap', vi.fn(async () => ({ width: srcW, height: srcH, close: vi.fn() })))
}

/** A Uint8Array that is a small VIEW into a bigger buffer, like msgpack's encoder returns. */
function viewBytes(n: number): Uint8Array {
  const big = new Uint8Array(n + 64).map((_, i) => i & 255)
  return big.subarray(16, 16 + n)
}

const keyframes = (n: number) => [{ matchingData: [{ maximaPoints: Array(n), minimaPoints: Array(n / 2) }] }]

beforeEach(() => {
  alphaOpaqueFraction = 1
  installDom(1200, 1600)
  compileImageTargets.mockReset().mockImplementation(async (_imgs: unknown[], progress: (p: number) => void) => {
    for (const p of [0, 25, 50, 75, 100]) progress(p)
    return keyframes(600)
  })
  exportData.mockReset().mockReturnValue(viewBytes(100))
  loadMindAr.mockReset().mockResolvedValue({ Compiler: class { compileImageTargets = compileImageTargets; exportData = exportData } })
  putBlob.mockClear()
  blobsGet.mockReset()
})
afterEach(() => vi.unstubAllGlobals())

describe('compileTrackingTarget', () => {
  it('resizes to maxDim, reports monotonic progress ending at 100, and returns the exact .mind bytes', async () => {
    const seen: Array<{ stage: string; percent: number }> = []
    const out = await compileTrackingTarget(new Blob(['x']), { onProgress: (p) => seen.push(p) })
    expect([out.width, out.height]).toEqual([600, 800]) // 1200x1600 -> long edge 800
    expect(compileImageTargets.mock.calls[0][0]).toHaveLength(1)
    expect(seen[0].stage).toBe('preparing')
    expect(seen.at(-1)).toMatchObject({ stage: 'done', percent: 100 })
    for (let i = 1; i < seen.length; i++) expect(seen[i].percent).toBeGreaterThanOrEqual(seen[i - 1].percent)
    expect(out.byteLength).toBe(100)
    expect(out.blob.size).toBe(100) // NOT the encoder's whole backing buffer (164)
    expect([...new Uint8Array(await out.blob.arrayBuffer())].slice(0, 4)).toEqual([16, 17, 18, 19])
    expect(out.featureCount).toBe(900) // 600 maxima + 300 minima of the first keyframe
    expect(out.sourceKind).toBe('upload')
    expect(out.compileMs).toBeGreaterThanOrEqual(0)
  })

  it('never upscales a small photo and honours a custom maxDim', async () => {
    installDom(400, 300)
    const out = await compileTrackingTarget(new Blob(['x']))
    expect([out.width, out.height]).toEqual([400, 300])
    installDom(1200, 1600)
    const small = await compileTrackingTarget(new Blob(['x']), { maxDim: 400 })
    expect([small.width, small.height]).toEqual([300, 400])
  })

  it('fills transparency with grey for the compiler and warns (cutout + transparent background)', async () => {
    alphaOpaqueFraction = 0.4 // 60% transparent
    const out = await compileTrackingTarget(new Blob(['x']), { sourceKind: 'cutout' })
    expect(ctxCalls.fillRect).toBe(1)
    const codes = out.quality.warnings.map((w) => w.code)
    expect(codes).toContain('cutout-only')
    expect(codes).toContain('transparent-background')
  })

  it('an opaque photo triggers neither transparency nor cutout warnings, and does not paint grey', async () => {
    const out = await compileTrackingTarget(new Blob(['x']), { sourceKind: 'original' })
    expect(ctxCalls.fillRect).toBe(0)
    const codes = out.quality.warnings.map((w) => w.code)
    expect(codes).not.toContain('cutout-only')
    expect(codes).not.toContain('transparent-background')
  })

  it('warns when the compiler finds few feature points', async () => {
    compileImageTargets.mockResolvedValueOnce(keyframes(40))
    const out = await compileTrackingTarget(new Blob(['x']))
    expect(out.featureCount).toBe(60)
    expect(out.quality.warnings.map((w) => w.code)).toContain('few-features')
  })

  it('releases the working canvas (memory) after success and after failure', async () => {
    await compileTrackingTarget(new Blob(['x']))
    expect([canvases[0].width, canvases[0].height]).toEqual([0, 0])
    compileImageTargets.mockRejectedValueOnce(new Error('gl lost'))
    await expect(compileTrackingTarget(new Blob(['x']))).rejects.toBeInstanceOf(TargetCompileError)
    expect([canvases[1].width, canvases[1].height]).toEqual([0, 0])
  })

  it.each([
    ['the image cannot be decoded', () => (globalThis.createImageBitmap as unknown as ReturnType<typeof vi.fn>).mockRejectedValueOnce(new Error('bad')), 'bad-image'],
    ['the engine cannot load', () => loadMindAr.mockRejectedValueOnce(new Error('offline')), 'engine'],
    ['the compiler throws', () => compileImageTargets.mockRejectedValueOnce(new Error('webgl')), 'compile-failed'],
  ] as const)('maps failures to a TargetCompileError code: %s', async (_name, arrange, code) => {
    arrange()
    const err = await compileTrackingTarget(new Blob(['x'])).catch((e) => e)
    expect(err).toBeInstanceOf(TargetCompileError)
    expect(err.code).toBe(code)
    expect(err.message.length).toBeGreaterThan(10) // user-presentable, not a stack trace
  })

  it('rejects a photo that is too small to track, before loading the engine', async () => {
    installDom(60, 60)
    const err = await compileTrackingTarget(new Blob(['x'])).catch((e) => e)
    expect(err).toMatchObject({ name: 'TargetCompileError', code: 'bad-image' })
    expect(loadMindAr).not.toHaveBeenCalled()
  })

  it('stops between stages when aborted and discards a result that finished after the abort', async () => {
    const early = new AbortController()
    early.abort()
    await expect(compileTrackingTarget(new Blob(['x']), { signal: early.signal })).rejects.toMatchObject({ name: 'AbortError' })
    expect(loadMindAr).not.toHaveBeenCalled()

    const late = new AbortController()
    compileImageTargets.mockImplementationOnce(async () => {
      late.abort() // user cancels while MindAR is compiling (it cannot be interrupted)
      return keyframes(600)
    })
    await expect(compileTrackingTarget(new Blob(['x']), { signal: late.signal })).rejects.toMatchObject({ name: 'AbortError' })
    expect(exportData).not.toHaveBeenCalled() // result discarded, nothing exported
  })
})

describe('saveTrackingTarget / ensureTrackingTarget', () => {
  const urlRef = (u: string) => ({ kind: 'url', url: u }) as const
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(new Blob(['png']))))
  })

  it('stores the .mind blob and returns a blob ImageRef', async () => {
    const ref = await saveTrackingTarget({ blob: new Blob(['mind']) })
    expect(ref).toEqual({ kind: 'blob', blobId: 'blob_new' })
    expect(putBlob).toHaveBeenCalledTimes(1)
  })

  it('compiles the ORIGINAL photo when there is one (more surroundings = more features)', async () => {
    const out = await ensureTrackingTarget({ original: urlRef('/orig.jpg'), cutout: urlRef('/cut.png') })
    expect(out.reused).toBe(false)
    expect(out.compiled?.sourceKind).toBe('original')
    expect(out.ref).toEqual({ kind: 'blob', blobId: 'blob_new' })
    expect((fetch as unknown as ReturnType<typeof vi.fn>).mock.calls[0][0]).toBe('/orig.jpg')
  })

  it('falls back to the cutout and says so', async () => {
    const out = await ensureTrackingTarget({ cutout: urlRef('/cut.png') })
    expect(out.compiled?.sourceKind).toBe('cutout')
    expect(out.compiled?.quality.warnings.map((w) => w.code)).toContain('cutout-only')
  })

  it('reuses a stored target, but recompiles when its blob has vanished from IndexedDB', async () => {
    blobsGet.mockResolvedValueOnce({ id: 'blob_old' })
    const reused = await ensureTrackingTarget({ cutout: urlRef('/cut.png'), trackingTarget: { kind: 'blob', blobId: 'blob_old' } })
    expect(reused).toEqual({ ref: { kind: 'blob', blobId: 'blob_old' }, reused: true })
    expect(compileImageTargets).not.toHaveBeenCalled()

    blobsGet.mockResolvedValueOnce(undefined)
    const rebuilt = await ensureTrackingTarget({ cutout: urlRef('/cut.png'), trackingTarget: { kind: 'blob', blobId: 'blob_gone' } })
    expect(rebuilt.reused).toBe(false)
    expect(compileImageTargets).toHaveBeenCalledTimes(1)
  })
})
