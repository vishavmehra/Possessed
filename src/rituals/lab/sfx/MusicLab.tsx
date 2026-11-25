import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { audio, music, useAudioStatus, MUSIC_MOODS, MUSIC_MOOD_INFO, planMusic, renderMusicBed, type MusicMood } from '@/engine/audio'
import { auditionBuffer, peakDb } from '@/engine/audio/music'

const sticker =
  'border-[3px] border-bone rounded-[20px] shadow-[4px_4px_0_0_var(--color-bone)] transition-transform active:translate-x-[2px] active:translate-y-[2px] active:shadow-[2px_2px_0_0_var(--color-bone)] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ecto'

const LANES = ['fx', 'lead', 'arp', 'pad', 'bass', 'kick', 'snare', 'hat'] as const
const LANE_FILL: Record<(typeof LANES)[number], string> = {
  fx: 'fill-blood',
  lead: 'fill-ecto',
  arp: 'fill-ecto/60',
  pad: 'fill-violet',
  bass: 'fill-violet/70',
  kick: 'fill-candy',
  snare: 'fill-candy/70',
  hat: 'fill-bone/60',
}
const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B']

interface Raw {
  peakDb: number
  rmsDb: number
}
interface Rendered extends Raw {
  ms: number
  seconds: number
  frames: number
  sampleRate: number
}

const fmt = (db: number) => (db <= -90 ? '-inf' : db.toFixed(1))

function levels(buf: AudioBuffer): Raw {
  const chans = Array.from({ length: buf.numberOfChannels }, (_, c) => buf.getChannelData(c))
  let sum = 0
  let n = 0
  for (const d of chans) {
    for (let i = 0; i < d.length; i++) sum += d[i] * d[i]
    n += d.length
  }
  return { peakDb: peakDb(chans), rmsDb: 10 * Math.log10(Math.max(sum / Math.max(1, n), 1e-18)) }
}

