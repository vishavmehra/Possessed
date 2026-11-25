import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { decideArMode, type ArCapabilities, type ModeReason } from './fallback'
import type { ArMode, CameraFailureKind } from './types'

const ok: ArCapabilities = {
  secureContext: true,
  hasCameraApi: true,
  hasWebGL: true,
  hasWorkers: true,
  cameraPermission: 'prompt',
  hasTrackingTarget: true,
}

describe('decideArMode decision table', () => {
  const rows: Array<[string, Partial<ArCapabilities>, ArMode, ModeReason]> = [
    ['everything available', {}, 'ar', 'ok'],
    ['permission already granted', { cameraPermission: 'granted' }, 'ar', 'ok'],
    ['permission state unknown is fine (browser will ask)', { cameraPermission: 'unknown' }, 'ar', 'ok'],
    ['insecure context', { secureContext: false }, 'product-page', 'insecure-context'],
    ['no getUserMedia', { hasCameraApi: false }, 'product-page', 'no-camera-api'],
    ['permission denied (Permissions API)', { cameraPermission: 'denied' }, 'product-page', 'permission-denied'],
    ['permission denied (earlier attempt)', { cameraFailure: 'denied' }, 'product-page', 'permission-denied'],
    ['prompt dismissed', { cameraFailure: 'dismissed' }, 'product-page', 'permission-dismissed'],
    ['no camera device', { cameraFailure: 'not-found' }, 'product-page', 'no-camera-device'],
    ['camera busy', { cameraFailure: 'in-use' }, 'product-page', 'camera-in-use'],
    ['no WebGL', { hasWebGL: false }, 'product-page', 'no-webgl'],
    ['engine failed to start', { engineFailed: true }, 'camera-overlay', 'engine-failed'],
    ['no web workers', { hasWorkers: false }, 'camera-overlay', 'no-workers'],
    ['no tracking target yet', { hasTrackingTarget: false }, 'camera-overlay', 'no-tracking-target'],
  ]
  it.each(rows)('%s', (_name, patch, mode, reason) => {
    const d = decideArMode({ ...ok, ...patch })
    expect(d.mode).toBe(mode)
    expect(d.reason).toBe(reason)
    expect(d.message.length).toBeGreaterThan(10)
  })

  it('earlier rows win: a missing camera API beats a missing target', () => {
    expect(decideArMode({ ...ok, hasCameraApi: false, hasTrackingTarget: false }).reason).toBe('no-camera-api')
    expect(decideArMode({ ...ok, hasWebGL: false, engineFailed: true }).reason).toBe('no-webgl')
  })

  it('user choice is honoured only when feasible', () => {
    expect(decideArMode({ ...ok, userChoice: 'camera-overlay' })).toMatchObject({ mode: 'camera-overlay', reason: 'user-choice' })
    expect(decideArMode({ ...ok, userChoice: 'product-page' })).toMatchObject({ mode: 'product-page', reason: 'user-choice' })
    // user wants AR but there is no target: degrade, and say why
    expect(decideArMode({ ...ok, hasTrackingTarget: false, userChoice: 'ar' })).toMatchObject({ mode: 'camera-overlay', reason: 'no-tracking-target' })
    // user wants the camera overlay but the camera is blocked
    expect(decideArMode({ ...ok, cameraPermission: 'denied', userChoice: 'camera-overlay' }).mode).toBe('product-page')
  })

  it('retry is offered only for recoverable reasons', () => {
    expect(decideArMode({ ...ok, cameraFailure: 'denied' }).canRetry).toBe(true)
    expect(decideArMode({ ...ok, cameraFailure: 'in-use' }).canRetry).toBe(true)
    expect(decideArMode({ ...ok, secureContext: false }).canRetry).toBe(false)
    expect(decideArMode({ ...ok, hasWebGL: false }).canRetry).toBe(false)
  })

  it('the camera overlay message says it is NOT tracking', () => {
    for (const patch of [{ hasTrackingTarget: false }, { hasWorkers: false }, { engineFailed: true }]) {
      expect(decideArMode({ ...ok, ...patch }).message).toMatch(/NOT tracking/)
    }
  })

  it('property: the product page is always reachable, and the chosen mode is never listed as an alternative', () => {
    const failure = fc.constantFrom<CameraFailureKind | undefined>(undefined, 'denied', 'dismissed', 'not-found', 'in-use', 'unknown')
    fc.assert(
      fc.property(
        fc.record({
          secureContext: fc.boolean(),
          hasCameraApi: fc.boolean(),
          hasWebGL: fc.boolean(),
          hasWorkers: fc.boolean(),
          cameraPermission: fc.constantFrom('granted', 'prompt', 'denied', 'unknown'),
          hasTrackingTarget: fc.boolean(),
          cameraFailure: failure,
          engineFailed: fc.boolean(),
          userChoice: fc.constantFrom<ArMode | undefined>(undefined, 'ar', 'camera-overlay', 'product-page'),
        }),
        (caps) => {
          const d = decideArMode(caps as ArCapabilities)
          expect(['ar', 'camera-overlay', 'product-page']).toContain(d.mode)
          expect(d.alternatives).not.toContain(d.mode)
          if (d.mode !== 'product-page') expect(d.alternatives).toContain('product-page')
          // AR is only ever chosen when every prerequisite holds
          if (d.mode === 'ar') {
            expect(caps.secureContext && caps.hasCameraApi && caps.hasWebGL && caps.hasWorkers && caps.hasTrackingTarget).toBe(true)
            expect(caps.cameraPermission).not.toBe('denied')
            expect(caps.cameraFailure).toBeUndefined()
            expect(caps.engineFailed).toBeFalsy()
          }
        },
      ),
    )
  })
})

