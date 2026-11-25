import { Moon, Pause, Play, Square, Volume2, VolumeX } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Chip } from '@/components/ui/Chip'
import { Panel } from '@/components/ui/Panel'
import { SectionHeading } from '@/components/ui/SectionHeading'
import { StickerButton } from '@/components/ui/StickerButton'
import { VISEME_IDS, type VisemeId, type VisemeTimeline } from '@/engine/contracts'
import { createSpeech, getLanguageSupport, planText, stopAllSpeech, useHdVoice, voiceFor, type LanguageSupport, type SyncQuality, type VoiceHandle, type VoiceState } from '@/engine/voice'
import { useSession } from '@/state/session'
import { PERSONALITY_LIST } from '@shared/personalities'
import { LANGUAGES, type Language, type PersonalityId } from '@shared/schemas'
import { HdVoicePanel } from './HdVoicePanel'
import { MicPanel } from './MicPanel'
import { MouthSvg } from './MouthSvg'

type EngineChoice = 'auto' | 'webspeech' | 'kokoro' | 'silent'

const DEFAULT_TEXT: Record<Language, string> = {
  en: 'Hello, mortal. I am your ketchup bottle, and I have been waiting for you. Ask me anything, but be gentle.',
  hinglish: 'Namaste, insaan. Main tumhari ketchup ki bottle hoon, aur main kabse tumhara intezaar kar rahi thi. Kuch bhi pucho!',
  hi: 'नमस्ते, इंसान। मैं तुम्हारी केचप की बोतल हूँ, और मैं कब से तुम्हारा इंतज़ार कर रही थी।',
}
const LANGUAGE_LABEL: Record<Language, string> = { en: 'English', hi: 'Hindi', hinglish: 'Hinglish' }

const VISEME_COLOR: Record<VisemeId, string> = {
  rest: 'var(--color-tomb)',
  closed: 'var(--color-violet)',
  open: 'var(--color-ecto)',
  wide: 'var(--color-candy)',
  round: 'var(--color-blood)',
  narrow: 'color-mix(in oklab, var(--color-bone) 45%, var(--color-void))',
  teeth: 'var(--color-bone)',
  smile: 'color-mix(in oklab, var(--color-ecto) 55%, var(--color-bone))',
  frown: 'color-mix(in oklab, var(--color-blood) 55%, var(--color-void))',
}

const SYNC_COPY: Record<SyncQuality, { label: string; tone: 'ecto' | 'candy' | 'violet'; detail: string }> = {
  'audio-aligned': { label: 'audio-aligned', tone: 'ecto', detail: 'visemes laid into the measured speech of the real audio; mouth opening follows its loudness' },
  'boundary-anchored': { label: 'boundary-anchored', tone: 'ecto', detail: 'visemes re-timed live from the voice’s word-boundary events' },
  estimated: { label: 'estimated', tone: 'candy', detail: 'text-derived visemes paced by a speaking-rate model; NOT audio-synchronised' },
}

const STATE_TONE = { idle: 'neutral', generating: 'candy', ready: 'violet', playing: 'ecto', paused: 'violet', ended: 'neutral', stopped: 'neutral', error: 'blood' } as const

const FIELD =
  'w-full rounded-panel border border-slab bg-void px-3 py-2 font-sans text-bone placeholder:text-ash/60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ecto'
const LABEL = 'block font-mono text-xs uppercase tracking-[0.18em] text-ash'

