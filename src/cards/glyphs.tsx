import type { ReactNode } from 'react'

/**
 * Archetype glyphs for the twelve personality cards (PersonalityPreset.archetypeGlyph). Same grammar as
 * <Sigil>: 24×24, round caps, currentColor. Each card is identifiable without reading its name.
 */
export const GLYPHS: Record<string, ReactNode> = {
  spotlight: (
    <>
      <path d="M3.6 7.4 9.2 4.4l2.2 4.1-5.6 3Z" />
      <path d="M11 6.6 20.4 12M10.4 9.6l6.2 11M8.1 11.6l1.3 8.8" />
      <path d="M5.4 12.6 4.2 16" />
    </>
  ),
  nightcap: (
    <>
      <path d="M4.6 16.4c.8-6.4 5-10.6 10.6-10.6 2.6 0 4 2.2 2.6 4.8-1.8-.9-3.9-.2-4.7 1.7" />
      <path d="M3.4 16.4h13.2v3.2H3.4Z" />
      <circle cx="19.4" cy="12.4" r="1.9" />
      <path d="M8.2 11.4h.01M10.8 9.2h.01" />
    </>
  ),
  lightning: <path d="M13.4 2.6 5.6 13.2h5.6l-1.6 8.2 8.2-11h-5.6Z" />,
  eyebrow: (
    <>
      <path d="M4.2 8.6c3.4-3.6 10.4-4.2 15.6-.4" />
      <path d="M3.6 15s3.2-4.6 8.4-4.6 8.4 4.6 8.4 4.6-3.2 4.6-8.4 4.6S3.6 15 3.6 15Z" />
      <circle cx="12" cy="15" r="2.1" />
    </>
  ),
  dumbbell: (
    <>
      <path d="M7 12h10" />
      <rect x="3.2" y="7.4" width="3.8" height="9.2" rx="1.2" />
      <rect x="17" y="7.4" width="3.8" height="9.2" rx="1.2" />
      <path d="M1.8 10.2v3.6M22.2 10.2v3.6" />
    </>
  ),
  signet: (
    <>
      <circle cx="12" cy="15.2" r="5.6" />
      <path d="M9.4 9.9 8.2 6.6 12 3.2l3.8 3.4-1.2 3.3" />
      <path d="M8.2 6.6h7.6" />
    </>
  ),
  whistle: (
    <>
      <path d="M3.4 11.2h10.2a4.2 4.2 0 1 1-4.2 4.2" />
      <path d="M3.4 11.2v4.2" />
      <circle cx="13.6" cy="15.4" r="1.2" />
      <path d="M16.6 8.4l2.4-2.4M18.2 11.2h3M14.6 7.2V4" />
    </>
  ),
  'red-string': (
    <>
      <circle cx="5.2" cy="5.6" r="1.8" />
      <circle cx="18.6" cy="8.4" r="1.8" />
      <circle cx="7.6" cy="18.4" r="1.8" />
      <circle cx="18" cy="19.2" r="1.8" />
      <path d="m6.9 6.2 9.9 1.9M17.8 10l-9.3 6.8M9.4 18.6l6.8.5M6.9 7.4l.6 9.2" />
    </>
  ),
  'third-eye': (
    <>
      <path d="M3.4 14.2s3.4-5 8.6-5 8.6 5 8.6 5-3.4 5-8.6 5-8.6-5-8.6-5Z" />
      <circle cx="12" cy="14.2" r="2.4" />
      <path d="M12 2.8v3M6.4 4.8l1.6 2.4M17.6 4.8 16 7.2" />
    </>
  ),
  candle: (
    <>
      <path d="M8.2 10.4h7.6v10.2H8.2Z" />
      <path d="M12 2.8c1.8 2 2.4 3.4 1.6 4.8-.8 1.3-2.4 1.3-3.2 0-.8-1.4-.2-2.8 1.6-4.8Z" />
      <path d="M12 8.2v2.2M15.8 12.6c.8.6 1 1.6.6 2.6M5.6 20.6h12.8" />
    </>
  ),
  anchor: (
    <>
      <circle cx="12" cy="4.8" r="1.9" />
      <path d="M12 6.7v14.2M7.6 10.2h8.8" />
      <path d="M4.4 13.8c.4 4.2 3.6 7 7.6 7.1 4-.1 7.2-2.9 7.6-7.1M4.4 13.8l-1.4 1.6M19.6 13.8l1.4 1.6" />
    </>
  ),
  'blank-tag': (
    <>
      <path d="M9 2.8h6l2.4 3.6v14.4a1.4 1.4 0 0 1-1.4 1.4H8a1.4 1.4 0 0 1-1.4-1.4V6.4Z" />
      <circle cx="12" cy="6.4" r="1.1" />
      <path d="M9.2 11.6h5.6M9.2 14.4h5.6M9.2 17.2h3.2" />
      <path d="m8.4 10 7.2 8.6" />
      <path d="M12 2.8c-.6-1.2.4-1.8 1.4-1" />
    </>
  ),
  clipboard: (
    <>
      <rect x="5" y="4.4" width="14" height="17" rx="2" />
      <path d="M9 4.4V3h6v1.4M9 2.8h6" />
      <path d="m8.4 11.4 1.6 1.6 2.8-3M8.4 16.8h7.2M14.6 12h1" />
    </>
  ),
}

export function ArchetypeGlyph({ name, size = 24, className, strokeWidth = 1.6 }: { name: string; size?: number; className?: string; strokeWidth?: number }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      focusable="false"
      className={className}
    >
      {GLYPHS[name] ?? <circle cx="12" cy="12" r="7" />}
    </svg>
  )
}
