import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { cn } from '@/lib/utils'
import { useReducedMotion } from '@/state/session'

/**
 * KineticTitle — Unbounded display line whose letters rise out of a slot, staggered (CSS-only, cheap).
 * Screen readers get the plain string once. Non-Latin scripts (Hindi) animate per WORD so conjuncts and
 * matras are never split. Reduced motion → plain static text.
 *
 *   <KineticTitle as="h1" size="display" text="Choose its spirit" />
 *   <KineticTitle text="Two objects. One questionable experiment." trigger="inView" replayKey={n} />
 */
export interface KineticTitleProps {
  text: string
  as?: 'h1' | 'h2' | 'h3' | 'p' | 'span'
  size?: 'hero' | 'display' | 'title'
  /** mount = play immediately; inView = play when 35% visible */
  trigger?: 'mount' | 'inView'
  /** ms between letters (default 28) */
  stagger?: number
  /** ms before the first letter */
  delay?: number
  /** change to replay the reveal */
  replayKey?: string | number
  className?: string
  id?: string
}

const SIZE = { hero: 'text-hero', display: 'text-display', title: 'text-title' } as const
const LATIN = /^[\p{Script=Latin}\p{Script=Common}\p{Script=Inherited}]*$/u

function graphemes(word: string): string[] {
  if (typeof Intl !== 'undefined' && 'Segmenter' in Intl) {
    const seg = new Intl.Segmenter(undefined, { granularity: 'grapheme' })
    return Array.from(seg.segment(word), (s) => s.segment)
  }
  return Array.from(word)
}

export function KineticTitle({ text, as: Tag = 'h2', size = 'display', trigger = 'mount', stagger = 28, delay = 0, replayKey, className, id }: KineticTitleProps) {
  const reduced = useReducedMotion()
  const ref = useRef<HTMLElement>(null)
  const [visible, setVisible] = useState(trigger === 'mount')

  useEffect(() => {
    if (trigger !== 'inView' || reduced) return
    const el = ref.current
    if (!el || typeof IntersectionObserver === 'undefined') {
      setVisible(true)
      return
    }
    const io = new IntersectionObserver(
      ([entry]) => {
        if (entry?.isIntersecting) {
          setVisible(true)
          io.disconnect()
        }
      },
      { threshold: 0.35 },
    )
    io.observe(el)
    return () => io.disconnect()
  }, [trigger, reduced, replayKey])

  const words = useMemo(() => {
    const perWord = !LATIN.test(text)
    let i = 0
    return text.split(/(\s+)/).map((w) => {
      if (/^\s+$/.test(w)) return { space: true as const, value: w }
      const units = perWord ? [w] : graphemes(w)
      return { space: false as const, units: units.map((u) => ({ u, i: i++ })) }
    })
  }, [text])

  const classes = cn('kinetic font-display text-bone', SIZE[size], className)

  if (reduced) {
    return (
      <Tag id={id} className={classes}>
        {text}
      </Tag>
    )
  }

  return (
    <Tag id={id} ref={ref as never} className={classes} data-paused={visible ? undefined : ''} key={replayKey}>
      <span className="sr-only">{text}</span>
      <span aria-hidden style={{ '--kinetic-stagger': `${stagger}ms`, '--kinetic-delay': `${delay}ms` } as CSSProperties}>
        {words.map((w, wi) =>
          w.space ? (
            <span key={wi}>{w.value}</span>
          ) : (
            <span key={wi} className="inline-block whitespace-nowrap">
              {w.units.map(({ u, i }) => (
                <span key={i} className="kinetic__unit" style={{ '--i': i } as CSSProperties}>
                  {u}
                </span>
              ))}
            </span>
          ),
        )}
      </span>
    </Tag>
  )
}
