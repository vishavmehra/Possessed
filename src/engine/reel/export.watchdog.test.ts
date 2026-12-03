import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { makeTestPlan } from './__fixtures__/plan'
import { exportReel, ReelExportError } from './export'

// A stalled encoder is a Mediabunny promise that never settles (a WebCodecs "dequeue" or muxer wait that never comes).
// Before the watchdog such an export stayed "running" forever and Cancel did nothing: these tests would time out.
const never = () => new Promise<void>(() => undefined)
type Meta = { decoderConfig?: { codec: string; description?: Uint8Array } }
const fake = vi.hoisted(() => ({
  add: (): Promise<void> => Promise.resolve(),
  frames: 0,
  /** decoder config the fake encoder reports with frame k (1-based); undefined = none */
  configAt: (_k: number): Meta['decoderConfig'] => undefined,
}))

vi.mock('mediabunny', () => {
  class Output {
    state = 'pending'
    target: { buffer: ArrayBuffer }
    constructor(o: { target: { buffer: ArrayBuffer } }) {
      this.target = o.target
    }
    addVideoTrack() {}
    addAudioTrack() {}
    async start() {
      this.state = 'started'
    }
    async finalize() {
      this.state = 'finalized'
    }
    cancel() {
      this.state = 'canceled'
      return never() // stuck like the encoder it would have to flush
    }
  }
  return {
    ALL_FORMATS: [],
    Output,
    BufferTarget: class {
      buffer = new ArrayBuffer(64)
    },
    CanvasSource: class {
      k = 0
      constructor(
        _canvas: unknown,
        private o: { onEncodedPacket?: (p: unknown, m: Meta | undefined) => void },
      ) {}
      add() {
        const decoderConfig = fake.configAt(++this.k)
        this.o.onEncodedPacket?.({}, decoderConfig ? { decoderConfig } : undefined)
        return fake.add()
      }
      close() {}
    },
    AudioBufferSource: class {
      add() {
        return Promise.resolve()
      }
      close() {}
    },
    BlobSource: class {},
    Input: class {
      async getPrimaryVideoTrack() {
        return { computePacketStats: async () => ({ packetCount: fake.frames }), computeDuration: async () => fake.frames / 30 }
      }
      async getPrimaryAudioTrack() {
        return null
      }
      dispose() {}
    },
    Mp4OutputFormat: class {},
    WebMOutputFormat: class {},
    Quality: class {},
    getFirstEncodableVideoCodec: async () => 'avc',
    getFirstEncodableAudioCodec: async () => 'aac',
  }
})
vi.mock('./renderer', () => ({ renderFrame: () => undefined }))

describe('exportReel watchdog', () => {
  const plan = makeTestPlan('roast_battle', 'question')
  beforeEach(() => {
    vi.stubGlobal('VideoEncoder', class {})
    vi.stubGlobal('VideoFrame', class {})
    vi.stubGlobal('OffscreenCanvas', class {
      getContext() {
        return {}
      }
    })
    fake.frames = plan.timeline.frames
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    fake.add = () => Promise.resolve()
    fake.configAt = () => undefined
  })

  it('fails a stalled encoder with a retryable error instead of running forever', async () => {
    let calls = 0
    fake.add = () => (++calls === 40 ? never() : Promise.resolve())
    const err = await exportReel(plan, { audio: null, width: 720, height: 1280, stallMs: 60 }).catch((e: unknown) => e)
    expect(err).toBeInstanceOf(ReelExportError)
    expect((err as ReelExportError).code).toBe('encode_failed')
    expect((err as ReelExportError).message).toMatch(/frame 40 of \d+/)
  })

  it('Cancel ends an export stuck inside the encoder', async () => {
    fake.add = never
    const ac = new AbortController()
    const run = exportReel(plan, { audio: null, width: 720, height: 1280, signal: ac.signal, stallMs: 60_000 }).catch((e: unknown) => e)
    setTimeout(() => ac.abort(), 20)
    const err = await run
    expect(err).toBeInstanceOf(ReelExportError)
    expect((err as ReelExportError).code).toBe('cancelled')
  })

  it('an encoder restarted mid-file (other parameter sets) fails instead of passing a file players cannot decode', async () => {
    // seen in a real export: Chrome reclaimed the H.264 encoder at 5.1 s, Mediabunny made a new one, ffmpeg then failed on
    // every later GOP while the packet count still said 678 of 678
    fake.configAt = (k) => (k === 1 ? { codec: 'avc1.640029', description: Uint8Array.of(1, 100, 0, 41) } : k === 155 ? { codec: 'avc1.640029', description: Uint8Array.of(1, 100, 0, 40) } : undefined)
    const err = await exportReel(plan, { audio: null, width: 720, height: 1280 }).catch((e: unknown) => e)
    expect(err).toBeInstanceOf(ReelExportError)
    expect((err as ReelExportError).code).toBe('encode_failed')
    expect((err as ReelExportError).message).toMatch(/restarted the video encoder/)
  })

  it('a healthy export still finishes and validates every frame', async () => {
    // the same config reported twice is not a restart
    fake.configAt = (k) => (k === 1 || k === 61 ? { codec: 'avc1.640029', description: Uint8Array.of(1, 100, 0, 41) } : undefined)
    const r = await exportReel(plan, { audio: null, width: 720, height: 1280, stallMs: 60 })
    expect(r.frames).toBe(plan.timeline.frames)
    expect(r.validation.ok).toBe(true)
  })
})
