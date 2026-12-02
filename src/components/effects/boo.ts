/**
 * The "boo" easter egg, as imperative DOM + the Web Animations API (a one-second effect needs no React state).
 *
 *   const handle = startle({ host, point, reduced })   // nearest creature jumps, or a ghost does when none is on screen
 *   handle.target     'creature' | 'ghost'
 *   handle.dispose()  cancels everything it made (unmount, route change)
 *
 * Full motion: squash, jump, land (the creature's own `translate`/`scale` properties, so its transform is untouched),
 * a short burst of ectoplasm wisps and three tiny ghosts, and a "BOO!" sticker. Reduced motion: the creature dips to
 * half opacity and back, or a still ghost fades in and out. No movement, no particles.
 */
import { pickNearest, type Box } from './secretKeys'

/** Creature renderers in the app: the Possess stage, and the 2D thumbs (canvas or img fallback) used by grids and seats. */
export const CREATURE_SELECTOR = '[data-creature-stage], canvas[role="img"][aria-label*="a possessed"], img[alt*="a possessed"]'

export interface Point {
  x: number
  y: number
}

export interface StartleHandle {
  target: 'creature' | 'ghost'
  dispose: () => void
}

const GHOST_SVG =
  '<svg viewBox="0 0 48 56" width="100%" height="100%" aria-hidden="true" focusable="false" style="display:block;overflow:visible">' +
  '<path d="M6 52V23C6 10.5 14 3 24 3s18 7.5 18 20v29l-6-5-6 5-6-5-6 5-6-5Z" fill="var(--color-bone)" stroke="var(--color-ink)" stroke-width="3" stroke-linejoin="round"/>' +
  '<ellipse cx="17" cy="22" rx="3.6" ry="5" fill="var(--color-void)"/><ellipse cx="31" cy="22" rx="3.6" ry="5" fill="var(--color-void)"/>' +
  '<ellipse cx="24" cy="35" rx="3.4" ry="4.2" fill="var(--color-void)"/>' +
  '<path d="M9.5 41.5l3.4 3.4m0-3.4-3.4 3.4" stroke="var(--color-ink)" stroke-width="1.8" stroke-linecap="round" fill="none"/>' +
  '</svg>'

const rand = (min: number, max: number) => min + Math.random() * (max - min)

/**
 * The jump, written with the independent `translate` / `scale` / `rotate` properties so any existing `transform` stays.
 * Easing lives on each keyframe (it eases the segment that STARTS there) and the animation itself is linear, so the
 * offsets mean what they say: squash, launch, fall, small bounce, settle.
 */
const JUMP: Keyframe[] = [
  { translate: '0 0', scale: '1 1', rotate: '0deg', offset: 0, easing: 'ease-out' },
  { translate: '0 6px', scale: '1.1 0.86', rotate: '0deg', offset: 0.12, easing: 'cubic-bezier(0.2, 0.8, 0.3, 1)' },
  { translate: '0 -36px', scale: '0.92 1.16', rotate: '-4deg', offset: 0.38, easing: 'cubic-bezier(0.6, 0, 0.9, 0.5)' },
  { translate: '0 0', scale: '1.1 0.88', rotate: '2deg', offset: 0.62, easing: 'ease-out' },
  { translate: '0 -7px', scale: '0.98 1.03', rotate: '-1deg', offset: 0.78, easing: 'ease-in-out' },
  { translate: '0 0', scale: '1 1', rotate: '0deg', offset: 1 },
]
const JUMP_MS = 820
const DIP: Keyframe[] = [{ opacity: 1 }, { opacity: 0.45, offset: 0.35 }, { opacity: 1 }]

function make(host: HTMLElement, css: string, html = ''): HTMLElement {
  const el = document.createElement('div')
  el.style.cssText = css
  el.innerHTML = html
  host.appendChild(el)
  return el
}

