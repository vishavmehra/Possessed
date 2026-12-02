import type { SVGProps } from 'react'
import { cn } from '@/lib/utils'

/**
 * Possessed sigils — the custom icon set for the world's own concepts (docs/02 §8).
 * 24×24 grid, 1.75 stroke, round caps/joins, currentColor; drawn to sit beside Lucide icons
 * (use strokeWidth={1.75} on Lucide icons for one consistent weight).
 */
export type SigilName =
  | 'summon'
  | 'possess'
  | 'stitch'
  | 'unleash'
  | 'haunt'
  | 'crypt'
  | 'codex'
  | 'seance'
  | 'whispers'
  | 'brand'
  | 'exorcise'
  | 'specimen'
  | 'lab'
  | 'mark'
  | 'arena'

const PATHS: Record<SigilName, React.ReactNode> = {
  // floating specimen lifting out of a ritual circle
  summon: (
    <>
      <ellipse cx="12" cy="18.6" rx="8.4" ry="2.6" />
      <path d="M12 5.6 15.2 9.4 12 13.2 8.8 9.4Z" />
      <path d="M12 15.4v.9M12 2.4v1M5.6 7.2l.9.5M18.4 7.2l-.9.5" />
    </>
  ),
  // the awakened eye: almond lids + slit pupil
  possess: (
    <>
      <path d="M2.6 12s3.6-6.2 9.4-6.2 9.4 6.2 9.4 6.2-3.6 6.2-9.4 6.2S2.6 12 2.6 12Z" />
      <circle cx="12" cy="12" r="3.1" />
      <path d="M12 10.1v3.8" />
    </>
  ),
  // two different objects bridged by sutures
  stitch: (
    <>
      <rect x="2.6" y="7" width="7.4" height="10" rx="2" />
      <circle cx="17.3" cy="12" r="4.6" />
      <path d="M8.4 9.3l4.6 1.1M8.4 12.6l4.6 1.1M8.4 15.9l4.2 1" />
    </>
  ),
  // a 9:16 reel broadcasting
  unleash: (
    <>
      <rect x="7.4" y="3" width="9.2" height="18" rx="2.2" />
      <path d="M10.9 9.6v4.8l3.8-2.4Z" />
      <path d="M4.4 8.4a6.2 6.2 0 0 0 0 7.2M19.6 8.4a6.2 6.2 0 0 1 0 7.2" />
    </>
  ),
  // AR tracking brackets around a ghost
  haunt: (
    <>
      <path d="M3 8V5.2A2.2 2.2 0 0 1 5.2 3H8M16 3h2.8A2.2 2.2 0 0 1 21 5.2V8M21 16v2.8a2.2 2.2 0 0 1-2.2 2.2H16M8 21H5.2A2.2 2.2 0 0 1 3 18.8V16" />
      <path d="M8.6 17.2v-5.4a3.4 3.4 0 0 1 6.8 0v5.4l-1.13-.9-1.13.9-1.14-.9-1.13.9-1.13-.9Z" />
      <path d="M10.9 11.6h.01M13.1 11.6h.01" />
    </>
  ),
  // a tomb doorway with eyes in the dark
  crypt: (
    <>
      <path d="M5.2 20.6V10.4a6.8 6.8 0 0 1 13.6 0v10.2" />
      <path d="M3 20.6h18" />
      <path d="M9.9 12.6h.01M14.1 12.6h.01" />
    </>
  ),
  // a stack of collectible cards
  codex: (
    <>
      <path d="M8.4 3.6h9.2a2 2 0 0 1 2 2V17" />
      <rect x="4.4" y="6.6" width="11.6" height="14" rx="2" />
      <circle cx="10.2" cy="12" r="2.3" />
      <path d="M7.6 17.2h5.2" />
    </>
  ),
  // a planchette with its viewing window
  seance: (
    <>
      <path d="M12 3.4c4.4 0 7.8 3.4 7.8 7.7 0 3.8-2.6 6.4-7.8 9.5-5.2-3.1-7.8-5.7-7.8-9.5 0-4.3 3.4-7.7 7.8-7.7Z" />
      <circle cx="12" cy="10.4" r="2.6" />
    </>
  ),
  // a speech bubble carrying a whisper wave
  whispers: (
    <>
      <path d="M4 6.4A2.4 2.4 0 0 1 6.4 4h11.2A2.4 2.4 0 0 1 20 6.4v7.2a2.4 2.4 0 0 1-2.4 2.4h-6.4L7 20v-4h-.6A2.4 2.4 0 0 1 4 13.6Z" />
      <path d="M7.8 9.4c1.4-1 2.8-1 4.2 0s2.8 1 4.2 0M7.8 12.4c1.4-1 2.8-1 4.2 0" />
    </>
  ),
  // a rosette seal: the brand's mark
  brand: (
    <>
      <circle cx="12" cy="9.6" r="6.2" />
      <path d="M9.2 15.2 7.8 21l4.2-2 4.2 2-1.4-5.8" />
      <path d="m12 6.6.95 1.9 2.1.3-1.52 1.48.36 2.1L12 11.4l-1.89.98.36-2.1L8.95 8.8l2.1-.3Z" />
    </>
  ),
  // a broken salt circle, crossed out
  exorcise: (
    <>
      <path d="M12 3.4a8.6 8.6 0 0 1 6.9 3.5M20.4 10.4a8.6 8.6 0 0 1-2 7.6M15.6 19.8a8.6 8.6 0 0 1-7.4-.1M5.3 17.6a8.6 8.6 0 0 1-1.7-7.3M5.4 6.4A8.6 8.6 0 0 1 8.8 4" />
      <path d="m9.2 9.2 5.6 5.6M14.8 9.2l-5.6 5.6" />
    </>
  ),
  // a specimen jar with suspended fluid
  specimen: (
    <>
      <path d="M8 3.4h8M9.2 3.4v3.2L6.6 9.6v9a2 2 0 0 0 2 2h6.8a2 2 0 0 0 2-2v-9l-2.6-3V3.4" />
      <path d="M6.6 13.4c1.8-1 3.6 1 5.4 0s3.6-1 5.4 0" />
    </>
  ),
  // a flask: the lab and its sandboxes
  lab: (
    <>
      <path d="M9.4 3.4h5.2M10.4 3.4v5.4l-5.3 9.6a1.5 1.5 0 0 0 1.3 2.2h11.2a1.5 1.5 0 0 0 1.3-2.2l-5.3-9.6V3.4" />
      <path d="M7.6 14.6h8.8" />
      <path d="M11 17.4h.01M13.8 16.8h.01" />
    </>
  ),
  // the Possessed mark: an eye inside the ritual circle
  mark: (
    <>
      <circle cx="12" cy="12" r="9.4" />
      <path d="M5.8 12s2.5-3.9 6.2-3.9 6.2 3.9 6.2 3.9-2.5 3.9-6.2 3.9S5.8 12 5.8 12Z" />
      <path d="M12 10.2v3.6" />
    </>
  ),
  // the Arena: two rivals face off, a bolt between them
  arena: (
    <>
      <circle cx="5.4" cy="13" r="3.1" />
      <circle cx="18.6" cy="13" r="3.1" />
      <path d="M13.2 4.8 10.4 11h3.2l-2.6 6.4" />
      <path d="M3.2 20.2h5M15.8 20.2h5" />
    </>
  ),
}

export const SIGIL_NAMES = Object.keys(PATHS) as SigilName[]

export interface SigilProps extends Omit<SVGProps<SVGSVGElement>, 'name'> {
  name: SigilName
  size?: number | string
  /** Accessible name. Omit for decorative use (aria-hidden). */
  title?: string
}

export function Sigil({ name, size = 24, strokeWidth = 1.75, title, className, ...rest }: SigilProps) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      role={title ? 'img' : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
      focusable="false"
      className={cn('shrink-0', className)}
      {...rest}
    >
      {PATHS[name]}
    </svg>
  )
}
