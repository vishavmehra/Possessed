import { useCallback, useEffect, useId, useRef, type CSSProperties, type HTMLAttributes, type ReactNode } from 'react'
import { Lock } from 'lucide-react'
import { toast } from '@/components/ui/Toaster'
import { useMediaQuery } from '@/components/ui/hooks'
import { cn } from '@/lib/utils'
import { useReducedMotion } from '@/state/session'
import { releaseCard, tapCard, useGyro } from './gyro'

/**
 * HoloCard — the collectible card shell (personality cards, Codex entries, calling cards).
 * Pointer/touch tilt (≤ maxTilt°, text never distorted), moving holographic foil + glare that follow the
 * pointer, optional device tilt (`gyro`, never required). Reduced motion → static foil, no tilt.
 * Device tilt: on by default for touch-first devices. The card you last tapped follows the phone; on iOS that first tap
 * also asks for motion access (the browser requires a gesture, see ./gyro.ts). A "no" keeps touch tilt and says so once.
 * States: `selected` (violet edge + slab), `locked` (dimmed + lock + reason), `rarity="cursed"` (blood foil +
 * scan-jitter). Renders a <button> when `onClick` is given (pass aria-pressed for toggles), else a <div>.
 * A locked button stays focusable (aria-disabled) so the reason can be read; its onClick is not called.
 */
export type HoloFoil = 'ectoplasm' | 'violet' | 'candy' | 'blood' | 'bone' | 'prism'
export type HoloRarity = 'common' | 'rare' | 'mythic' | 'cursed'

export interface HoloCardProps extends Omit<HTMLAttributes<HTMLElement>, 'children' | 'onClick'> {
  children: ReactNode
  onClick?: () => void
  /** CSS colour for the art glow (e.g. the personality's primary). */
  accent?: string
  foil?: HoloFoil
  rarity?: HoloRarity
  selected?: boolean
  locked?: boolean
  /** shown on the lock overlay, e.g. "Unlocks after 10 creatures" */
  lockedReason?: string
  /** pointer/touch tilt (default true) */
  tilt?: boolean
  /** follow device orientation (the last-tapped card). Default: on for touch-first devices, off for mouse devices. */
  gyro?: boolean
  maxTilt?: number
  disabled?: boolean
  'aria-pressed'?: boolean
  /** decoration pinned to the card's corner, outside the clipped face (e.g. a "chosen" check sticker) */
  badge?: ReactNode
}

