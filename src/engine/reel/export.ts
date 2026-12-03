/**
 * MP4 export (WebCodecs via Mediabunny). Frames come from the SAME renderFrame() the preview uses, sampled on the
 * fixed grid t = k * 1000 / fps, so the exported file is temporally identical to the preview.
 *
 * Honest by construction:
 *  - no WebCodecs / no encodable codec  -> ReelExportError('unsupported'), never a fake file
 *  - the finished file is read back with Mediabunny and its frame count / duration are checked; a mismatch throws
 *    ReelExportError('invalid_output') so a success state can never be shown for a bad file (docs/06 §7.9)
 */
import {
  ALL_FORMATS,
  AudioBufferSource,
  BlobSource,
  BufferTarget,
  CanvasSource,
  Input,
  Mp4OutputFormat,
  Output,
  Quality,
  WebMOutputFormat,
  getFirstEncodableAudioCodec,
  getFirstEncodableVideoCodec,
  type AudioCodec,
  type VideoCodec,
} from 'mediabunny'
import { mixReelAudio } from './audio'
import { renderFrame, type Ctx2D } from './renderer'
import { frameCount, frameTimeMs } from './timing'
import { REEL_FPS, REEL_H, REEL_W } from './types'
import type { ReelPlan } from './types'

export type ExportStage = 'checking' | 'audio' | 'rendering' | 'finalizing' | 'validating' | 'done'

export interface ExportProgress {
  stage: ExportStage
  frame: number
  frames: number
  /** 0..1 across the whole export (rendering dominates) */
  fraction: number
  elapsedMs: number
  etaMs: number | null
}

export type ExportErrorCode = 'unsupported' | 'cancelled' | 'bad_options' | 'encode_failed' | 'invalid_output'

export class ReelExportError extends Error {
  readonly code: ExportErrorCode
  constructor(code: ExportErrorCode, message: string, options?: { cause?: unknown }) {
    super(message, options)
    this.name = 'ReelExportError'
    this.code = code
  }
}

export interface ExportOptions {
  fps?: number
  width?: number
  height?: number
  /** target video bitrate in bits/s (default scales with resolution; ~8 Mb/s at 1080x1920) */
  videoBitrate?: number
  onProgress?: (p: ExportProgress) => void
  signal?: AbortSignal
  /** a prepared mix; `null` = export without audio; undefined = mix now */
  audio?: AudioBuffer | null
  /** music bed for the mix done here (only when `audio` is undefined): AudioBuffer = use it, null = built-in bed, omitted = audio-engine bed for the format */
  musicBed?: AudioBuffer | null
  /** force the WebM fallback container */
  preferWebm?: boolean
  /** watchdog: a single step (one frame into the encoder, the audio track, packing, read-back) longer than this fails the export (default EXPORT_STALL_MS) */
  stallMs?: number
}

/** No single export step should take this long; one that does has stalled (an encoder or muxer promise that never settles). */
export const EXPORT_STALL_MS = 60_000

export interface ExportValidation {
  ok: boolean
  expectedFrames: number
  measuredFrames: number
  expectedDurationMs: number
  measuredDurationMs: number
  /** |measured - expected| duration, ms */
  durationDeltaMs: number
  hasAudioTrack: boolean
  issues: string[]
}

export interface ExportResult {
  blob: Blob
  mimeType: string
  extension: 'mp4' | 'webm'
  frames: number
  fps: number
  width: number
  height: number
  durationMs: number
  videoCodec: VideoCodec
  audioCodec: AudioCodec | null
  hasAudio: boolean
  byteLength: number
  elapsedMs: number
  validation: ExportValidation
  warnings: string[]
}

/* ───────────────────────── support probe ───────────────────────── */

export interface ExportSupport {
  supported: boolean
  container: 'mp4' | 'webm' | null
  videoCodec: VideoCodec | null
  audioCodec: AudioCodec | null
  /** UI-ready reason when unsupported, or a note when only the WebM fallback works */
  note: string
}

const bitrateFor = (w: number, h: number, fps: number) => Math.round(Math.min(12_000_000, Math.max(1_500_000, w * h * fps * 0.13)))

