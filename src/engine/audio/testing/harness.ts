/**
 * Shared test harness: a real AudioEngine wired to the strict fake Web Audio API, with controllable
 * mute / visibility. Not shipped.
 */
import { vi } from 'vitest'
import { createAudioEngine, type AudioSession, type EngineEnv } from '../engine'
import { FakeAudioContext, FakeCompressor, FakeGain } from './fakeAudio'

export function makeHarness(opts: { muted?: boolean; supported?: boolean; hidden?: boolean; allowResume?: boolean; volume?: number | null } = {}) {
  const ctx = new FakeAudioContext()
  ctx.allowResume = opts.allowResume ?? true
  let muted = opts.muted ?? false
  let hidden = opts.hidden ?? false
  const muteCbs = new Set<(m: boolean) => void>()
  let visCb: (() => void) | null = null
  const saveVolume = vi.fn()
  const session: AudioSession = {
    getMuted: () => muted,
    subscribeMuted(cb) {
      muteCbs.add(cb)
      return () => muteCbs.delete(cb)
    },
  }
  const env: EngineEnv = {
    supported: opts.supported ?? true,
    createContext: () => ctx.asRealAudio(),
    isHidden: () => hidden,
    onVisibilityChange(cb) {
      visCb = cb
      return () => {
        visCb = null
      }
    },
    loadVolume: () => opts.volume ?? null,
    saveVolume,
  }
  const engine = createAudioEngine(session, env, () => 0.5)
  return {
    ctx,
    engine,
    saveVolume,
    setMuted(m: boolean) {
      muted = m
      muteCbs.forEach((cb) => cb(m))
    },
    setHidden(h: boolean) {
      hidden = h
      visCb?.()
    },
  }
}

export const findMaster = (ctx: FakeAudioContext): FakeGain => ctx.gains.find((g) => g.connections.some((c) => c instanceof FakeCompressor))!