export function HoloCard({
  children,
  onClick,
  accent,
  foil = 'prism',
  rarity = 'common',
  selected,
  locked,
  lockedReason,
  tilt = true,
  gyro,
  maxTilt = 9,
  disabled,
  badge,
  className,
  style,
  ...rest
}: HoloCardProps) {
  const reduced = useReducedMotion()
  const ref = useRef<HTMLElement | null>(null)
  const frame = useRef(0)
  const live = tilt && !reduced
  const id = useId()
  const touchFirst = useMediaQuery('(hover: none) and (pointer: coarse)')
  const gyroOn = (gyro ?? touchFirst) && live
  const gy = useGyro()
  const following = gyroOn && gy.status === 'granted' && gy.active === id

  const write = useCallback(
    (x: number, y: number) => {
      const el = ref.current
      if (!el) return
      cancelAnimationFrame(frame.current)
      frame.current = requestAnimationFrame(() => {
        el.style.setProperty('--rx', `${((0.5 - y) * 2 * maxTilt).toFixed(2)}deg`)
        el.style.setProperty('--ry', `${((x - 0.5) * 2 * maxTilt).toFixed(2)}deg`)
        el.style.setProperty('--px', `${(x * 100).toFixed(1)}%`)
        el.style.setProperty('--py', `${(y * 100).toFixed(1)}%`)
      })
    },
    [maxTilt],
  )

  const settle = useCallback(() => {
    const el = ref.current
    if (!el) return
    cancelAnimationFrame(frame.current)
    el.dataset.settling = ''
    el.style.setProperty('--rx', '0deg')
    el.style.setProperty('--ry', '0deg')
    window.setTimeout(() => {
      if (ref.current) delete ref.current.dataset.settling
    }, 520)
  }, [])

  const fromPointer = (e: React.PointerEvent<HTMLElement>) => {
    if (!live) return
    const r = e.currentTarget.getBoundingClientRect()
    write(Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)))
  }

  // Device tilt for the card in hand: only while permission is granted and this is the last-tapped card.
  useEffect(() => {
    if (!following) return
    const el = ref.current
    let base: { b: number; g: number } | null = null
    const onTilt = (e: DeviceOrientationEvent) => {
      if (e.beta == null || e.gamma == null) return
      base ??= { b: e.beta, g: e.gamma }
      const clamp = (v: number) => Math.max(0, Math.min(1, v))
      write(clamp(0.5 + (e.gamma - base.g) / 50), clamp(0.5 + (e.beta - base.b) / 50))
      el?.setAttribute('data-active', '')
    }
    window.addEventListener('deviceorientation', onTilt)
    return () => {
      window.removeEventListener('deviceorientation', onTilt)
      el?.removeAttribute('data-active')
      settle()
    }
  }, [following, write, settle])

  useEffect(() => () => releaseCard(id), [id])

  // First tap on a card = the user gesture iOS needs for motion access; it also hands this card the phone's tilt.
  const onTap = () => {
    if (!gyroOn) return
    void tapCard(id, () =>
      toast('Tilt by phone is off', { id: 'gyro-denied', description: 'Touch and drag a card to tilt it instead. Motion access can be allowed in the browser settings.' }),
    )
  }

  useEffect(() => () => cancelAnimationFrame(frame.current), [])

  const Tag = onClick ? 'button' : 'div'
  return (
    <Tag
      {...rest}
      ref={ref as never}
      type={onClick ? 'button' : undefined}
      onClick={
        onClick
          ? () => {
              onTap()
              if (!locked) onClick()
            }
          : gyroOn
            ? onTap
            : undefined
      }
      disabled={onClick ? disabled : undefined}
      aria-disabled={(onClick && locked) || rest['aria-disabled'] || undefined}
      className={cn('holo block w-full text-left [touch-action:pan-y]', onClick && 'cursor-pointer disabled:cursor-not-allowed', className)}
      style={{ '--holo-accent': accent, ...style } as CSSProperties}
      data-foil={rarity === 'cursed' ? undefined : foil}
      data-rarity={rarity}
      data-selected={selected ? '' : undefined}
      data-locked={locked ? '' : undefined}
      data-static={live ? undefined : ''}
      onPointerEnter={(e) => {
        if (!live) return
        e.currentTarget.setAttribute('data-active', '')
        fromPointer(e)
      }}
      onPointerMove={fromPointer}
      onPointerDown={(e) => {
        if (!live || e.pointerType === 'mouse') return
        e.currentTarget.setAttribute('data-active', '')
        fromPointer(e)
      }}
      onPointerLeave={(e) => {
        e.currentTarget.removeAttribute('data-active')
        settle()
      }}
      onPointerCancel={(e) => {
        e.currentTarget.removeAttribute('data-active')
        settle()
      }}
      onPointerUp={(e) => {
        if (e.pointerType !== 'mouse') {
          e.currentTarget.removeAttribute('data-active')
          settle()
        }
      }}
    >
      <span className="holo__body block">
        {children}{' '}
        <span aria-hidden className="holo__foil" />
        <span aria-hidden className="holo__sparkle" />
        <span aria-hidden className="holo__glare" />
        {locked && (
          <span className="holo__lock absolute inset-0 z-[5] grid place-items-center bg-void/55 p-4 text-center">
            <span className="flex flex-col items-center gap-2">
              <span className="grid size-12 place-items-center rounded-full border-[3px] border-bone bg-crypt text-bone shadow-hard-sm">
                <Lock className="size-5" strokeWidth={2} aria-hidden />
              </span>
              {lockedReason && <span className="paper rounded-[3px] border-2 border-ink px-2 py-1 font-mono text-micro font-bold uppercase text-void">{lockedReason}</span>}
            </span>
          </span>
        )}
      </span>
      {badge && (
        <span aria-hidden className="pointer-events-none absolute -top-2 -right-2 z-[6]">
          {badge}
        </span>
      )}
    </Tag>
  )
}
