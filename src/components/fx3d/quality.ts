/**
 * Adaptive quality for every 3D scene (CLAUDE.md §13, docs/04 §18.2, docs/10 §6).
 * detectTier: capability heuristics → initial tier. FpsGovernor: rolling FPS window → one-way downgrades.
 * useQualityTier(): the effective settings, shared by all scenes. Pure parts are DOM-free and unit-tested.
 */
import { create } from 'zustand'

export type QualityTier = 'high' | 'mid' | 'low'

export interface QualitySettings {
  tier: QualityTier
  /** Canvas dpr range; the cap is the important part (1.75 / 1.25 / 1) */
  dpr: [number, number]
  /** multiplier for particle counts */
  particleScale: number
  /** multiplier for smoke billboard counts */
  smokeScale: number
  /** post-processing (bloom, grain, vignette, glitch) — off on low */
  postfx: boolean
  /**
   * MSAA samples inside the post-processing composer. 0 everywhere: composer MSAA rendered a black frame on
   * Intel UHD / ANGLE D3D11 (which reports 16× support). High tier supersamples instead (dpr min 1.25).
   */
  multisampling: number
  /** fake volumetric light shafts in LabAtmosphere */
  shafts: number
  /** Blender lab props behind the stage (LabDressing): none = skip entirely, lite = fewer props and lights */
  dressing: 'none' | 'lite' | 'full'
}

export const QUALITY: Record<QualityTier, QualitySettings> = {
  high: { tier: 'high', dpr: [1.25, 1.75], particleScale: 1, smokeScale: 1, postfx: true, multisampling: 0, shafts: 3, dressing: 'full' },
  mid: { tier: 'mid', dpr: [1, 1.25], particleScale: 0.55, smokeScale: 0.6, postfx: true, multisampling: 0, shafts: 2, dressing: 'lite' },
  low: { tier: 'low', dpr: [1, 1], particleScale: 0.3, smokeScale: 0.35, postfx: false, multisampling: 0, shafts: 1, dressing: 'none' },
}

const LOWER: Record<QualityTier, QualityTier> = { high: 'mid', mid: 'low', low: 'low' }
export const isTier = (v: unknown): v is QualityTier => v === 'high' || v === 'mid' || v === 'low'

export interface DeviceInfo {
  dpr: number
  cores?: number
  memoryGB?: number
  mobile: boolean
  /** unmasked GPU renderer string when the browser exposes it */
  renderer?: string
  saveData?: boolean
  webgl?: boolean
}

/** Capability heuristic. Deliberately conservative: the FPS governor only ever moves down. */
export function detectTier(d: DeviceInfo): QualityTier {
  const r = (d.renderer ?? '').toLowerCase()
  if (d.webgl === false || d.saveData) return 'low'
  if (/swiftshader|llvmpipe|softpipe|software|basic render/.test(r)) return 'low'
  const mem = d.memoryGB ?? 8
  const cores = d.cores ?? 8
  if (d.mobile) {
    if (mem <= 3 || cores <= 4 || /mali-[4t]|adreno \(tm\) [3-5]\d\d|powervr|sgx/.test(r)) return 'low'
    return 'mid'
  }
  if (mem <= 4 || cores <= 4) return 'mid'
  if (/intel/.test(r) && !/\barc\b/.test(r)) return 'mid'
  return 'high'
}

export type GovernorVerdict = 'measuring' | 'ok' | 'downgrade'

/**
 * Rolling FPS window. Feed every frame delta; a window averaging below `minFps` returns 'downgrade',
 * then a grace period lets the new tier settle (shader compiles, dpr resize) before measuring again.
 * Pauses longer than 1 s (hidden tab, breakpoint) restart the window instead of counting as slowness.
 */
export class FpsGovernor {
  lastFps = 0
  private acc = 0
  private frames = 0
  private skip: number

  constructor(
    readonly windowMs = 3000,
    readonly minFps = 40,
    readonly graceMs = 2000,
  ) {
    this.skip = graceMs
  }

