import { describe, expect, it } from 'vitest'
import { CameraError, cameraSupportProblem, classifyCameraError, sizeVideoForTracker } from './camera'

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