export const checkExportSupport = async (
  o: { width?: number; height?: number; fps?: number; preferWebm?: boolean } = {},
): Promise<ExportSupport> => {
  const width = o.width ?? REEL_W
  const height = o.height ?? REEL_H
  const fps = o.fps ?? REEL_FPS
  if (typeof VideoEncoder === 'undefined' || typeof VideoFrame === 'undefined') {
    return { supported: false, container: null, videoCodec: null, audioCodec: null, note: 'This browser has no WebCodecs video encoder, so MP4 export is unavailable. Try a current Chrome, Edge or Safari.' }
  }
  if (typeof OffscreenCanvas === 'undefined' && typeof document === 'undefined') {
    return { supported: false, container: null, videoCodec: null, audioCodec: null, note: 'No canvas is available to render frames.' }
  }
  const bitrate = bitrateFor(width, height, fps)
  const probe = { width, height, bitrate, frameRate: fps }
  const avc = o.preferWebm ? null : await getFirstEncodableVideoCodec(['avc'], probe).catch(() => null)
  if (avc) {
    const audio = await getFirstEncodableAudioCodec(['aac', 'opus'], { numberOfChannels: 2, sampleRate: 48000 }).catch(() => null)
    return { supported: true, container: 'mp4', videoCodec: avc, audioCodec: audio, note: audio ? '' : 'No audio encoder available: the file will have no sound track.' }
  }
  const web = await getFirstEncodableVideoCodec(['vp9', 'vp8', 'av1'], probe).catch(() => null)
  if (web) {
    const audio = await getFirstEncodableAudioCodec(['opus'], { numberOfChannels: 2, sampleRate: 48000 }).catch(() => null)
    return {
      supported: true,
      container: 'webm',
      videoCodec: web,
      audioCodec: audio,
      note: 'H.264 encoding is not available here, so the export will be a WebM file instead of MP4.',
    }
  }
  return { supported: false, container: null, videoCodec: null, audioCodec: null, note: 'No video codec this browser can encode at 1080×1920 (tried H.264, VP9, VP8, AV1).' }
}

/* ───────────────────────── helpers ───────────────────────── */

const makeCanvas = (w: number, h: number): HTMLCanvasElement | OffscreenCanvas => {
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(w, h)
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  return c
}

const yieldToEventLoop = () => new Promise<void>((r) => setTimeout(r, 0))

const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now())

/** Reads a finished file back (Mediabunny demux) and compares it with what the plan promised. Never throws; unreadable = not ok. */
export const validateExport = async (blob: Blob, expectedFrames: number, fps: number, expectAudio: boolean): Promise<ExportValidation> => {
  const issues: string[] = []
  const expectedDurationMs = (expectedFrames / fps) * 1000
  let measuredFrames = 0
  let measuredDurationMs = 0
  let hasAudioTrack = false
  const input = new Input({ source: new BlobSource(blob), formats: ALL_FORMATS })
  try {
    const vt = await input.getPrimaryVideoTrack()
    if (!vt) issues.push('The file has no video track.')
    else {
      const stats = await vt.computePacketStats()
      measuredFrames = stats.packetCount
      measuredDurationMs = (await vt.computeDuration()) * 1000
    }
    hasAudioTrack = (await input.getPrimaryAudioTrack()) !== null
  } catch (e) {
    issues.push(`The file could not be read back: ${e instanceof Error ? e.message : String(e)}`)
  } finally {
    input.dispose()
  }
  if (measuredFrames !== expectedFrames) issues.push(`Expected ${expectedFrames} frames but the file holds ${measuredFrames}.`)
  const durationDeltaMs = Math.abs(measuredDurationMs - expectedDurationMs)
  if (durationDeltaMs > 1000 / fps) issues.push(`Duration is ${measuredDurationMs.toFixed(0)} ms, expected ${expectedDurationMs.toFixed(0)} ms.`)
  if (expectAudio && !hasAudioTrack) issues.push('An audio track was expected but is missing.')
  return { ok: issues.length === 0, expectedFrames, measuredFrames, expectedDurationMs, measuredDurationMs, durationDeltaMs, hasAudioTrack, issues }
}