  sample(dtMs: number): GovernorVerdict {
    if (!(dtMs > 0) || dtMs > 1000) {
      this.acc = this.frames = 0
      return 'measuring'
    }
    if (this.skip > 0) {
      this.skip -= dtMs
      return 'measuring'
    }
    this.acc += dtMs
    this.frames++
    if (this.acc < this.windowMs) return 'measuring'
    this.lastFps = (this.frames * 1000) / this.acc
    this.acc = this.frames = 0
    if (this.lastFps >= this.minFps) return 'ok'
    this.skip = this.graceMs
    return 'downgrade'
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Browser glue (guarded so the module stays importable in node tests)

let probe: { webgl2: boolean; renderer: string } | null = null

/**
 * One throwaway WebGL2 context per page, read once: does it exist, and the GPU name. hasWebGL() asks the same question,
 * and creating a context costs tens of milliseconds of main thread on an integrated GPU.
 */
export function probeWebGL2(): { webgl2: boolean; renderer: string } {
  if (probe) return probe
  let renderer = ''
  let webgl2 = false
  try {
    const gl = document.createElement('canvas').getContext('webgl2')
    if (gl) {
      webgl2 = true
      renderer = String(gl.getParameter(gl.RENDERER))
      // Chrome reports a generic "WebKit WebGL"; the debug extension has the real GPU name
      if (/webkit|mozilla/i.test(renderer)) {
        const ext = gl.getExtension('WEBGL_debug_renderer_info')
        if (ext) renderer = String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL))
      }
      gl.getExtension('WEBGL_lose_context')?.loseContext()
    }
  } catch {
    webgl2 = false
  }
  return (probe = { webgl2, renderer })
}

export function readDeviceInfo(): DeviceInfo {
  const nav = navigator as Navigator & { deviceMemory?: number; connection?: { saveData?: boolean } }
  const { webgl2: webgl, renderer } = probeWebGL2()
  return {
    dpr: window.devicePixelRatio || 1,
    cores: nav.hardwareConcurrency,
    memoryGB: nav.deviceMemory,
    mobile: /Android|iPhone|iPad|iPod|Mobile/i.test(nav.userAgent) || (nav.maxTouchPoints > 1 && /Macintosh/.test(nav.userAgent)),
    renderer,
    saveData: nav.connection?.saveData === true,
    webgl,
  }
}

interface QualityState {
  detected: QualityTier
  /** GPU string the detection saw (shown in /lab/fx) */
  renderer: string
  /** after FPS-governor downgrades */
  runtime: QualityTier | null
  /** manual override (lab / settings / `?fxTier=high`), beats detection and the governor */
  override: QualityTier | null
  /** last measured window FPS (0 = not measured yet) */
  fps: number
  setOverride: (t: QualityTier | null) => void
  downgrade: () => void
  setFps: (fps: number) => void
}

function initial(): Pick<QualityState, 'detected' | 'renderer' | 'override'> {
  if (typeof window === 'undefined') return { detected: 'mid', renderer: '', override: null }
  const info = readDeviceInfo()
  const fromUrl = new URLSearchParams(window.location.search).get('fxTier')
  return { detected: detectTier(info), renderer: info.renderer ?? '', override: isTier(fromUrl) ? fromUrl : null }
}

export const useQuality = create<QualityState>()((set, get) => ({
  ...initial(),
  runtime: null,
  fps: 0,
  setOverride: (override) => set({ override, runtime: null }),
  downgrade: () => {
    const s = get()
    if (s.override) return
    set({ runtime: LOWER[s.runtime ?? s.detected] })
  },
  setFps: (fps) => set({ fps: Math.round(fps) }),
}))

export const effectiveTier = (s: Pick<QualityState, 'override' | 'runtime' | 'detected'>): QualityTier =>
  s.override ?? s.runtime ?? s.detected

/** The settings every scene should obey. Re-renders only when the tier changes. */
export function useQualityTier(): QualitySettings {
  return QUALITY[useQuality(effectiveTier)]
}