function TimelineBar({ timeline, durationMs, playheadMs }: { timeline: VisemeTimeline | null; durationMs: number; playheadMs: number }) {
  const total = Math.max(1, durationMs)
  return (
    <div>
      <div
        className="relative h-14 overflow-hidden rounded-panel border-2 border-bone/70 bg-void"
        role="img"
        aria-label={`Viseme timeline, ${timeline?.length ?? 0} segments over ${(total / 1000).toFixed(2)} seconds`}
      >
        {timeline?.map((k, i) => (
          <div
            key={i}
            title={`${k.viseme} · ${Math.round(k.startMs)}–${Math.round(k.endMs)} ms${k.wordIndex >= 0 ? ` · word ${k.wordIndex}` : ' · pause'}`}
            className="absolute inset-y-0 border-r border-void/60"
            style={{ left: `${(k.startMs / total) * 100}%`, width: `${((k.endMs - k.startMs) / total) * 100}%`, background: VISEME_COLOR[k.viseme] }}
          />
        ))}
        {playheadMs >= 0 && <div className="absolute inset-y-0 w-0.5 bg-bone shadow-[0_0_0_1px_var(--color-void)]" style={{ left: `${Math.min(100, (playheadMs / total) * 100)}%` }} />}
      </div>
      <ul className="mt-2 flex flex-wrap gap-x-3 gap-y-1" aria-label="Viseme colour key">
        {VISEME_IDS.map((v) => (
          <li key={v} className="flex items-center gap-1.5 font-mono text-[11px] text-ash">
            <span className="inline-block size-2.5 rounded-sm border border-bone/40" style={{ background: VISEME_COLOR[v] }} />
            {v}
          </li>
        ))}
      </ul>
    </div>
  )
}