/** Creatures on screen -> the one nearest to `point`, or null. */
export function findNearestCreature(point: Point, root: ParentNode = document): HTMLElement | null {
  const els = [...root.querySelectorAll<HTMLElement>(CREATURE_SELECTOR)]
  const boxes: Box[] = els.map((el) => el.getBoundingClientRect())
  const i = pickNearest(boxes, point, { width: window.innerWidth, height: window.innerHeight })
  return i >= 0 ? els[i] : null
}

function burst(host: HTMLElement, at: Point, track: (a: Animation, el: HTMLElement) => void) {
  // ectoplasm wisps
  for (let i = 0; i < 11; i++) {
    const size = rand(12, 26)
    const angle = (i / 11) * Math.PI * 2 + rand(-0.25, 0.25)
    const dist = rand(90, 190)
    const dx = Math.cos(angle) * dist
    const dy = Math.sin(angle) * dist * 0.8 - 18
    const el = make(
      host,
      `position:absolute;left:0;top:0;width:${size}px;height:${size}px;margin:${-size / 2}px 0 0 ${-size / 2}px;border-radius:50%;` +
        'background:radial-gradient(circle at 35% 30%,var(--color-bone),var(--color-ecto) 52%,transparent 72%);will-change:transform,opacity;opacity:0',
    )
    const a = el.animate(
      [
        { transform: `translate(${at.x}px,${at.y}px) scale(0.3)`, opacity: 0.95, easing: 'cubic-bezier(0.2, 0.8, 0.3, 1)' },
        { transform: `translate(${at.x + dx * 0.7}px,${at.y + dy * 0.7}px) scale(1)`, opacity: 0.9, offset: 0.45, easing: 'ease-out' },
        { transform: `translate(${at.x + dx * 1.15}px,${at.y + dy * 1.15 - 22}px) scale(0.15)`, opacity: 0 },
      ],
      { duration: rand(760, 1100), delay: rand(0, 90), easing: 'linear', fill: 'both' },
    )
    track(a, el)
  }
  // three tiny ghosts that float up
  for (let i = 0; i < 3; i++) {
    const size = rand(28, 42)
    const sway = rand(-46, 46)
    const el = make(host, `position:absolute;left:0;top:0;width:${size}px;height:${size * 1.17}px;margin:${-size / 2}px 0 0 ${-size / 2}px;opacity:0;will-change:transform,opacity`, GHOST_SVG)
    const a = el.animate(
      [
        { transform: `translate(${at.x}px,${at.y}px) scale(0.4) rotate(0deg)`, opacity: 0, easing: 'ease-out' },
        { transform: `translate(${at.x + sway * 0.5}px,${at.y - 50}px) scale(1) rotate(${sway > 0 ? 8 : -8}deg)`, opacity: 1, offset: 0.25, easing: 'ease-in-out' },
        { transform: `translate(${at.x + sway}px,${at.y - rand(120, 180)}px) scale(0.9) rotate(${sway > 0 ? -6 : 6}deg)`, opacity: 0 },
      ],
      { duration: rand(1200, 1600), delay: 60 + i * 110, easing: 'linear', fill: 'both' },
    )
    track(a, el)
  }
}

function sticker(host: HTMLElement, at: Point, track: (a: Animation, el: HTMLElement) => void) {
  const el = make(
    host,
    `position:absolute;left:0;top:0;padding:4px 9px;border:2px solid var(--color-ink);border-radius:6px;background:var(--color-bone);color:var(--color-void);` +
      `font:700 0.8125rem/1 var(--font-display);letter-spacing:0.02em;box-shadow:3px 3px 0 0 var(--color-ink);white-space:nowrap;opacity:0;will-change:transform,opacity`,
    'BOO!',
  )
  const x = Math.min(Math.max(at.x, 48), window.innerWidth - 48)
  const y = Math.min(Math.max(at.y, 40), window.innerHeight - 40)
  const a = el.animate(
    [
      { transform: `translate(${x}px,${y}px) translate(-50%,-50%) scale(0.2) rotate(-14deg)`, opacity: 0, easing: 'cubic-bezier(0.2, 1.4, 0.4, 1)' },
      { transform: `translate(${x}px,${y - 6}px) translate(-50%,-50%) scale(1.15) rotate(-8deg)`, opacity: 1, offset: 0.2, easing: 'ease-out' },
      { transform: `translate(${x}px,${y - 12}px) translate(-50%,-50%) scale(1) rotate(-8deg)`, opacity: 1, offset: 0.7, easing: 'ease-in' },
      { transform: `translate(${x}px,${y - 30}px) translate(-50%,-50%) scale(0.95) rotate(-8deg)`, opacity: 0 },
    ],
    { duration: 1100, easing: 'linear', fill: 'both' },
  )
  track(a, el)
}

