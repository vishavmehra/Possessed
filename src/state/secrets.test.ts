import { beforeEach, describe, expect, it, vi } from 'vitest'

/** zustand's persist middleware reads `window.localStorage` at creation: give node a tiny in-memory one before importing the store. */
const stubStorage = (storage: unknown) => vi.stubGlobal('window', { localStorage: storage })

function memoryStorage() {
  const data = new Map<string, string>()
  return {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
    removeItem: (k: string) => void data.delete(k),
    data,
  }
}

describe('secrets store', () => {
  beforeEach(() => {
    vi.resetModules()
    vi.unstubAllGlobals()
  })

  it('starts locked and unlocks exactly once', async () => {
    stubStorage(memoryStorage())
    const { useSecrets } = await import('./secrets')
    expect(useSecrets.getState().unnamed).toBe(false)
    expect(useSecrets.getState().unlockUnnamed()).toBe(true)
    expect(useSecrets.getState().unlockUnnamed()).toBe(false)
    expect(useSecrets.getState().unnamed).toBe(true)
  })

  it('persists across a reload (new module instance, same storage) and remembers the reveal was seen', async () => {
    const storage = memoryStorage()
    stubStorage(storage)
    const first = await import('./secrets')
    first.useSecrets.getState().unlockUnnamed()
    first.useSecrets.getState().markUnnamedSeen()
    vi.resetModules()
    const second = await import('./secrets')
    expect(second.useSecrets.getState().unnamed).toBe(true)
    expect(second.useSecrets.getState().unnamedSeen).toBe(true)
    expect(second.useSecrets.getState().unlockUnnamed()).toBe(false)
    expect(JSON.parse(storage.data.get('possessed.secrets')!).state.unnamed).toBe(true)
  })

  it('survives unavailable storage (private mode): still unlocks for this page load', async () => {
    stubStorage({
      getItem: () => {
        throw new Error('denied')
      },
      setItem: () => {
        throw new Error('denied')
      },
      removeItem: () => undefined,
    })
    const { useSecrets } = await import('./secrets')
    expect(useSecrets.getState().unlockUnnamed()).toBe(true)
    expect(useSecrets.getState().unnamed).toBe(true)
  })
})
