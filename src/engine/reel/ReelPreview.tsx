import { useCallback, useEffect, useRef, useState } from 'react'
import { Pause, Play, RotateCcw, Volume2, VolumeX } from 'lucide-react'
import { useSession } from '@/state/session'
import { ensureReelFonts } from './fonts'
import { renderFrame, type Ctx2D } from './renderer'
import { frameTimeMs } from './timing'
import { REEL_H, REEL_W } from './types'
import type { ReelPlan } from './types'

export interface ReelPreviewProps {
  plan: ReelPlan
  /** mixed soundtrack to play along with the picture (optional; muted state comes from useSession) */
  audio?: AudioBuffer | null
  /** internal canvas width in px (height follows 9:16). The element itself scales with CSS. */
  resolution?: number
  /** max CSS width of the player */
  maxWidth?: number
  autoPlay?: boolean
  loop?: boolean
  className?: string
  onTimeChange?: (tMs: number) => void
}

const fmt = (ms: number) => {
  const s = Math.max(0, ms) / 1000
  return `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, '0')}`
}

/**
 * Canvas + transport. Uses the SAME renderFrame as the MP4 exporter; when paused or scrubbing the time snaps to
 * the export frame grid, so what you see is exactly frame N of the file.
 */
export function ReelPreview({ plan, audio = null, resolution = 540, maxWidth = 420, autoPlay = false, loop = true, className, onTimeChange }: ReelPreviewProps) {
  const total = plan.timeline.totalMs
  const fps = plan.timeline.fps
  const muted = useSession((s) => s.muted)
  const toggleMuted = useSession((s) => s.toggleMuted)

  const canvasRef = useRef<HTMLCanvasElement>(null)
  const tRef = useRef(0)
  const rafRef = useRef(0)
  const playingRef = useRef(false)
  const lastUiRef = useRef(0)
  const audioRef = useRef<{ ctx: AudioContext; src: AudioBufferSourceNode | null; gain: GainNode } | null>(null)
  const [t, setT] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [fontsReady, setFontsReady] = useState(false)

  const width = Math.max(180, Math.round(resolution / 2) * 2)
  const height = Math.round((width * REEL_H) / REEL_W / 2) * 2

  const draw = useCallback(
    (ms: number) => {
      const ctx = canvasRef.current?.getContext('2d') as Ctx2D | null
      if (ctx) renderFrame(ctx, ms, plan)
    },
    [plan],
  )

  const stopAudio = useCallback(() => {
    const a = audioRef.current
    if (a?.src) {
      try {
        a.src.stop()
      } catch {
        /* already stopped */
      }
      a.src.disconnect()
      a.src = null
    }
  }, [])

  const startAudio = useCallback(
    (fromMs: number) => {
      stopAudio()
      if (!audio) return
      try {
        if (!audioRef.current) {
          const ctx = new AudioContext()
          const gain = ctx.createGain()
          gain.connect(ctx.destination)
          audioRef.current = { ctx, src: null, gain }
        }
        const a = audioRef.current
        void a.ctx.resume()
        const src = a.ctx.createBufferSource()
        src.buffer = audio
        src.connect(a.gain)
        src.start(0, Math.min(fromMs / 1000, Math.max(0, audio.duration - 0.01)))
        a.src = src
      } catch {
        /* audio is a nicety in the preview; picture still plays */
      }
    },
    [audio, stopAudio],
  )

  useEffect(() => {
    if (audioRef.current) audioRef.current.gain.gain.value = muted ? 0 : 1
  }, [muted])

  const commit = useCallback(
    (ms: number, force = false) => {
      tRef.current = ms
      draw(ms)
      const nowTs = performance.now()
      if (force || nowTs - lastUiRef.current > 60) {
        lastUiRef.current = nowTs
        setT(ms)
        onTimeChange?.(ms)
      }
    },
    [draw, onTimeChange],
  )

  const pause = useCallback(() => {
    playingRef.current = false
    cancelAnimationFrame(rafRef.current)
    stopAudio()
    setPlaying(false)
    // snap to the export frame grid
    const snapped = frameTimeMs(Math.round((tRef.current * fps) / 1000), fps)
    commit(Math.min(snapped, total), true)
  }, [commit, fps, stopAudio, total])

  const play = useCallback(() => {
    if (playingRef.current) return
    if (tRef.current >= total - 1) tRef.current = 0
    playingRef.current = true
    setPlaying(true)
    let base = tRef.current
    let startWall = performance.now()
    let lastFrame = -1
    startAudio(base)
    const tick = (nowTs: number) => {
      if (!playingRef.current) return
      let ms = base + (nowTs - startWall)
      if (ms >= total) {
        if (loop) {
          base = 0
          startWall = nowTs
          ms = 0
          lastFrame = -1
          startAudio(0)
        } else {
          commit(total, true)
          playingRef.current = false
          stopAudio()
          setPlaying(false)
          return
        }
      }
      // fixed fps: show exactly frame N of the export, redraw only when the frame index changes (no 60 Hz over-draw)
      const f = Math.floor((ms * fps) / 1000)
      if (f !== lastFrame) {
        lastFrame = f
        commit(frameTimeMs(f, fps))
      }
      rafRef.current = requestAnimationFrame(tick)
    }
    rafRef.current = requestAnimationFrame(tick)
  }, [commit, fps, loop, startAudio, stopAudio, total])

  // fonts, first frame, plan changes
  useEffect(() => {
    let alive = true
    void ensureReelFonts().then(() => alive && setFontsReady(true))
    return () => {
      alive = false
    }
  }, [])

  useEffect(() => {
    playingRef.current = false
    cancelAnimationFrame(rafRef.current)
    stopAudio()
    setPlaying(false)
    commit(Math.min(tRef.current, total), true)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [plan, fontsReady])

  useEffect(() => {
    if (autoPlay && fontsReady) play()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoPlay, fontsReady])

  useEffect(
    () => () => {
      playingRef.current = false
      cancelAnimationFrame(rafRef.current)
      stopAudio()
      void audioRef.current?.ctx.close().catch(() => undefined)
      audioRef.current = null
    },
    [stopAudio],
  )

  const onScrub = (e: React.ChangeEvent<HTMLInputElement>) => {
    const wasPlaying = playingRef.current
    if (wasPlaying) {
      playingRef.current = false
      cancelAnimationFrame(rafRef.current)
      stopAudio()
      setPlaying(false)
    }
    const f = Math.round((Number(e.target.value) * fps) / 1000)
    commit(Math.min(total, frameTimeMs(f, fps)), true)
  }

  const frame = Math.min(plan.timeline.frames, Math.round((t * fps) / 1000))

  return (
    <div className={className} style={{ maxWidth }}>
      <div
        className="relative w-full overflow-hidden rounded-[20px] border-[3px] border-bone bg-void shadow-[8px_8px_0_0_var(--color-violet)]"
        style={{ aspectRatio: `${REEL_W} / ${REEL_H}` }}
      >
        <canvas
          ref={canvasRef}
          width={width}
          height={height}
          className="block h-full w-full"
          role="img"
          aria-label={`Reel preview: ${plan.script.title}`}
        />
      </div>

      <div className="mt-4 flex items-center gap-3">
        <button
          type="button"
          onClick={playing ? pause : play}
          aria-label={playing ? 'Pause reel' : 'Play reel'}
          className="grid h-12 w-12 shrink-0 place-items-center rounded-full border-[3px] border-bone bg-ecto text-void shadow-[4px_4px_0_0_var(--color-bone)] transition-transform active:translate-x-[2px] active:translate-y-[2px] active:shadow-[2px_2px_0_0_var(--color-bone)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-violet"
        >
          {playing ? <Pause size={20} strokeWidth={3} /> : <Play size={20} strokeWidth={3} className="translate-x-[1px]" />}
        </button>
        <button
          type="button"
          onClick={() => {
            pause()
            commit(0, true)
          }}
          aria-label="Back to start"
          className="grid h-10 w-10 shrink-0 place-items-center rounded-full border-[3px] border-bone/70 text-bone transition-colors hover:border-bone focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-violet"
        >
          <RotateCcw size={16} strokeWidth={2.5} />
        </button>
        <button
          type="button"
          onClick={toggleMuted}
          aria-pressed={muted}
          aria-label={muted ? 'Unmute preview audio' : 'Mute preview audio'}
          disabled={!audio}
          title={audio ? undefined : 'No soundtrack mixed yet'}
          className="grid h-10 w-10 shrink-0 place-items-center rounded-full border-[3px] border-bone/70 text-bone transition-colors hover:border-bone focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-violet disabled:opacity-40"
        >
          {muted ? <VolumeX size={16} strokeWidth={2.5} /> : <Volume2 size={16} strokeWidth={2.5} />}
        </button>
        <p className="ml-auto font-mono text-xs tabular-nums text-bone/80" aria-live="off">
          {fmt(t)} / {fmt(total)}
          <span className="block text-[10px] text-bone/50">
            frame {frame}/{plan.timeline.frames} @ {fps} fps
          </span>
        </p>
      </div>

      <input
        type="range"
        min={0}
        max={total}
        step={1000 / fps}
        value={t}
        onChange={onScrub}
        aria-label="Scrub reel"
        aria-valuetext={`${fmt(t)} of ${fmt(total)}`}
        className="mt-3 h-2 w-full cursor-pointer accent-[var(--color-ecto)]"
      />
    </div>
  )
}

export default ReelPreview
