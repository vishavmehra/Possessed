import type { ReactNode } from 'react'
import { Camera, CameraOff, Lock, Mic, MicOff } from 'lucide-react'
import { cn } from '@/lib/utils'
import { StickerButton } from './StickerButton'
import { Stamp } from './Stamp'

/**
 * PermissionState — camera / microphone permission UX (docs/10 §12.6): explain WHY before asking, never
 * loop the prompt, always offer the alternative path (camera → upload, mic → type).
 *
 *   <PermissionState device="camera" status="prompt" onRequest={startCamera}
 *     fallback={{ label: 'Upload an image instead', onClick: openPicker }} />
 *   <PermissionState device="camera" status="denied" onRequest={recheck} fallback={…} />
 *
 * `reason` is yours to write: state only what your implementation really does with the stream.
 */
export type PermissionDevice = 'camera' | 'microphone'
export type PermissionStatus = 'prompt' | 'denied' | 'unavailable' | 'insecure'

export interface PermissionStateProps {
  device: PermissionDevice
  status: PermissionStatus
  /** Why the device is needed (and what stays on the device). Shown on `prompt`. */
  reason?: ReactNode
  /** Ask (prompt) or re-check (denied) — browsers will not re-prompt once denied, so re-check state. */
  onRequest?: () => void
  requesting?: boolean
  /** The non-device path. Strongly recommended for every status. */
  fallback?: { label: string; onClick: () => void; icon?: ReactNode }
  className?: string
}

const NOUN = { camera: 'Camera', microphone: 'Microphone' } as const

const COPY: Record<PermissionDevice, Record<PermissionStatus, { title: string; body: string }>> = {
  camera: {
    prompt: { title: 'Let the lab see your specimen', body: 'The camera is used to frame your product. Your browser will ask for permission next.' },
    denied: { title: 'Camera access is blocked', body: 'Permission was denied, so Possessed cannot use the camera.' },
    unavailable: { title: 'Camera unavailable', body: 'Camera unavailable. You can upload an image instead.' },
    insecure: { title: 'Camera needs a secure connection', body: 'Browsers only allow the camera on https:// pages or localhost.' },
  },
  microphone: {
    prompt: { title: 'Let the creature hear you', body: 'The microphone is used for voice input. Your browser will ask for permission next.' },
    denied: { title: 'Microphone access is blocked', body: 'Permission was denied, so voice input is off.' },
    unavailable: { title: 'No microphone found', body: 'No microphone is available. You can type instead.' },
    insecure: { title: 'Microphone needs a secure connection', body: 'Browsers only allow the microphone on https:// pages or localhost.' },
  },
}

export function PermissionState({ device, status, reason, onRequest, requesting, fallback, className }: PermissionStateProps) {
  const copy = COPY[device][status]
  const noun = NOUN[device]
  const Icon = device === 'camera' ? (status === 'prompt' ? Camera : CameraOff) : status === 'prompt' ? Mic : MicOff
  const blocked = status !== 'prompt'

  const steps =
    status === 'denied'
      ? [`Open this site's settings (the icon left of the address bar).`, `Set ${noun} to "Allow".`, 'Come back here and press "Check again".']
      : null

  return (
    <section
      aria-labelledby={`perm-${device}-${status}`}
      className={cn('relative flex flex-col gap-5 rounded-panel border border-slab bg-crypt p-5 md:p-6', className)}
    >
      <div className="flex items-start gap-4">
        <span
          aria-hidden
          className={cn(
            'relative grid size-14 shrink-0 place-items-center rounded-full border-[3px] shadow-hard-sm',
            blocked ? 'border-bone/80 bg-tomb text-ash' : 'border-ink bg-ecto text-void',
          )}
        >
          <Icon className="size-6" strokeWidth={1.75} />
          {status === 'insecure' && <Lock className="absolute -right-1 -bottom-1 size-5 rounded-full bg-void p-0.5 text-candy" strokeWidth={2} />}
        </span>
        <div className="flex min-w-0 flex-col gap-1.5">
          <div className="flex flex-wrap items-center gap-3">
            <h3 id={`perm-${device}-${status}`} className="font-sans text-heading text-bone">
              {copy.title}
            </h3>
            {status === 'denied' && <Stamp tone="blood">Blocked</Stamp>}
          </div>
          <p className="text-body text-ash">{copy.body}</p>
          {status === 'prompt' && reason && <p className="text-small text-bone">{reason}</p>}
        </div>
      </div>

      {steps && (
        <ol className="flex flex-col gap-2 border-t border-slab pt-4" aria-label={`How to allow the ${noun.toLowerCase()}`}>
          {steps.map((s, i) => (
            <li key={s} className="flex items-baseline gap-3 text-small text-bone">
              <span className="font-mono text-label text-ecto tabular-nums" aria-hidden>
                {String(i + 1).padStart(2, '0')}
              </span>
              <span>{s}</span>
            </li>
          ))}
        </ol>
      )}

      <div className="flex flex-wrap items-center gap-3">
        {status === 'prompt' && onRequest && (
          <StickerButton icon={<Icon strokeWidth={2} />} onClick={onRequest} loading={requesting} loadingLabel="Waiting for your browser…">
            Allow {noun.toLowerCase()}
          </StickerButton>
        )}
        {fallback && (
          <StickerButton variant={blocked ? 'primary' : 'secondary'} icon={fallback.icon} onClick={fallback.onClick}>
            {fallback.label}
          </StickerButton>
        )}
        {status === 'denied' && onRequest && (
          <StickerButton variant="ghost" onClick={onRequest} loading={requesting} loadingLabel="Checking…">
            Check again
          </StickerButton>
        )}
      </div>
    </section>
  )
}
