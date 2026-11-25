import type { CSSProperties, ReactNode, RefObject } from 'react'
import { DOORWAY } from './doorNodes'

/**
 * The CSS door: first paint on every device, the whole door on mobile / no WebGL / GLB failure.
 * Pure DOM + CSS (no three, no gsap): the GSAP master timeline in the live layer drives the leaves through the
 * handle; without it, `open` flips a CSS transition (or snaps, under reduced motion).
 * Children = the creature slot, painted between the portal and the leaves.
 */
export interface CssDoorHandle {
  leafL: HTMLDivElement | null
  leafR: HTMLDivElement | null
  glow: HTMLDivElement | null
  root: HTMLDivElement | null
}

export function CssDoor({
  open,
  mode,
  handle,
  children,
  overlay,
}: {
  open: boolean
  /** 'glb' hides every CSS part except the children (the GLB canvas renders the door) */
  mode: 'css' | 'glb'
  /** stable object owned by the page; the elements are written into it (read by the GSAP timeline) */
  handle: RefObject<CssDoorHandle>
  children?: ReactNode
  /** painted above the leaves (caption bubble) */
  overlay?: ReactNode
}) {
  const h = handle.current
  const style = {
    '--door-bottom': `${DOORWAY.bottom * 100}%`,
    '--door-h': `${DOORWAY.height * 100}%`,
    '--door-aspect': DOORWAY.aspect,
  } as CSSProperties

  return (
    <div
      className="door"
      data-open={open ? '' : undefined}
      data-mode={mode}
      style={style}
      ref={(el) => {
            h.root = el
          }}
    >
      <div className="door__spill" aria-hidden />
      <div className="door__opening">
        <div className="door__portal" aria-hidden>
          <div
            className="door__glow"
            ref={(el) => {
            h.glow = el
          }}
          />
        </div>
        <ArchFrame />
        <div className="door__slot">{children}</div>
        <div className="door__leaves" aria-hidden>
          <div
            className="door__leaf door__leaf--l"
            ref={(el) => {
            h.leafL = el
          }}
          >
            <LeafFace side="l" />
          </div>
          <div
            className="door__leaf door__leaf--r"
            ref={(el) => {
            h.leafR = el
          }}
          >
            <LeafFace side="r" />
          </div>
        </div>
        <span className="door__lamp door__lamp--l" aria-hidden />
        <span className="door__lamp door__lamp--r" aria-hidden />
        <div className="door__step" aria-hidden />
        <div className="door__slot">{overlay}</div>
      </div>
    </div>
  )
}

/** Stone arch + jambs, drawn around the opening (viewBox units: opening = 100 wide). */
function ArchFrame() {
  // opening = x 10..110, y 20..192 (100 x 172, aspect 0.582); inner arch r 50 at (60, 70); 10 units of stone
  return (
    <svg className="door__frame" viewBox="0 0 120 192" preserveAspectRatio="none" aria-hidden>
      <path className="door__frame-stone" d="M0 192 V70 A60 60 0 0 1 120 70 V192 H110 V70 A50 50 0 0 0 10 70 V192 Z" />
      <path className="door__frame-joints" d="M5 70 A55 55 0 0 1 115 70" />
      <path
        className="door__frame-jamb"
        d="M0 92 H10 M0 116 H10 M0 140 H10 M0 164 H10 M110 92 H120 M110 116 H120 M110 140 H120 M110 164 H120"
      />
      <rect className="door__keystone" x="51" y="5" width="18" height="18" rx="2" />
      <path className="door__keystone-eye" d="M54 14s2.6-3.6 6-3.6 6 3.6 6 3.6-2.6 3.6-6 3.6-6-3.6-6-3.6Z" />
      <circle className="door__keystone-pupil" cx="60" cy="14" r="1.5" />
    </svg>
  )
}

/** One leaf: planks, two iron straps, rivets and HALF of the sigil ring (the eye splits when the door opens). */
function LeafFace({ side }: { side: 'l' | 'r' }) {
  return (
    <>
      <span className="door__strap" style={{ top: '14%' }} />
      <span className="door__strap" style={{ top: '86%' }} />
      <svg className={`door__sigil door__sigil--${side}`} viewBox="0 0 100 100" aria-hidden>
        <circle cx="50" cy="50" r="40" className="door__sigil-ring" />
        <circle cx="50" cy="50" r="32" className="door__sigil-ring door__sigil-ring--thin" />
        <path d="M24 50s11-15 26-15 26 15 26 15-11 15-26 15-26-15-26-15Z" className="door__sigil-eye" />
        <circle cx="50" cy="50" r="6.5" className="door__sigil-pupil" />
        <path d="M50 4v8M50 88v8M4 50h8M88 50h8M17.5 17.5l5.6 5.6M76.9 76.9l5.6 5.6M17.5 82.5l5.6-5.6M76.9 23.1l5.6-5.6" className="door__sigil-ring door__sigil-ring--thin" />
      </svg>
      <span className="door__handle" />
    </>
  )
}
