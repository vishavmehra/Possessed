import { useEffect, useRef, useState, type ElementType } from 'react'
import { cn } from '@/lib/utils'
import { useReducedMotion } from '@/state/session'

/**
 * GlitchText — the possession glitch (~300 ms RGB split + jitter) played whenever `text` changes, e.g. on a
 * personality swap. Not on first render. Reduced motion → a brief opacity dip instead (docs/10 §12.2).
 *
 *   <GlitchText as="h2" className="font-display text-title" text={personality.name} />
 */
export function GlitchText({ text, as: Tag = 'span', className }: { text: string; as?: ElementType; className?: string }) {
  const reduced = useReducedMotion()
  const [mode, setMode] = useState<'idle' | 'glitch' | 'swap'>('idle')
  const first = useRef(true)

  useEffect(() => {
    if (first.current) {
      first.current = false
      return
    }
    setMode(reduced ? 'swap' : 'glitch')
    const t = window.setTimeout(() => setMode('idle'), reduced ? 30 : 320)
    return () => window.clearTimeout(t)
  }, [text, reduced])

  return (
    <Tag
      className={cn('glitch', className)}
      data-text={text}
      data-glitching={mode === 'glitch' ? '' : undefined}
      data-swap={mode === 'swap' ? '' : undefined}
      key={mode === 'glitch' ? text : undefined}
    >
      {text}
    </Tag>
  )
}