export function startle({ host, point, reduced, root = document }: { host: HTMLElement; point: Point; reduced: boolean; root?: ParentNode }): StartleHandle {
  const animations: Animation[] = []
  const nodes: HTMLElement[] = []
  const timers: number[] = []
  let disposed = false

  const track = (a: Animation, el: HTMLElement) => {
    animations.push(a)
    nodes.push(el)
    a.onfinish = () => el.remove()
  }

  const creature = findNearestCreature(point, root)

  if (creature) {
    const r = creature.getBoundingClientRect()
    const center = { x: r.left + r.width / 2, y: r.top + r.height * 0.42 }
    if (reduced) {
      animations.push(creature.animate(DIP, { duration: 720, easing: 'ease-in-out' }))
    } else {
      animations.push(creature.animate(JUMP.map((k) => ({ ...k, transformOrigin: '50% 100%' })), { duration: JUMP_MS, easing: 'linear' }))
      burst(host, center, track)
      sticker(host, { x: center.x, y: r.top - 6 }, track)
    }
    return { target: 'creature', dispose }
  }

  // no creature on screen: a ghost that was hiding gets startled by the boo
  const w = Math.min(window.innerWidth * 0.3, 104)
  const x = Math.min(Math.max(point.x, w), window.innerWidth - w)
  const y = Math.min(Math.max(point.y, w * 1.4), window.innerHeight - w * 1.4)
  const ghost = make(host, `position:absolute;left:${x - w / 2}px;top:${y - w * 0.58}px;width:${w}px;height:${w * 1.17}px;opacity:0;will-change:transform,opacity`, GHOST_SVG)
  nodes.push(ghost)
  if (reduced) {
    const a = ghost.animate([{ opacity: 0 }, { opacity: 1, offset: 0.25 }, { opacity: 1, offset: 0.7 }, { opacity: 0 }], { duration: 1600, easing: 'ease-in-out', fill: 'both' })
    a.onfinish = () => ghost.remove()
    animations.push(a)
  } else {
    animations.push(ghost.animate([{ opacity: 0, translate: '0 18px' }, { opacity: 1, translate: '0 0' }], { duration: 180, easing: 'ease-out', fill: 'both' }))
    timers.push(
      window.setTimeout(() => {
        if (disposed) return
        const a = ghost.animate(
          JUMP.map((k) => ({ ...k, opacity: 1, transformOrigin: '50% 100%' })),
          { duration: JUMP_MS, easing: 'linear', fill: 'both' },
        )
        animations.push(a)
        burst(host, { x, y: y - w * 0.2 }, track)
        sticker(host, { x, y: y - w * 0.8 }, track)
        timers.push(
          window.setTimeout(() => {
            if (disposed) return
            const out = ghost.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 420, easing: 'ease-in', fill: 'both' })
            out.onfinish = () => ghost.remove()
            animations.push(out)
          }, JUMP_MS + 160),
        )
      }, 180),
    )
  }
  return { target: 'ghost', dispose }

  function dispose() {
    disposed = true
    timers.forEach((t) => window.clearTimeout(t))
    animations.forEach((a) => a.cancel())
    nodes.forEach((n) => n.remove())
  }
}
