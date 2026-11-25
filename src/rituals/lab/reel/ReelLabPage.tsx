import { useEffect, useMemo, useRef, useState } from 'react'
import { Download, Film, Square } from 'lucide-react'
import { HOOK_STYLES, type HookStyle, type ReelFormat } from '@shared/schemas'
import { Chip } from '@/components/ui/Chip'
import { Meter } from '@/components/ui/Meter'
import { Panel } from '@/components/ui/Panel'
import { Stamp } from '@/components/ui/Stamp'
import { StickerButton } from '@/components/ui/StickerButton'
import { mixReelAudio, type ReelMix } from '@/engine/reel/audio'
import {
  checkExportSupport,
  exportReel,
  ReelExportError,
  type ExportProgress,
  type ExportResult,
  type ExportSupport,
} from '@/engine/reel/export'
import { ensureReelFonts } from '@/engine/reel/fonts'
import { buildReelPlan } from '@/engine/reel/plan'
import { ReelPreview } from '@/engine/reel/ReelPreview'
import { frameCount } from '@/engine/reel/timing'
import { buildSampleSlots, type SampleSlots } from './sampleProducts'
import { makeSampleScript, SAMPLE_FORMATS } from './sampleScripts'

type MixState = { status: 'idle' | 'mixing' } | { status: 'ready'; mix: ReelMix } | { status: 'error'; message: string }
type ExportState =
  | { status: 'idle' }
  | { status: 'running'; progress: ExportProgress | null }
  | { status: 'done'; result: ExportResult; url: string }
  | { status: 'error'; code: string; message: string }

const STAGE_LABEL: Record<string, string> = {
  checking: 'Checking encoder',
  audio: 'Mixing soundtrack',
  rendering: 'Rendering frames',
  finalizing: 'Muxing file',
  validating: 'Validating output',
  done: 'Done',
}

const sec = (ms: number) => `${(ms / 1000).toFixed(2)} s`
const mb = (b: number) => `${(b / 1024 / 1024).toFixed(2)} MB`