/* ───────────────────────── export ───────────────────────── */

export const exportReel = async (plan: ReelPlan, options: ExportOptions = {}): Promise<ExportResult> => {
  const fps = options.fps ?? plan.timeline.fps ?? REEL_FPS
  const width = options.width ?? REEL_W
  const height = options.height ?? REEL_H
  const signal = options.signal
  const warnings: string[] = []
  const t0 = now()
  const frames = frameCount(plan.timeline.totalMs, fps)

  if (fps !== plan.timeline.fps) {
    throw new ReelExportError('bad_options', `The plan was built for ${plan.timeline.fps} fps; export at the same rate (got ${fps}).`)
  }
  if (width % 2 || height % 2 || Math.abs(height - (width * 16) / 9) > 1) {
    throw new ReelExportError('bad_options', `Export size must be an even 9:16 frame (got ${width}×${height}).`)
  }

  const report = (stage: ExportStage, frame: number, fraction: number) => {
    const elapsedMs = now() - t0
    options.onProgress?.({
      stage,
      frame,
      frames,
      fraction: Math.min(1, Math.max(0, fraction)),
      elapsedMs,
      etaMs: stage === 'rendering' && frame > 8 ? (elapsedMs / frame) * (frames - frame) : null,
    })
  }
  const abortIfNeeded = () => {
    if (signal?.aborted) throw new ReelExportError('cancelled', 'Export cancelled.')
  }
  // Watchdog: every await below races the cancel signal and a per-step stall timer. A promise stuck inside the encoder or
  // muxer never looks at the signal, so without this a stalled step left the export "running" forever and Cancel did nothing.
  const stallMs = options.stallMs ?? EXPORT_STALL_MS
  const cancelled = new Promise<never>((_, reject) =>
    signal?.addEventListener('abort', () => reject(new ReelExportError('cancelled', 'Export cancelled.')), { once: true }),
  )
  cancelled.catch(() => undefined)
  const step = <T>(work: Promise<T>, what: string): Promise<T> => {
    work.catch(() => undefined) // a step abandoned by the watchdog may still reject later
    let timer: ReturnType<typeof setTimeout> | undefined
    const stalled = new Promise<never>((_, reject) => {
      timer = setTimeout(
        () => reject(new ReelExportError('encode_failed', `${what} stopped answering: nothing happened for ${Math.round(stallMs / 1000)} s. Try again; 720 x 1280 or WebM may help.`)),
        stallMs,
      )
    })
    return Promise.race([work, stalled, cancelled]).finally(() => clearTimeout(timer))
  }

  report('checking', 0, 0)
  const support = await step(checkExportSupport({ width, height, fps, preferWebm: options.preferWebm }), 'The encoder check')
  if (!support.supported || !support.container || !support.videoCodec) {
    throw new ReelExportError('unsupported', support.note)
  }
  if (support.note) warnings.push(support.note)
  abortIfNeeded()

  // audio ---------------------------------------------------------------------------
  let audio: AudioBuffer | null = null
  if (options.audio === undefined) {
    report('audio', 0, 0.02)
    try {
      audio = (await step(mixReelAudio(plan, { musicBed: options.musicBed }), 'The soundtrack mix')).buffer
    } catch (e) {
      warnings.push(`Audio could not be generated, so the file has no sound track (${e instanceof Error ? e.message : String(e)}).`)
    }
  } else audio = options.audio
  abortIfNeeded()
  const audioCodec: AudioCodec | null = audio ? support.audioCodec : null
  if (audio && !audioCodec) warnings.push('No audio encoder is available here; the file has no sound track.')

  // output ---------------------------------------------------------------------------
  const canvas = makeCanvas(width, height)
  const ctx = canvas.getContext('2d', { alpha: false }) as Ctx2D | null
  if (!ctx) throw new ReelExportError('unsupported', 'A 2D canvas context could not be created for rendering.')

  const output = new Output({
    format: support.container === 'mp4' ? new Mp4OutputFormat({ fastStart: 'in-memory' }) : new WebMOutputFormat(),
    target: new BufferTarget(),
  })
  // The file holds ONE decoder config. When the browser reclaims the encoder mid-file, Mediabunny starts a fresh one whose
  // stream may use other parameter sets: players cannot decode those frames, yet the packet count still validates.
  let firstConfig: string | null = null
  let encoderRestarted = false
  const videoSource = new CanvasSource(canvas, {
    codec: support.videoCodec,
    quality: new Quality({ bitrate: options.videoBitrate ?? bitrateFor(width, height, fps) }),
    keyFrameInterval: 2,
    onEncodedPacket: (_packet, meta) => {
      const c = meta?.decoderConfig
      if (!c) return
      const d = c.description
      const bytes = !d ? [] : ArrayBuffer.isView(d) ? new Uint8Array(d.buffer, d.byteOffset, d.byteLength) : new Uint8Array(d)
      const key = `${c.codec}|${Array.from(bytes).join(',')}`
      if (firstConfig === null) firstConfig = key
      else if (key !== firstConfig) encoderRestarted = true
    },
  })
  output.addVideoTrack(videoSource, { frameRate: fps })
  const audioSource = audio && audioCodec ? new AudioBufferSource({ codec: audioCodec, quality: new Quality({ bitrate: 128_000 }) }) : null
  if (audioSource) output.addAudioTrack(audioSource)

  try {
    await step(output.start(), 'The encoder start')
    const audioDone = audioSource && audio ? audioSource.add(audio) : Promise.resolve()
    audioDone.catch(() => undefined) // surfaced via the awaited promise below

    let lastYield = now()
    for (let k = 0; k < frames; k++) {
      abortIfNeeded()
      renderFrame(ctx, frameTimeMs(k, fps), plan)
      await step(videoSource.add(k / fps, 1 / fps), `The video encoder (frame ${k + 1} of ${frames})`)
      if (k % 6 === 5 || now() - lastYield > 40) {
        report('rendering', k + 1, 0.05 + 0.85 * ((k + 1) / frames))
        await yieldToEventLoop()
        lastYield = now()
      }
    }
    report('rendering', frames, 0.9)
    await step(audioDone, 'The audio encoder')
    videoSource.close()
    audioSource?.close()

    abortIfNeeded()
    report('finalizing', frames, 0.92)
    await step(output.finalize(), 'Packing the file')
    const buffer = (output.target as BufferTarget).buffer
    if (!buffer || buffer.byteLength === 0) throw new ReelExportError('invalid_output', 'The encoder produced an empty file.')
    if (encoderRestarted) {
      throw new ReelExportError('encode_failed', 'The browser restarted the video encoder part-way through, so later frames would not play. Try again.')
    }

    const extension = support.container
    const mimeType = extension === 'mp4' ? 'video/mp4' : 'video/webm'
    const blob = new Blob([buffer], { type: mimeType })

    report('validating', frames, 0.96)
    const validation = await step(validateExport(blob, frames, fps, audioSource !== null), 'Reading the file back')
    if (!validation.ok) {
      throw new ReelExportError('invalid_output', `The exported file failed validation: ${validation.issues.join(' ')}`)
    }
    report('done', frames, 1)
    return {
      blob,
      mimeType,
      extension,
      frames,
      fps,
      width,
      height,
      durationMs: (frames / fps) * 1000,
      videoCodec: support.videoCodec,
      audioCodec,
      hasAudio: validation.hasAudioTrack,
      byteLength: blob.size,
      elapsedMs: now() - t0,
      validation,
      warnings,
    }
  } catch (e) {
    // released in the background: awaiting cancel() can hang on the very stall that brought us here
    if (output.state !== 'finalized' && output.state !== 'canceled') void output.cancel().catch(() => undefined)
    if (e instanceof ReelExportError) throw e
    if (signal?.aborted) throw new ReelExportError('cancelled', 'Export cancelled.', { cause: e })
    throw new ReelExportError('encode_failed', `Encoding failed: ${e instanceof Error ? e.message : String(e)}`, { cause: e })
  }
}
