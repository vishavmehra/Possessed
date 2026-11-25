/** Test fakes for the Kokoro offline path: a worker client that returns synthetic tones, and a fake AudioBuffer. */
import type { KokoroClientLike } from '../kokoroClient'
import type { CreateMonoBuffer } from '../offlineRender'

export const SR = 24000
export const tone = (ms: number, lead = 60, tail = 40): Float32Array => {
  const n = Math.round((ms / 1000) * SR)
  const out = new Float32Array(n)
  for (let i = Math.round((lead / 1000) * SR); i < n - Math.round((tail / 1000) * SR); i++) out[i] = 0.4 * Math.sin((2 * Math.PI * 160 * i) / SR)
  return out
}

export const fakeKokoroClient = (over: Partial<KokoroClientLike> = {}): KokoroClientLike & { calls: string[][] } => {
  const calls: string[][] = []
  return {
    calls,
    ensureLoaded: async (device) => ({ device, fellBack: false }),
    generate: async (texts) => {
      calls.push(texts)
      return { sampleRate: SR, chunks: texts.map((t) => tone(200 + t.length * 45)) }
    },
    subscribe: () => () => undefined,
    terminate: () => undefined,
    ...over,
  }
}

/** Fake AudioBuffer: just enough surface for the reel (duration, getChannelData). */
export const fakeCreateBuffer: CreateMonoBuffer = (samples, sampleRate) =>
  ({
    duration: samples.length / sampleRate,
    length: samples.length,
    sampleRate,
    numberOfChannels: 1,
    getChannelData: () => samples,
  }) as unknown as AudioBuffer