export function MusicLab() {
  const status = useAudioStatus()
  const [mood, setMood] = useState<MusicMood>('spooky-fun')
  const [seed, setSeed] = useState(1)
  const [seconds, setSeconds] = useState(15)
  const [raw, setRaw] = useState<Partial<Record<MusicMood, Raw>>>({})
  const [rendered, setRendered] = useState<Rendered | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [note, setNote] = useState('')
  const audition = useRef<{ stop(): void } | null>(null)
  const livePlaying = useSyncExternalStore(music.subscribe, music.getPlaying, () => null)

  const plan = useMemo(() => planMusic(mood, seed, seconds), [mood, seed, seconds])

  // meter the raw (un-normalised) level of every mood once, so the live trims can be checked
  useEffect(() => {
    let cancelled = false
    if (typeof OfflineAudioContext === 'undefined') return
    void (async () => {
      for (const m of MUSIC_MOODS) {
        try {
          const buf = await renderMusicBed(m, 12, { seed: 1, sampleRate: 44100, normalizeDb: null })
          if (cancelled) return
          setRaw((p) => ({ ...p, [m]: levels(buf) }))
        } catch (e) {
          if (!cancelled) setError(e instanceof Error ? e.message : String(e))
          return
        }
      }
    })()
    return () => {
      cancelled = true
    }
  }, [])

  // never leave a bed running when leaving the page
  useEffect(
    () => () => {
      music.stop(300)
      audition.current?.stop()
    },
    [],
  )

  const playLive = () => {
    audition.current?.stop()
    const h = music.play(mood, { seed })
    setNote(h.active ? '' : `no-op: audio is ${audio.getStatus()}`)
  }

  const renderAndAudition = async () => {
    setBusy(true)
    setError(null)
    music.stop(200)
    audition.current?.stop()
    try {
      const t = performance.now()
      const buf = await renderMusicBed(mood, seconds, { seed })
      const ms = performance.now() - t
      setRendered({ ...levels(buf), ms, seconds: buf.duration, frames: buf.length, sampleRate: buf.sampleRate })
      const a = auditionBuffer(audio, buf)
      audition.current = a
      setNote(a ? '' : `rendered, but playback is a no-op: audio is ${audio.getStatus()}`)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  const stopAll = () => {
    music.stop(500)
    audition.current?.stop()
    audition.current = null
  }

  const W = 600
  const laneH = 9

  return (
    <div>
      <h2 className="font-display mt-10 text-xl">Music beds</h2>
      <p className="mt-1 max-w-2xl text-sm text-bone/60">
        Original procedural beds (seeded score, synthesised in the browser, no samples or borrowed melodies). Live preview is endless; reels call
        <span className="font-mono text-bone"> renderMusicBed(mood, seconds, {'{ seed }'})</span> for an exact-length AudioBuffer. Mute and the
        locked state apply to both: when audio is {status === 'running' ? 'running' : status}, {status === 'running' ? 'you will hear them' : 'they are no-ops'}.
      </p>

      <div className="mt-3 flex flex-wrap gap-3" role="group" aria-label="Music mood">
        {MUSIC_MOODS.map((m) => (
          <button
            key={m}
            type="button"
            aria-pressed={mood === m}
            onClick={() => setMood(m)}
            title={MUSIC_MOOD_INFO[m].description}
            className={`${sticker} px-4 py-2 text-left ${mood === m ? 'bg-violet' : 'bg-crypt'}`}
          >
            <span className="block font-mono text-xs uppercase tracking-widest">{MUSIC_MOOD_INFO[m].label}</span>
            <span className="block font-mono text-[10px] text-bone/60">
              {raw[m] ? `raw peak ${fmt(raw[m]!.peakDb)} · rms ${fmt(raw[m]!.rmsDb)} dB` : 'metering...'}
            </span>
          </button>
        ))}
      </div>
      <p className="mt-2 text-xs text-bone/60">{MUSIC_MOOD_INFO[mood].description}</p>

      <div className="mt-4 flex flex-wrap items-end gap-4">
        <label className="font-mono text-xs uppercase tracking-widest text-bone/70">
          Seed
          <input
            type="number"
            min={0}
            max={999999}
            value={seed}
            onChange={(e) => setSeed(Math.max(0, Math.floor(Number(e.target.value) || 0)))}
            className="ml-2 w-28 rounded-lg border-[3px] border-bone bg-void px-2 py-1 text-bone"
          />
        </label>
        <button type="button" onClick={() => setSeed(Math.floor(Math.random() * 1_000_000))} className={`${sticker} bg-crypt px-3 py-1.5 font-mono text-xs uppercase tracking-widest`}>
          Random seed
        </button>
        <label className="font-mono text-xs uppercase tracking-widest text-bone/70">
          Reel length
          <select value={seconds} onChange={(e) => setSeconds(Number(e.target.value))} className="ml-2 rounded-lg border-[3px] border-bone bg-void px-2 py-1 text-bone">
            {[8, 15, 30, 45].map((s) => (
              <option key={s} value={s}>
                {s} s
              </option>
            ))}
          </select>
        </label>
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={playLive}
          aria-pressed={livePlaying === mood}
          className={`${sticker} px-4 py-2 font-mono text-xs uppercase tracking-widest ${livePlaying === mood ? 'bg-ecto text-void' : 'bg-crypt'}`}
        >
          {livePlaying === mood ? 'Playing live' : 'Play live (endless)'}
        </button>
        <button type="button" onClick={() => void renderAndAudition()} disabled={busy} className={`${sticker} bg-crypt px-4 py-2 font-mono text-xs uppercase tracking-widest disabled:opacity-50`}>
          {busy ? 'Rendering...' : `Render ${seconds}s offline + audition`}
        </button>
        <button type="button" onClick={stopAll} className={`${sticker} bg-crypt px-4 py-2 font-mono text-xs uppercase tracking-widest`}>
          Stop
        </button>
        {note && <span className="font-mono text-[11px] text-candy">{note}</span>}
        {error && <span className="font-mono text-[11px] text-blood">{error}</span>}
      </div>

      <p className="mt-3 font-mono text-[11px] text-bone/60" aria-live="polite">
        plan: {plan.bpm} bpm · {plan.bars} bars · {plan.events.length} notes · root {NOTE_NAMES[plan.rootMidi % 12]} · {plan.scalePcs.length}-note scale
        {rendered && (
          <>
            {' '}
            · render: <span className="text-ecto">{rendered.seconds.toFixed(2)} s</span> / {rendered.frames} frames @ {rendered.sampleRate} Hz in {rendered.ms.toFixed(0)} ms · peak{' '}
            <span className="text-ecto">{fmt(rendered.peakDb)} dBFS</span> · rms {fmt(rendered.rmsDb)} dB
          </>
        )}
      </p>

      <svg viewBox={`0 0 ${W} ${LANES.length * laneH + 4}`} className="mt-2 w-full max-w-3xl rounded-[12px] border-[3px] border-bone bg-void" role="img" aria-label={`Score overview: ${plan.events.length} notes over ${seconds} seconds`}>
        {plan.events
          .filter((e) => e.track !== 'pump')
          .map((e, i) => (
          <rect
            key={i}
            x={(e.t / plan.durationSec) * W}
            y={2 + LANES.indexOf(e.track as (typeof LANES)[number]) * laneH}
            width={Math.max(1.2, (Math.min(e.dur, 1) / plan.durationSec) * W)}
            height={laneH - 2}
            className={LANE_FILL[e.track as (typeof LANES)[number]]}
          />
          ))}
      </svg>
      <p className="mt-1 font-mono text-[10px] uppercase tracking-widest text-bone/40">lanes: fx · lead · arp · pad · bass · kick · snare · hat</p>
    </div>
  )
}