export default function ReelLabPage() {
  const [format, setFormat] = useState<ReelFormat>('roast_battle')
  const [hook, setHook] = useState<HookStyle>('question')
  const [preferReal, setPreferReal] = useState(true)
  const [slots, setSlots] = useState<SampleSlots | null>(null)
  const [mixState, setMixState] = useState<MixState>({ status: 'idle' })
  const [support, setSupport] = useState<ExportSupport | null>(null)
  const [exp, setExp] = useState<ExportState>({ status: 'idle' })
  const abortRef = useRef<AbortController | null>(null)

  const creatureCount = SAMPLE_FORMATS.find((f) => f.id === format)?.creatures ?? 1

  // creatures (real WebGL renderer by default, 2D stub as an honest fallback)
  useEffect(() => {
    let alive = true
    let made: SampleSlots | null = null
    setSlots(null)
    void (async () => {
      await ensureReelFonts()
      const s = await buildSampleSlots(creatureCount, preferReal)
      if (!alive) return s.dispose()
      made = s
      setSlots(s)
    })()
    return () => {
      alive = false
      made?.dispose()
    }
  }, [creatureCount, preferReal])

  useEffect(() => {
    void checkExportSupport().then(setSupport)
  }, [])

  const plan = useMemo(
    () =>
      slots
        ? buildReelPlan(makeSampleScript(format, hook), slots.slots, {
            brand: { name: 'Ketchup Diva', tagline: 'A fictional lab product', cta: 'Scan the pack' },
          })
        : null,
    [slots, format, hook],
  )

  // soundtrack for the preview + export (music, SFX; dialogue only if a voice engine supplied AudioBuffers)
  useEffect(() => {
    if (!plan) return
    let alive = true
    setMixState({ status: 'mixing' })
    mixReelAudio(plan)
      .then((mix) => alive && setMixState({ status: 'ready', mix }))
      .catch((e) => alive && setMixState({ status: 'error', message: e instanceof Error ? e.message : String(e) }))
    return () => {
      alive = false
    }
  }, [plan])

  // a finished export belongs to the plan it was made from
  useEffect(() => {
    setExp((prev) => {
      if (prev.status === 'done') URL.revokeObjectURL(prev.url)
      return { status: 'idle' }
    })
  }, [plan])
  useEffect(() => () => abortRef.current?.abort(), [])

  const startExport = async () => {
    if (!plan) return
    const ac = new AbortController()
    abortRef.current = ac
    setExp({ status: 'running', progress: null })
    try {
      const result = await exportReel(plan, {
        signal: ac.signal,
        audio: mixState.status === 'ready' ? mixState.mix.buffer : undefined,
        onProgress: (progress) => setExp({ status: 'running', progress }),
      })
      setExp({ status: 'done', result, url: URL.createObjectURL(result.blob) })
    } catch (e) {
      if (e instanceof ReelExportError) setExp({ status: 'error', code: e.code, message: e.message })
      else setExp({ status: 'error', code: 'encode_failed', message: e instanceof Error ? e.message : String(e) })
    }
  }

  const tl = plan?.timeline
  const running = exp.status === 'running'
  const progress = exp.status === 'running' ? exp.progress : null

  return (
    <div className="mx-auto w-full max-w-[1200px] px-4 pb-24 pt-8 md:px-8">
      <header className="mb-8">
        <p className="font-mono text-label uppercase tracking-[0.18em] text-ecto">Lab / Unleash engine</p>
        <h1 className="font-display mt-2 text-[clamp(1.75rem,4vw,3rem)] font-black uppercase leading-[1.05] text-bone">Reel renderer</h1>
        <p className="mt-3 max-w-[62ch] text-small text-ash">
          One <code className="font-mono text-bone">renderFrame(t)</code> draws both this preview and every frame of the MP4. The script below is an
          offline sample about two fictional lab products, not model output.
        </p>
      </header>

      <div className="grid gap-8 lg:grid-cols-[minmax(0,420px)_minmax(0,1fr)]">
        {/* ───────── stage ───────── */}
        <div className="lg:sticky lg:top-6 lg:self-start">
          {plan ? (
            <ReelPreview plan={plan} audio={mixState.status === 'ready' ? mixState.mix.buffer : null} maxWidth={420} resolution={540} />
          ) : (
            <div className="grid aspect-[9/16] max-w-[420px] place-items-center rounded-[20px] border-[3px] border-bone/40 bg-void text-ash" role="status">
              <p className="font-mono text-label uppercase">Waking the creatures…</p>
            </div>
          )}
        </div>

        {/* ───────── controls + reports ───────── */}
        <div className="flex min-w-0 flex-col gap-6">
          <Panel variant="plain" aria-label="Reel setup">
            <fieldset className="mb-5">
              <legend className="mb-2 font-mono text-label uppercase text-ash">Format</legend>
              <div className="flex flex-wrap gap-2">
                {SAMPLE_FORMATS.map((f) => (
                  <Chip key={f.id} pressed={format === f.id} onClick={() => setFormat(f.id)} disabled={running}>
                    {f.label}
                  </Chip>
                ))}
              </div>
            </fieldset>
            <fieldset className="mb-5">
              <legend className="mb-2 font-mono text-label uppercase text-ash">Hook style</legend>
              <div className="flex flex-wrap gap-2">
                {HOOK_STYLES.map((h) => (
                  <Chip key={h} pressed={hook === h} onClick={() => setHook(h)} disabled={running}>
                    {h[0]?.toUpperCase() + h.slice(1)}
                  </Chip>
                ))}
              </div>
            </fieldset>
            <fieldset>
              <legend className="mb-2 font-mono text-label uppercase text-ash">Creature renderer</legend>
              <div className="flex flex-wrap items-center gap-2">
                <Chip pressed={preferReal} onClick={() => setPreferReal(true)} disabled={running}>
                  Real (WebGL)
                </Chip>
                <Chip pressed={!preferReal} onClick={() => setPreferReal(false)} disabled={running}>
                  Lab 2D stub
                </Chip>
                {slots && <Chip tone={slots.kind === 'real' ? 'ecto' : 'candy'}>{slots.kind === 'real' ? 'using real renderer' : 'using stub'}</Chip>}
              </div>
              {slots?.note && <p className="mt-2 text-small text-candy">{slots.note}</p>}
            </fieldset>
          </Panel>

          {tl && plan && (
            <Panel variant="plain" aria-label="Timeline check" annotation="Timeline check">
              <dl className="mt-2 grid grid-cols-2 gap-x-6 gap-y-3 font-mono text-small sm:grid-cols-4">
                <Stat label="Duration" value={sec(tl.totalMs)} />
                <Stat label="Frame rate" value={`${tl.fps} fps`} />
                <Stat label="Frames" value={String(tl.frames)} />
                <Stat label="round(dur × fps)" value={String(frameCount(tl.totalMs, tl.fps))} ok={tl.frames === frameCount(tl.totalMs, tl.fps)} />
              </dl>
              {tl.warnings.length > 0 && (
                <ul className="mt-4 list-disc pl-5 text-small text-candy">
                  {tl.warnings.map((w) => (
                    <li key={w}>{w}</li>
                  ))}
                </ul>
              )}
              <div className="mt-4 overflow-x-auto">
                <table className="w-full min-w-[520px] border-collapse font-mono text-label">
                  <thead>
                    <tr className="text-left uppercase text-ash">
                      <th className="py-1 pr-3 font-normal">#</th>
                      <th className="py-1 pr-3 font-normal">Window</th>
                      <th className="py-1 pr-3 font-normal">Speaker</th>
                      <th className="py-1 pr-3 font-normal">Emotion</th>
                      <th className="py-1 pr-3 font-normal">Camera</th>
                      <th className="py-1 pr-3 font-normal">Enter via</th>
                      <th className="py-1 font-normal">Words</th>
                    </tr>
                  </thead>
                  <tbody>
                    {tl.scenes.map((s) => (
                      <tr key={s.index} className="border-t border-slab text-bone">
                        <td className="py-1.5 pr-3">{s.sceneNumber}</td>
                        <td className="py-1.5 pr-3 tabular-nums">
                          {(s.startMs / 1000).toFixed(2)}–{(s.endMs / 1000).toFixed(2)}
                        </td>
                        <td className="py-1.5 pr-3">{plan.creatures[s.speaker]?.name ?? plan.creatures[0]?.name}</td>
                        <td className="py-1.5 pr-3">{s.emotion}</td>
                        <td className="py-1.5 pr-3">{s.camera}</td>
                        <td className="py-1.5 pr-3">{s.transition}</td>
                        <td className="py-1.5 tabular-nums">{s.words.length}</td>
                      </tr>
                    ))}
                    <tr className="border-t border-slab text-ash">
                      <td className="py-1.5 pr-3">end</td>
                      <td className="py-1.5 pr-3 tabular-nums">
                        {(tl.endCard.startMs / 1000).toFixed(2)}–{(tl.endCard.endMs / 1000).toFixed(2)}
                      </td>
                      <td colSpan={5} className="py-1.5">
                        brand end card
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
              <details className="mt-4 text-small text-ash">
                <summary className="cursor-pointer text-bone">Transcript (captions are burned into the picture)</summary>
                <ol className="mt-2 list-decimal space-y-1 pl-5">
                  {tl.scenes.map((s) => (
                    <li key={s.index}>
                      <span className="text-bone">{plan.creatures[s.speaker]?.name ?? plan.creatures[0]?.name}:</span> {s.dialogue}
                    </li>
                  ))}
                </ol>
              </details>
            </Panel>
          )}

          {plan && (
            <Panel variant="plain" aria-label="Audio" annotation="Audio">
              <p className="mt-2 text-small text-bone">{plan.audio.note}</p>
              <p className="mt-2 font-mono text-label uppercase text-ash" role="status">
                {mixState.status === 'mixing' && 'Mixing music bed and effects…'}
                {mixState.status === 'ready' && `Soundtrack ready · ${sec(mixState.mix.buffer.duration * 1000)} · ${mixState.mix.sampleRate / 1000} kHz stereo · original procedural music`}
                {mixState.status === 'error' && `Soundtrack unavailable: ${mixState.message}`}
              </p>
            </Panel>
          )}

          <Panel variant="sticker" accent="violet" aria-label="Export" annotation="MP4 export">
            <div className="mt-2 flex flex-wrap items-center gap-3">
              <StickerButton
                icon={<Film aria-hidden size={18} strokeWidth={2} />}
                onClick={startExport}
                loading={running}
                loadingLabel="Exporting…"
                disabled={!plan || !support?.supported || mixState.status === 'mixing'}
                disabledReason={!support ? 'Checking encoder support' : !support.supported ? support.note : !plan ? 'Waiting for creatures' : 'Soundtrack is still mixing'}
              >
                Export reel
              </StickerButton>
              {running && (
                <StickerButton variant="secondary" icon={<Square aria-hidden size={16} strokeWidth={2} />} onClick={() => abortRef.current?.abort()}>
                  Cancel
                </StickerButton>
              )}
              {support && (
                <Chip tone={support.supported ? 'ecto' : 'blood'}>
                  {support.supported ? `${support.container?.toUpperCase()} · ${support.videoCodec}${support.audioCodec ? ` + ${support.audioCodec}` : ''}` : 'WebCodecs unavailable'}
                </Chip>
              )}
            </div>
            {support?.note && <p className="mt-3 text-small text-candy">{support.note}</p>}

            {running && (
              <div className="mt-5" aria-live="polite">
                <Meter
                  label={STAGE_LABEL[progress?.stage ?? 'checking'] ?? 'Working'}
                  value={progress?.fraction ?? 0}
                  valueText={progress ? `${STAGE_LABEL[progress.stage]}: frame ${progress.frame} of ${progress.frames}` : 'Starting'}
                />
                <p className="mt-2 font-mono text-label tabular-nums text-ash">
                  {progress ? `frame ${progress.frame}/${progress.frames} · ${(progress.elapsedMs / 1000).toFixed(1)} s elapsed${progress.etaMs ? ` · ~${Math.ceil(progress.etaMs / 1000)} s left` : ''}` : 'Preparing…'}
                </p>
              </div>
            )}

            {exp.status === 'error' && (
              <div role="alert" className="mt-5 rounded-panel border border-blood/60 bg-blood/10 p-4">
                <p className="font-mono text-label uppercase text-blood">{exp.code === 'cancelled' ? 'Export cancelled' : 'Export failed'}</p>
                <p className="mt-1 text-small text-bone">{exp.message}</p>
                <p className="mt-1 text-small text-ash">The script and preview are untouched. Retry when ready.</p>
              </div>
            )}

            {exp.status === 'done' && (
              <div className="mt-5" aria-live="polite">
                <div className="mb-3 flex flex-wrap items-center gap-3">
                  <Stamp tone={exp.result.validation.ok ? 'ecto' : 'blood'}>{exp.result.validation.ok ? 'Validated' : 'Invalid'}</Stamp>
                  <a
                    href={exp.url}
                    download={`possessed-reel-${format}-${hook}.${exp.result.extension}`}
                    className="sb"
                    data-variant="primary"
                    data-size="md"
                  >
                    <span className="sb__slab" aria-hidden />
                    <span className="sb__face">
                      <Download aria-hidden size={18} strokeWidth={2} />
                      <span className="sb__label">Download .{exp.result.extension}</span>
                    </span>
                  </a>
                </div>
                <dl className="grid grid-cols-2 gap-x-6 gap-y-3 font-mono text-small sm:grid-cols-3">
                  <Stat label="Frames (expected)" value={String(exp.result.validation.expectedFrames)} />
                  <Stat label="Frames (in file)" value={String(exp.result.validation.measuredFrames)} ok={exp.result.validation.measuredFrames === exp.result.validation.expectedFrames} />
                  <Stat label="Duration (expected)" value={sec(exp.result.validation.expectedDurationMs)} />
                  <Stat label="Duration (in file)" value={sec(exp.result.validation.measuredDurationMs)} ok={exp.result.validation.durationDeltaMs <= 1000 / exp.result.fps} />
                  <Stat label="Size" value={`${exp.result.width}×${exp.result.height} · ${mb(exp.result.byteLength)}`} />
                  <Stat label="Codecs" value={`${exp.result.videoCodec}${exp.result.audioCodec ? ` + ${exp.result.audioCodec}` : ''}`} />
                  <Stat label="Audio track" value={exp.result.hasAudio ? 'yes (music + effects)' : 'none'} ok={exp.result.hasAudio} />
                  <Stat label="Voice in file" value={plan?.audio.dialogueMode === 'none' ? 'none (captions only)' : (plan?.audio.dialogueMode ?? '')} />
                  <Stat label="Render time" value={`${(exp.result.elapsedMs / 1000).toFixed(1)} s`} />
                </dl>
                {exp.result.warnings.map((w) => (
                  <p key={w} className="mt-3 text-small text-candy">
                    {w}
                  </p>
                ))}
                <video src={exp.url} controls playsInline className="mt-4 aspect-[9/16] max-h-[520px] rounded-[20px] border-[3px] border-bone bg-void" aria-label="Exported reel" />
              </div>
            )}
          </Panel>
        </div>
      </div>
    </div>
  )
}

function Stat({ label, value, ok }: { label: string; value: string; ok?: boolean }) {
  return (
    <div>
      <dt className="text-label uppercase text-ash">{label}</dt>
      <dd className={`mt-0.5 tabular-nums ${ok === undefined ? 'text-bone' : ok ? 'text-ecto' : 'text-blood'}`}>{value}</dd>
    </div>
  )
}
