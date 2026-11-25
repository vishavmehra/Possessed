import { Download, PowerOff } from 'lucide-react'
import { Chip } from '@/components/ui/Chip'
import { Meter } from '@/components/ui/Meter'
import { Panel } from '@/components/ui/Panel'
import { StickerButton } from '@/components/ui/StickerButton'
import { KOKORO_PLANS, formatMB, hdVoiceDownloadCopy, useHdVoice } from '@/engine/voice'

const TONE = { off: 'neutral', idle: 'violet', downloading: 'candy', loading: 'candy', ready: 'ecto', error: 'blood', unsupported: 'blood' } as const

/** Explicit opt-in for the Kokoro model. Nothing is fetched until the button is pressed. */
export function HdVoicePanel() {
  const hd = useHdVoice()
  const gpu = typeof navigator !== 'undefined' && 'gpu' in navigator
  const busy = hd.status === 'downloading' || hd.status === 'loading'
  return (
    <Panel variant="inset" padding="md" aria-labelledby="hd-voice-title">
      <div className="flex items-center justify-between gap-3">
        <h2 id="hd-voice-title" className="font-sans text-base font-semibold text-bone">
          HD voice <span className="font-mono text-xs text-ash">Kokoro-82M</span>
        </h2>
        <Chip tone={TONE[hd.status]} role="status">
          {hd.status === 'off' ? 'not downloaded' : hd.status === 'idle' ? 'enabled (loads on first use)' : hd.status}
        </Chip>
      </div>
      <p className="mt-2 text-sm text-ash">{hdVoiceDownloadCopy(hd.mode)}</p>

      <fieldset className="mt-3 flex flex-wrap gap-4" disabled={busy}>
        <legend className="sr-only">Model variant</legend>
        {(['wasm', 'webgpu'] as const).map((m) => (
          <label key={m} className={`flex items-center gap-2 text-sm ${m === 'webgpu' && !gpu ? 'opacity-50' : ''}`}>
            <input type="radio" name="hd-mode" checked={hd.mode === m} disabled={m === 'webgpu' && !gpu} onChange={() => hd.setMode(m)} />
            {KOKORO_PLANS[m].label} · {formatMB(KOKORO_PLANS[m].bytes)}
            {m === 'webgpu' && !gpu && ' (no WebGPU here)'}
          </label>
        ))}
      </fieldset>

      {(busy || hd.status === 'ready') && (
        <div className="mt-3">
          <Meter kind="progress" label="Model" value={hd.progress} min={0} max={1} valueText={`${Math.round(hd.progress * 100)} percent`} tone="violet" />
        </div>
      )}
      {hd.status === 'ready' && hd.device && (
        <p className="mt-2 font-mono text-xs text-ecto">
          running on {hd.device}
          {hd.fellBack && ' (GPU unavailable, fell back to CPU)'}
        </p>
      )}
      {hd.error && (
        <p role="alert" className="mt-2 text-sm text-blood">
          {hd.error}
        </p>
      )}
      {hd.status === 'unsupported' && <p className="mt-2 text-sm text-candy">This browser cannot run HD voice. The browser voice is used instead.</p>}

      <div className="mt-4 flex flex-wrap gap-3">
        <StickerButton
          variant="special"
          size="sm"
          icon={<Download size={16} strokeWidth={1.75} />}
          loading={busy}
          loadingLabel="Downloading…"
          disabled={hd.status === 'unsupported' || hd.status === 'ready'}
          onClick={() => void hd.enable()}
        >
          {hd.status === 'error' ? 'Retry download' : `Download & enable (${formatMB(KOKORO_PLANS[hd.mode].bytes)})`}
        </StickerButton>
        {hd.optedIn && (
          <StickerButton variant="ghost" size="sm" icon={<PowerOff size={16} strokeWidth={1.75} />} disabled={busy} onClick={hd.disable}>
            Turn off HD voice
          </StickerButton>
        )}
      </div>
    </Panel>
  )
}
