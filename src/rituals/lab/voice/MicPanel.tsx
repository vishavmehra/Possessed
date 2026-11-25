import { Keyboard, Mic, Square } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Chip } from '@/components/ui/Chip'
import { Panel } from '@/components/ui/Panel'
import { PermissionState, type PermissionStatus } from '@/components/ui/PermissionState'
import { StickerButton } from '@/components/ui/StickerButton'
import { createListener, queryMicPermission, type Listener, type ListenState, type MicPermission } from '@/engine/voice'
import type { Language } from '@shared/schemas'

const BLOCKED: Partial<Record<ListenState, PermissionStatus>> = { denied: 'denied', unsupported: 'unavailable', 'no-mic': 'unavailable' }
const STATE_COPY: Partial<Record<ListenState, string>> = {
  requesting: 'Waiting for the microphone…',
  listening: 'Listening — speak now',
  processing: 'Transcribing…',
  'no-speech': 'Nothing heard. Try again, or type.',
  network: 'The browser speech service is unreachable. Type instead.',
  error: 'Speech input failed. Type instead.',
}

/** Speech input demo: one-shot, started only by this button, stopped on unmount / tab hide. */
export function MicPanel({ language, onUseText, onTypeInstead }: { language: Language; onUseText: (t: string) => void; onTypeInstead: () => void }) {
  const [state, setState] = useState<ListenState>('idle')
  const [interim, setInterim] = useState('')
  const [final, setFinal] = useState<{ text: string; confidence: number | null } | null>(null)
  const [perm, setPerm] = useState<MicPermission>('prompt')
  const listener = useRef<Listener | null>(null)

  useEffect(() => {
    void queryMicPermission().then(setPerm)
  }, [])
  useEffect(() => () => listener.current?.dispose(), [])

  const start = () => {
    listener.current?.dispose()
    setInterim('')
    setFinal(null)
    const l = createListener({
      language,
      onState: setState,
      onInterim: setInterim,
      onFinal: (text, confidence) => setFinal({ text, confidence }),
    })
    listener.current = l
    l.start()
  }

  const insecure = typeof window !== 'undefined' && !window.isSecureContext
  const blocked: PermissionStatus | undefined = insecure ? 'insecure' : BLOCKED[state] ?? (perm === 'unsupported' ? 'unavailable' : perm === 'denied' ? 'denied' : undefined)
  const active = state === 'requesting' || state === 'listening' || state === 'processing'

  return (
    <Panel variant="inset" padding="md" aria-labelledby="mic-title">
      <div className="flex items-center justify-between gap-3">
        <h2 id="mic-title" className="font-sans text-base font-semibold text-bone">
          Speech input
        </h2>
        <Chip tone={active ? 'ecto' : blocked ? 'blood' : 'neutral'} role="status">
          {blocked ? blocked : state}
        </Chip>
      </div>
      <p className="mt-2 text-sm text-ash">
        Uses your browser's speech recognition ({language === 'hi' ? 'hi-IN' : 'en-IN'}). In Chrome and Edge the audio is processed by the browser vendor's cloud
        service. The mic opens only while you press the button.
      </p>
      {blocked ? (
        <div className="mt-3">
          <PermissionState
            device="microphone"
            status={blocked}
            onRequest={blocked === 'denied' ? () => void queryMicPermission().then(setPerm) : undefined}
            fallback={{ label: 'Type instead', onClick: onTypeInstead, icon: <Keyboard size={16} strokeWidth={1.75} /> }}
          />
        </div>
      ) : (
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <StickerButton
            variant={active ? 'danger' : 'secondary'}
            size="sm"
            icon={active ? <Square size={16} strokeWidth={1.75} /> : <Mic size={16} strokeWidth={1.75} />}
            onClick={active ? () => listener.current?.stop() : start}
          >
            {active ? 'Stop' : 'Speak'}
          </StickerButton>
          <span aria-live="polite" className="text-sm text-ash">
            {STATE_COPY[state] ?? ''}
          </span>
        </div>
      )}
      {(interim || final) && (
        <div className="mt-3 rounded-panel border border-slab bg-void p-3">
          <p className="font-mono text-xs uppercase tracking-widest text-ash">{final ? `heard${final.confidence != null ? ` · ${Math.round(final.confidence * 100)}%` : ''}` : 'hearing…'}</p>
          <p className="mt-1 text-bone">{final?.text ?? interim}</p>
          {final && (
            <StickerButton className="mt-2" variant="ghost" size="sm" onClick={() => onUseText(final.text)}>
              Use as text
            </StickerButton>
          )}
        </div>
      )}
    </Panel>
  )
}
