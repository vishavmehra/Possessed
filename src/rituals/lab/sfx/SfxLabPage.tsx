import { Volume2, VolumeX } from 'lucide-react'
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import {
  SCENES,
  SCENE_NAMES,
  SFX_DEFS,
  SFX_NAMES,
  SoundUnlock,
  ambience,
  audio,
  semitoneRatio,
  sfx,
  useAudioStatus,
  type AudioStatus,
  type SceneName,
  type SfxCategory,
  type SfxHandle,
  type SfxName,
} from '@/engine/audio'
import { measureScene, measureSfx, type Measurement } from '@/engine/audio/measure'
import { useSession } from '@/state/session'
import { MusicLab } from './MusicLab'

const CATEGORY_ORDER: { id: SfxCategory; title: string }[] = [
  { id: 'ritual', title: 'Rituals' },
  { id: 'creature', title: 'Creature' },
  { id: 'storm', title: 'Storm' },
  { id: 'machine', title: 'Machinery' },
  { id: 'ui', title: 'Interface' },
  { id: 'meter', title: 'Possession meter' },
]

const STATUS_COPY: Record<AudioStatus, { label: string; hint: string; tone: string }> = {
  locked: { label: 'Locked', hint: 'Click or press any key anywhere - browsers only start audio after a gesture.', tone: 'border-candy text-candy' },
  running: { label: 'Running', hint: 'Audio context is live.', tone: 'border-ecto text-ecto' },
  muted: { label: 'Muted', hint: 'Mute is on: every sound is a no-op and the context is suspended.', tone: 'border-blood text-blood' },
  suspended: { label: 'Suspended', hint: 'Tab hidden or interrupted by the OS. It resumes on the next gesture.', tone: 'border-violet text-violet' },
  unsupported: { label: 'Unsupported', hint: 'Web Audio is not available in this browser. The app stays fully usable in silence.', tone: 'border-blood text-blood' },
}

const sticker =
  'border-[3px] border-bone rounded-[20px] shadow-[4px_4px_0_0_var(--color-bone)] transition-transform active:translate-x-[2px] active:translate-y-[2px] active:shadow-[2px_2px_0_0_var(--color-bone)] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ecto'

const IDLE = 'bg-crypt'
const fmtDb = (db: number) => (db <= -90 ? '-inf' : db.toFixed(1))

function levelTone(m: Measurement | undefined): string {
  if (!m) return 'text-bone/40'
  if (m.peakDb > -3) return 'text-blood'
  if (m.peakDb < -42) return 'text-candy'
  return 'text-ecto'
}

function Meter({ m }: { m: Measurement | undefined }) {
  const pct = m ? Math.max(0, Math.min(100, ((m.peakDb + 48) / 48) * 100)) : 0
  return (
    <div className="mt-2 flex items-center gap-2" aria-hidden={!m}>
      <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-void">
        <div className={`h-full rounded-full ${m && m.peakDb > -3 ? 'bg-blood' : 'bg-ecto'}`} style={{ width: `${pct}%` }} />
      </div>
      <span className={`font-mono text-[10px] tabular-nums ${levelTone(m)}`}>
        {m ? `${fmtDb(m.peakDb)} dB${m.lengthSec !== null ? ` · ${m.lengthSec.toFixed(2)}s` : ' · loop'}` : 'metering...'}
      </span>
    </div>
  )
}

