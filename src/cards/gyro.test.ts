import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { __resetGyroForTests, getGyro, releaseCard, tapCard } from './gyro'

/** The module reads `window.DeviceOrientationEvent` lazily, so a stub window is enough (tests run in node). */
function stubWindow(requestPermission?: () => Promise<'granted' | 'denied'>) {
  vi.stubGlobal('window', { DeviceOrientationEvent: requestPermission ? { requestPermission } : {} })
}

describe('gyro permission (iOS motion access)', () => {
  beforeEach(() => vi.unstubAllGlobals())
  afterEach(() => vi.unstubAllGlobals())

  it('asks once on the first tap, even with several taps in flight, then follows the phone', async () => {
    const ask = vi.fn(async () => 'granted' as const)
    stubWindow(ask)
    __resetGyroForTests('prompt')
    const a = tapCard('card-a')
    const b = tapCard('card-b')
    expect(ask).toHaveBeenCalledTimes(1)
    // the call happens synchronously inside the tap (the gesture), before anything is awaited
    expect(getGyro().active).toBe('card-b')
    expect(await a).toBe('granted')
    expect(await b).toBe('granted')
    expect(getGyro().status).toBe('granted')
    await tapCard('card-c')
    expect(ask).toHaveBeenCalledTimes(1)
    expect(getGyro().active).toBe('card-c')
  })

  it('a refusal keeps the cards usable, tells the caller exactly once and never asks again', async () => {
    const ask = vi.fn(async () => 'denied' as const)
    stubWindow(ask)
    __resetGyroForTests('prompt')
    const onDenied = vi.fn()
    expect(await tapCard('a', onDenied)).toBe('denied')
    expect(await tapCard('a', onDenied)).toBe('denied')
    expect(ask).toHaveBeenCalledTimes(1)
    expect(onDenied).toHaveBeenCalledTimes(1)
    expect(getGyro().status).toBe('denied')
  })

  it('a rejected request counts as denied and does not throw', async () => {
    stubWindow(async () => {
      throw new Error('NotAllowedError')
    })
    __resetGyroForTests('prompt')
    const onDenied = vi.fn()
    await expect(tapCard('a', onDenied)).resolves.toBe('denied')
    expect(onDenied).toHaveBeenCalledTimes(1)
  })

  it('browsers without the permission API (Android, desktop) are granted without asking', async () => {
    stubWindow()
    __resetGyroForTests()
    expect(getGyro().status).toBe('granted')
    expect(await tapCard('a')).toBe('granted')
  })

  it('no DeviceOrientationEvent at all is reported as unsupported', async () => {
    vi.stubGlobal('window', {})
    __resetGyroForTests()
    expect(getGyro().status).toBe('unsupported')
    expect(await tapCard('a')).toBe('unsupported')
  })

  it('only the card that holds the baton can release it', () => {
    stubWindow()
    __resetGyroForTests('granted')
    void tapCard('a')
    void tapCard('b')
    releaseCard('a')
    expect(getGyro().active).toBe('b')
    releaseCard('b')
    expect(getGyro().active).toBeNull()
  })
})