describe('decideArMode: Hold It Up (desktop webcam)', () => {
  it('a desktop with everything available runs AR on the user-facing webcam', () => {
    const d = decideArMode({ ...ok, device: 'desktop' })
    expect(d).toMatchObject({ mode: 'ar', reason: 'desktop-webcam', camera: { facing: 'user', desktopWebcam: true } })
    expect(d.message).toMatch(/Hold the product label up/)
  })

  it('handheld (or unknown) devices keep the phone behaviour', () => {
    expect(decideArMode({ ...ok, device: 'handheld' })).toMatchObject({ mode: 'ar', reason: 'ok', camera: { facing: 'environment', desktopWebcam: false } })
    expect(decideArMode(ok)).toMatchObject({ reason: 'ok', camera: { facing: 'environment', desktopWebcam: false } })
  })

  it('every earlier fallback row still wins on a desktop', () => {
    expect(decideArMode({ ...ok, device: 'desktop', cameraFailure: 'not-found' })).toMatchObject({ mode: 'product-page', reason: 'no-camera-device' })
    expect(decideArMode({ ...ok, device: 'desktop', cameraPermission: 'denied' })).toMatchObject({ mode: 'product-page', reason: 'permission-denied' })
    expect(decideArMode({ ...ok, device: 'desktop', hasTrackingTarget: false })).toMatchObject({
      mode: 'camera-overlay',
      reason: 'no-tracking-target',
      camera: { facing: 'user', desktopWebcam: true },
    })
    expect(decideArMode({ ...ok, device: 'desktop', userChoice: 'product-page' }).camera.desktopWebcam).toBe(false)
  })

  it('property: the desktop flag never changes the mode, only the reason, facing and webcam flag', () => {
    const failure = fc.constantFrom<CameraFailureKind | undefined>(undefined, 'denied', 'dismissed', 'not-found', 'in-use', 'unknown')
    fc.assert(
      fc.property(
        fc.record({
          secureContext: fc.boolean(),
          hasCameraApi: fc.boolean(),
          hasWebGL: fc.boolean(),
          hasWorkers: fc.boolean(),
          cameraPermission: fc.constantFrom('granted', 'prompt', 'denied', 'unknown'),
          hasTrackingTarget: fc.boolean(),
          cameraFailure: failure,
          engineFailed: fc.boolean(),
          userChoice: fc.constantFrom<ArMode | undefined>(undefined, 'ar', 'camera-overlay', 'product-page'),
        }),
        (caps) => {
          const phone = decideArMode({ ...(caps as ArCapabilities), device: 'handheld' })
          const desk = decideArMode({ ...(caps as ArCapabilities), device: 'desktop' })
          expect(desk.mode).toBe(phone.mode)
          expect(desk.alternatives).toEqual(phone.alternatives)
          expect(desk.camera.facing).toBe('user')
          expect(desk.camera.desktopWebcam).toBe(desk.mode !== 'product-page')
          if (desk.reason === 'desktop-webcam') expect(phone.reason).toBe('ok')
          else expect(desk.reason).toBe(phone.reason)
        },
      ),
    )
  })
})