export default function SfxLabPage() {
  const status = useAudioStatus()
  const muted = useSession((s) => s.muted)
  const toggleMuted = useSession((s) => s.toggleMuted)

  const [override, setOverride] = useState(false)
  const [intensity, setIntensity] = useState(0.8)
  const [semitones, setSemitones] = useState(0)
  const [pan, setPan] = useState(0)
  const [volume, setVolume] = useState(() => audio.getMasterVolume())
  const [speaking, setSpeaking] = useState(false)
  const [lastPlayed, setLastPlayed] = useState<string>('-')
  const [meters, setMeters] = useState<Partial<Record<SfxName, Measurement>>>({})
  const [sceneMeters, setSceneMeters] = useState<Partial<Record<SceneName, Measurement>>>({})
  const [metering, setMetering] = useState(false)
  const [meterError, setMeterError] = useState<string | null>(null)

  const playing = useSyncExternalStore(ambience.subscribe, ambience.getPlaying, () => null)
  const [wanted, setWanted] = useState<SceneName | null>(null)

  const hum = useRef<SfxHandle | null>(null)
  const [humOn, setHumOn] = useState(false)
  const [humLevel, setHumLevel] = useState(0.4)

  // Hold the requested ambience scene for as long as this page is mounted.
  useEffect(() => {
    if (!wanted) return
    return ambience.acquire(wanted)
  }, [wanted])

  // Duck while "speaking".
  useEffect(() => {
    if (!speaking) return
    return audio.duck('lab-speech', { depth: 0.6 })
  }, [speaking])

  // Stop the hum when leaving the page.
  useEffect(() => () => hum.current?.stop(200), [])

  const runMeters = useCallback(async () => {
    if (typeof OfflineAudioContext === 'undefined') {
      setMeterError('OfflineAudioContext unavailable: level metering skipped.')
      return
    }
    setMetering(true)
    setMeterError(null)
    try {
      for (const n of SFX_NAMES) {
        const m = await measureSfx(n)
        setMeters((prev) => ({ ...prev, [n]: m }))
      }
      for (const n of SCENE_NAMES) {
        const m = await measureScene(n)
        setSceneMeters((prev) => ({ ...prev, [n]: m }))
      }
    } catch (e) {
      setMeterError(e instanceof Error ? e.message : String(e))
    } finally {
      setMetering(false)
    }
  }, [])

  useEffect(() => {
    void runMeters()
  }, [runMeters])

  const play = (name: SfxName) => {
    const h = sfx.play(name, { intensity: override ? intensity : undefined, pitch: semitoneRatio(semitones), pan })
    setLastPlayed(`${name}${h.active ? '' : '  (no-op: ' + audio.getStatus() + ')'}`)
  }

  const toggleHum = () => {
    if (humOn) {
      hum.current?.stop(800)
      hum.current = null
      setHumOn(false)
    } else {
      hum.current = sfx.play('ritualHum', { intensity: humLevel })
      setHumOn(hum.current.active)
      if (!hum.current.active) setLastPlayed(`ritualHum  (no-op: ${audio.getStatus()})`)
    }
  }

  const copy = STATUS_COPY[status]

  return (
    <section className="mx-auto max-w-5xl px-4 py-8 sm:px-6">
      <SoundUnlock />

      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="font-mono text-xs uppercase tracking-[0.3em] text-bone/60">Lab · Sfx</p>
          <h1 className="font-display mt-2 text-3xl sm:text-4xl">Sound sandbox</h1>
          <p className="mt-2 max-w-xl text-sm text-bone/70">
            Every sound is synthesised in the browser (oscillators, noise, filters, generated reverb). No samples, no licences.
            Sound is never the only signal: every cue here is paired with a visible state.
          </p>
        </div>

        <div className="flex items-center gap-3">
          <div role="status" aria-live="polite" className={`rounded-full border-[3px] px-4 py-1.5 font-mono text-xs uppercase tracking-widest ${copy.tone}`}>
            {copy.label}
          </div>
          <button
            type="button"
            onClick={toggleMuted}
            aria-pressed={muted}
            className={`${sticker} ${IDLE} flex items-center gap-2 px-4 py-2 font-mono text-xs uppercase tracking-widest ${muted ? 'text-blood' : 'text-bone'}`}
          >
            {muted ? <VolumeX size={16} aria-hidden /> : <Volume2 size={16} aria-hidden />}
            {muted ? 'Unmute' : 'Mute'}
          </button>
        </div>
      </header>

      <p className="mt-3 font-mono text-xs text-bone/60">{copy.hint}</p>

      {/* Controls */}
      <div className={`${sticker} ${IDLE} mt-6 grid gap-5 p-5 sm:grid-cols-2 lg:grid-cols-4`}>
        <label className="block font-mono text-xs uppercase tracking-widest text-bone/70">
          Master volume <span className="text-ecto">{Math.round(volume * 100)}%</span>
          <input
            type="range"
            min={0}
            max={1}
            step={0.01}
            value={volume}
            onChange={(e) => {
              const v = Number(e.target.value)
              setVolume(v)
              audio.setMasterVolume(v)
            }}
            className="mt-2 block w-full accent-[#b6ff3b]"
          />
        </label>
        <div className="block font-mono text-xs uppercase tracking-widest text-bone/70">
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={override} onChange={(e) => setOverride(e.target.checked)} className="accent-[#b6ff3b]" />
            Override intensity {override && <span className="text-ecto">{intensity.toFixed(2)}</span>}
          </label>
          <input
            type="range"
            aria-label="Intensity"
            min={0}
            max={1}
            step={0.01}
            value={intensity}
            disabled={!override}
            onChange={(e) => setIntensity(Number(e.target.value))}
            className="mt-2 block w-full accent-[#b6ff3b] disabled:opacity-30"
          />
        </div>
        <label className="block font-mono text-xs uppercase tracking-widest text-bone/70">
          Pitch <span className="text-ecto">{semitones > 0 ? '+' : ''}{semitones} st</span>
          <input type="range" min={-12} max={12} step={1} value={semitones} onChange={(e) => setSemitones(Number(e.target.value))} className="mt-2 block w-full accent-[#b6ff3b]" />
        </label>
        <label className="block font-mono text-xs uppercase tracking-widest text-bone/70">
          Pan <span className="text-ecto">{pan.toFixed(2)}</span>
          <input type="range" min={-1} max={1} step={0.05} value={pan} onChange={(e) => setPan(Number(e.target.value))} className="mt-2 block w-full accent-[#b6ff3b]" />
        </label>
      </div>
      <p className="mt-2 font-mono text-[11px] text-bone/50">
        Last: <span className="text-bone/80">{lastPlayed}</span> · levels are rendered offline through the same builders and bus gains, before the master compressor, at
        default volume.{' '}
        <button type="button" onClick={() => void runMeters()} disabled={metering} className="underline decoration-ecto underline-offset-4 disabled:opacity-40">
          {metering ? 'metering...' : 're-meter'}
        </button>
        {meterError && <span className="ml-2 text-blood">{meterError}</span>}
      </p>

      {/* Ambience */}
      <h2 className="font-display mt-10 text-xl">Ambience</h2>
      <p className="mt-1 text-sm text-bone/60">
        Requested: <span className="font-mono text-bone">{wanted ?? 'none'}</span> · playing: <span className="font-mono text-ecto">{playing ?? 'none'}</span>. Scenes crossfade, stop when the tab is hidden,
        and wait for unlock.
      </p>
      <div className="mt-3 flex flex-wrap gap-3" role="group" aria-label="Ambience scene">
        <button type="button" aria-pressed={wanted === null} onClick={() => setWanted(null)} className={`${sticker} px-4 py-2 font-mono text-xs uppercase tracking-widest ${wanted === null ? 'bg-bone text-void' : IDLE}`}>
          Off
        </button>
        {SCENE_NAMES.map((n) => (
          <button
            key={n}
            type="button"
            aria-pressed={wanted === n}
            onClick={() => setWanted(n)}
            className={`${sticker} px-4 py-2 text-left ${wanted === n ? 'bg-violet' : IDLE}`}
            title={SCENES[n].description}
          >
            <span className="block font-mono text-xs uppercase tracking-widest">{n}</span>
            <span className={`block font-mono text-[10px] ${levelTone(sceneMeters[n])}`}>
              {sceneMeters[n] ? `rms ${fmtDb(sceneMeters[n]!.rmsDb)} · peak ${fmtDb(sceneMeters[n]!.peakDb)} dB` : 'metering...'}
            </span>
          </button>
        ))}
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <button
          type="button"
          aria-pressed={speaking}
          onClick={() => setSpeaking((s) => !s)}
          className={`${sticker} px-4 py-2 font-mono text-xs uppercase tracking-widest ${speaking ? 'bg-ecto text-void' : IDLE}`}
        >
          {speaking ? 'Creature speaking (ducking)' : 'Simulate creature speaking'}
        </button>
        <span className="font-mono text-[11px] text-bone/50">ambience dips ~60%, sfx ~30%, and recovers when released (auto-releases after 20 s)</span>
      </div>

      {/* Loop */}
      <h2 className="font-display mt-10 text-xl">Loop</h2>
      <div className="mt-3 flex flex-wrap items-center gap-4">
        <button type="button" aria-pressed={humOn} onClick={toggleHum} className={`${sticker} px-4 py-2 text-left ${humOn ? 'bg-violet' : IDLE}`}>
          <span className="block font-mono text-xs uppercase tracking-widest">ritualHum {humOn ? '(on)' : '(off)'}</span>
          <span className={`block font-mono text-[10px] ${levelTone(meters.ritualHum)}`}>{meters.ritualHum ? `${fmtDb(meters.ritualHum.peakDb)} dB peak, 2 s render` : 'metering...'}</span>
        </button>
        <label className="font-mono text-xs uppercase tracking-widest text-bone/70">
          Charge <span className="text-ecto">{humLevel.toFixed(2)}</span>
          <input
            type="range"
            min={0}
            max={1}
            step={0.01}
            value={humLevel}
            onChange={(e) => {
              const v = Number(e.target.value)
              setHumLevel(v)
              hum.current?.setIntensity(v)
            }}
            className="ml-3 w-48 align-middle accent-[#b6ff3b]"
          />
        </label>
      </div>

      <MusicLab />

      {/* One-shots */}
      {CATEGORY_ORDER.map(({ id, title }) => {
        const names = SFX_NAMES.filter((n) => SFX_DEFS[n].category === id && SFX_DEFS[n].kind === 'oneshot')
        if (!names.length) return null
        return (
          <div key={id}>
            <h2 className="font-display mt-10 text-xl">{title}</h2>
            <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {names.map((n) => (
                <button key={n} type="button" onClick={() => play(n)} className={`${sticker} ${IDLE} p-4 text-left hover:bg-[#1f1b2b]`} title={SFX_DEFS[n].description}>
                  <span className="block font-sans text-sm font-semibold">{SFX_DEFS[n].label}</span>
                  <span className="block font-mono text-[10px] uppercase tracking-widest text-bone/50">{n}</span>
                  <span className="mt-1 block text-xs text-bone/60">{SFX_DEFS[n].description}</span>
                  <Meter m={meters[n]} />
                </button>
              ))}
            </div>
          </div>
        )
      })}
    </section>
  )
}