export default function VoiceLabPage() {
  const muted = useSession((s) => s.muted)
  const toggleMuted = useSession((s) => s.toggleMuted)

  const [language, setLanguage] = useState<Language>('en')
  const [text, setText] = useState(DEFAULT_TEXT.en)
  const [personality, setPersonality] = useState<PersonalityId>('dramatic-diva')
  const [engine, setEngine] = useState<EngineChoice>('auto')
  const [midnight, setMidnight] = useState(false)
  const preset = useMemo(() => voiceFor(personality, language).config, [personality, language])
  const [rate, setRate] = useState(preset.rate)
  const [pitch, setPitch] = useState(preset.pitch)

  const [handle, setHandle] = useState<VoiceHandle | null>(null)
  const [state, setState] = useState<VoiceState>('idle')
  const [error, setError] = useState<string | null>(null)
  const [frame, setFrame] = useState<{ viseme: VisemeId; mouthOpen: number; wordIndex: number; elapsed: number }>({ viseme: 'rest', mouthOpen: 0, wordIndex: -1, elapsed: -1 })
  const textRef = useRef<HTMLTextAreaElement>(null)
  const runId = useRef(0)
  const hdOptedIn = useHdVoice((s) => s.optedIn)
  const [support, setSupport] = useState<LanguageSupport | null>(null)

  // can this device speak the chosen language? (answered before Play, so unavailability is never a surprise)
  useEffect(() => {
    let live = true
    setSupport(null)
    void getLanguageSupport(language).then((r) => live && setSupport(r))
    return () => {
      live = false
    }
  }, [language, hdOptedIn])

  // reset sliders when the personality/language changes (the preset is the starting point)
  useEffect(() => {
    setRate(preset.rate)
    setPitch(preset.pitch)
  }, [preset])

  useEffect(() => {
    setText((t) => (Object.values(DEFAULT_TEXT).includes(t) ? DEFAULT_TEXT[language] : t))
  }, [language])

  // one rAF loop while something is playing: the mouth is a pure function of the handle's clock
  useEffect(() => {
    if (!handle || state !== 'playing') {
      // paused: mouth closed, playhead frozen where the audio stopped
      setFrame({ viseme: 'rest', mouthOpen: 0, wordIndex: -1, elapsed: handle && state === 'paused' ? handle.elapsedMs() : -1 })
      return
    }
    let raf = 0
    const tick = () => {
      const s = handle.sampleNow()
      setFrame({ viseme: s.viseme, mouthOpen: s.mouthOpen, wordIndex: s.wordIndex, elapsed: handle.elapsedMs() })
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [handle, state])

  useEffect(() => () => stopAllSpeech(), [])

  const stop = useCallback(() => {
    runId.current++ // also cancels a createSpeech() that is still preparing
    handle?.stop()
    stopAllSpeech()
    setState(handle ? 'stopped' : 'idle') // onStateChange is muted for this run now, so reflect the stop here
  }, [handle])

  const play = async () => {
    const my = ++runId.current
    handle?.dispose()
    stopAllSpeech()
    setError(null)
    setHandle(null)
    setState('generating')
    try {
      const { config, options } = voiceFor(personality, language, { engine: engine === 'auto' ? 'kokoro' : engine, midnight })
      const h = await createSpeech(text, { ...config, rate, pitch }, { ...options, muted, allowHd: engine !== 'webspeech' })
      if (my !== runId.current) {
        h.dispose()
        return
      }
      setHandle(h)
      setState(h.state)
      h.onStateChange((s) => my === runId.current && setState(s))
      await h.play()
    } catch (e) {
      if (my === runId.current) {
        setError(e instanceof Error ? e.message : String(e))
        setState('error')
      }
    }
  }

  const words = useMemo(() => planText(text, language).words, [text, language])
  const duration = handle?.durationMs ?? handle?.estimatedDurationMs ?? 0
  const playing = state === 'playing'
  const paused = state === 'paused'
  const busy = state === 'generating'
  const sync = handle ? SYNC_COPY[handle.syncQuality] : null
  const boundaryCount = handle && 'boundaryCount' in handle ? (handle as VoiceHandle & { boundaryCount: number }).boundaryCount : null

  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-8 md:px-8 md:py-12">
      <SectionHeading
        level={1}
        size="title"
        title="Voice lab"
        annotation="engine sandbox"
        description="Text-derived visemes, timed against the engine's real clock. Judge the sync by eye: the mouth must stop when the audio stops."
      />

      <div className="mt-8 flex flex-col gap-6 lg:grid lg:grid-cols-[minmax(0,26rem)_minmax(0,1fr)]">
        {/* ── controls ── (phones: say-panel, then the mouth readout, then HD voice + mic; desktop: two columns) */}
        <div className="contents lg:flex lg:flex-col lg:gap-5">
          <div className="order-1 lg:order-none">
          <Panel variant="sticker" padding="md" aria-labelledby="say-title">
            <h2 id="say-title" className="sr-only">
              What to say
            </h2>
            <label htmlFor="voice-text" className={LABEL}>
              Text
            </label>
            <textarea id="voice-text" ref={textRef} rows={4} value={text} onChange={(e) => setText(e.target.value)} className={`${FIELD} mt-1.5 resize-y`} lang={language === 'hi' ? 'hi' : 'en'} />

            <div className="mt-4 grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="voice-lang" className={LABEL}>
                  Language
                </label>
                <select id="voice-lang" value={language} onChange={(e) => setLanguage(e.target.value as Language)} className={`${FIELD} mt-1.5`}>
                  {LANGUAGES.map((l) => (
                    <option key={l} value={l}>
                      {LANGUAGE_LABEL[l]}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="voice-engine" className={LABEL}>
                  Engine
                </label>
                <select id="voice-engine" value={engine} onChange={(e) => setEngine(e.target.value as EngineChoice)} className={`${FIELD} mt-1.5`}>
                  <option value="auto">Auto (best)</option>
                  <option value="webspeech">Browser voice</option>
                  <option value="kokoro">HD voice (Kokoro)</option>
                  <option value="silent">Silent (captions only)</option>
                </select>
              </div>
              <div className="col-span-2">
                <label htmlFor="voice-persona" className={LABEL}>
                  Personality
                </label>
                <select id="voice-persona" value={personality} onChange={(e) => setPersonality(e.target.value as PersonalityId)} className={`${FIELD} mt-1.5`}>
                  {PERSONALITY_LIST.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} · {p.voice.kokoroVoice}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="voice-rate" className={LABEL}>
                  Speed {rate.toFixed(2)}
                </label>
                <input id="voice-rate" type="range" min={0.5} max={2} step={0.05} value={rate} onChange={(e) => setRate(Number(e.target.value))} className="mt-2 w-full accent-(--color-ecto)" />
              </div>
              <div>
                <label htmlFor="voice-pitch" className={LABEL}>
                  Pitch {pitch.toFixed(2)}
                </label>
                <input id="voice-pitch" type="range" min={0.5} max={2} step={0.05} value={pitch} onChange={(e) => setPitch(Number(e.target.value))} className="mt-2 w-full accent-(--color-ecto)" />
              </div>
            </div>

            <div className="mt-5 flex flex-wrap items-center gap-3">
              {playing || paused || busy ? (
                <>
                  {!busy && (
                    <StickerButton
                      variant="secondary"
                      icon={paused ? <Play size={16} strokeWidth={1.75} /> : <Pause size={16} strokeWidth={1.75} />}
                      onClick={() => (paused ? handle?.resume() : handle?.pause())}
                    >
                      {paused ? 'Resume' : 'Pause'}
                    </StickerButton>
                  )}
                  <StickerButton variant="danger" icon={<Square size={16} strokeWidth={1.75} />} onClick={stop}>
                    Stop
                  </StickerButton>
                </>
              ) : (
                <StickerButton variant="primary" icon={<Play size={16} strokeWidth={1.75} />} onClick={() => void play()} disabled={text.trim() === ''} disabledReason="Type something to say first">
                  Play
                </StickerButton>
              )}
              <StickerButton variant="ghost" size="sm" icon={muted ? <VolumeX size={16} strokeWidth={1.75} /> : <Volume2 size={16} strokeWidth={1.75} />} aria-pressed={muted} onClick={toggleMuted}>
                {muted ? 'Muted (captions only)' : 'Sound on'}
              </StickerButton>
              <StickerButton variant="ghost" size="sm" icon={<Moon size={16} strokeWidth={1.75} />} aria-pressed={midnight} onClick={() => setMidnight((m) => !m)}>
                Midnight voice {midnight ? 'on' : 'off'}
              </StickerButton>
            </div>
            <p className="mt-3 text-sm text-ash" role="status" data-testid="language-support">
              {support === null ? (
                'Checking which voices this device has…'
              ) : support.audible ? (
                <>
                  <span className="text-ecto">Can speak {LANGUAGE_LABEL[language]}</span> with {support.voiceLabel}.{support.reason ? ` ${support.reason}` : ''}
                </>
              ) : (
                <span className="text-candy">{support.reason}</span>
              )}
              {language !== 'en' && ' HD voice (Kokoro) is English-only.'}
            </p>
            {busy && (
              <p className="mt-3 font-mono text-xs text-candy" role="status">
                Generating speech…
              </p>
            )}
            {error && (
              <p className="mt-3 text-sm text-blood" role="alert">
                {error}
              </p>
            )}
          </Panel>
          </div>

          <div className="order-3 flex flex-col gap-5 lg:order-none">
            <HdVoicePanel />
            <MicPanel
              language={language}
              onUseText={(t) => setText(t)}
              onTypeInstead={() => textRef.current?.focus()}
            />
          </div>
        </div>

        {/* ── readout ── */}
        <div className="order-2 flex flex-col gap-5 lg:order-none">
          <Panel variant="plain" padding="md" aria-label="Lip-sync readout">
            {handle?.engineId === 'silent' && !muted && engine !== 'silent' && (
              <p className="mb-4 rounded-panel border-2 border-candy px-3 py-2 text-sm text-candy" role="status" data-testid="no-voice">
                No audible voice for this request{handle.note ? `: ${handle.note}` : ''}. Showing captions with an estimated mouth only.
              </p>
            )}
            <div className="grid items-center gap-6 md:grid-cols-[auto_1fr]">
              <div className="mx-auto">
                <MouthSvg viseme={frame.viseme} mouthOpen={frame.mouthOpen} size={260} />
              </div>
              <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 font-mono text-sm">
                <dt className="text-ash">state</dt>
                <dd>
                  <Chip tone={STATE_TONE[state]} role="status">
                    {state}
                  </Chip>
                </dd>
                <dt className="text-ash">viseme</dt>
                <dd className="text-ecto" data-testid="viseme">
                  {frame.viseme}
                </dd>
                <dt className="text-ash">mouthOpen</dt>
                <dd>{frame.mouthOpen.toFixed(2)}</dd>
                <dt className="text-ash">word</dt>
                <dd>{frame.wordIndex >= 0 ? `${frame.wordIndex} · ${words[frame.wordIndex]?.text ?? ''}` : '—'}</dd>
                <dt className="text-ash">clock</dt>
                <dd>
                  {frame.elapsed >= 0 ? `${Math.round(frame.elapsed)} ms` : '—'} / {duration ? `${Math.round(duration)} ms` : '—'}
                  {handle && handle.durationMs === null && <span className="text-candy"> (estimate)</span>}
                </dd>
                <dt className="text-ash">engine</dt>
                <dd>{handle ? `${handle.engineId} · ${handle.voiceLabel}` : '—'}</dd>
                <dt className="text-ash">sync</dt>
                <dd>
                  {sync ? (
                    <>
                      <Chip tone={sync.tone}>{sync.label}</Chip>
                      <span className="mt-1 block font-sans text-xs text-ash">{sync.detail}</span>
                    </>
                  ) : (
                    '—'
                  )}
                </dd>
                {boundaryCount !== null && (
                  <>
                    <dt className="text-ash">boundary events</dt>
                    <dd>{boundaryCount === 0 ? '0 (this voice emits none: timing is estimated)' : boundaryCount}</dd>
                  </>
                )}
                {handle?.note && (
                  <>
                    <dt className="text-ash">fallback</dt>
                    <dd className="font-sans text-xs text-candy">{handle.note}</dd>
                  </>
                )}
              </dl>
            </div>
          </Panel>

          <Panel variant="plain" padding="md" aria-label="Viseme timeline">
            <p className={LABEL}>Viseme timeline</p>
            <div className="mt-2">
              <TimelineBar timeline={handle?.timeline ?? null} durationMs={duration} playheadMs={frame.elapsed} />
            </div>
            {!handle && <p className="mt-3 text-sm text-ash">Press Play (or choose “Silent”) to build a timeline for the text above.</p>}
            <p className={`${LABEL} mt-5`}>Captions</p>
            <p className="mt-2 leading-relaxed text-bone/80" aria-live="off">
              {words.map((w, i) => (
                <span key={w.index}>
                  {text.slice(i === 0 ? 0 : (words[i - 1] as { end: number }).end, w.start)}
                  <span className={w.index === frame.wordIndex ? 'rounded-sm bg-ecto px-0.5 text-void' : undefined}>{text.slice(w.start, w.end)}</span>
                  {i === words.length - 1 ? text.slice(w.end) : null}
                </span>
              ))}
            </p>
          </Panel>

          <Panel variant="inset" padding="md" aria-label="All nine mouth shapes">
            <p className={LABEL}>All nine shapes</p>
            <ul className="mt-3 grid grid-cols-3 gap-3 sm:grid-cols-5 lg:grid-cols-9">
              {VISEME_IDS.map((v) => (
                <li
                  key={v}
                  data-active={frame.viseme === v || undefined}
                  className="flex flex-col items-center rounded-panel border border-slab p-1.5 data-active:border-ecto data-active:bg-ecto/10"
                >
                  <MouthSvg viseme={v} mouthOpen={0.6} bare size={64} />
                  <span className="font-mono text-[11px] text-ash">{v}</span>
                </li>
              ))}
            </ul>
          </Panel>
        </div>
      </div>
    </div>
  )
}
