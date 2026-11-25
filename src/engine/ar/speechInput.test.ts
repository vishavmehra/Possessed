import { describe, expect, it } from 'vitest'
import type { SpeechHandle } from '@/engine/contracts'
import { speechInputFor } from './speechInput'

const sample = { shape: 'closed', viseme: 'X', open: 0 } as unknown as ReturnType<SpeechHandle['sample']>
const handle = (over: Partial<SpeechHandle> & { elapsedMs?: () => number } = {}): SpeechHandle =>
  ({ text: 't', durationMs: 1000, timeline: null, sample: () => sample, play: async () => {}, stop: () => {}, playing: true, ...over }) as SpeechHandle

describe('speechInputFor', () => {
  it('is null (and forgets the start) when nothing is playing', () => {
    const s = { v: 5 as number | null }
    expect(speechInputFor(null, 100, s)).toBeNull()
    expect(s.v).toBeNull()
    expect(speechInputFor(handle({ playing: false }), 100, s)).toBeNull()
  })
  it('uses the audio clock when the handle exposes one (lip-sync stays on the audio)', () => {
    const s = { v: null as number | null }
    expect(speechInputFor(handle({ elapsedMs: () => 420 }), 9999, s)?.elapsedMs).toBe(420)
  })
  it('otherwise measures from the first playing frame', () => {
    const s = { v: null as number | null }
    const h = handle()
    expect(speechInputFor(h, 1000, s)?.elapsedMs).toBe(0)
    expect(speechInputFor(h, 1250, s)?.elapsedMs).toBe(250)
    speechInputFor(handle({ playing: false }), 1300, s)
    expect(speechInputFor(h, 2000, s)?.elapsedMs).toBe(0) // a new utterance restarts the clock
  })
  it('ignores a negative audio clock (utterance scheduled but not yet audible)', () => {
    expect(speechInputFor(handle({ elapsedMs: () => -20 }), 0, { v: null })).toBeNull()
  })
})
