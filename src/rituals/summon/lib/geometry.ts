/** Stage geometry: contain-fit rectangles in stage pixels (pure) + a ResizeObserver hook. */
import { useEffect, useState, type RefObject } from 'react'

export interface Rect {
  x: number
  y: number
  w: number
  h: number
}

/** largest rect of aspect w:h inside (bw x bh) */
export function fit(w: number, h: number, bw: number, bh: number): { w: number; h: number } {
  if (w <= 0 || h <= 0 || bw <= 0 || bh <= 0) return { w: 0, h: 0 }
  const k = Math.min(bw / w, bh / h)
  return { w: w * k, h: h * k }
}

/** share of the stage the photo may fill in review/select/refine, so the circle and smoke still frame it (M9) */
export const PHOTO_FILL = 0.8

/** the photo, centred in the stage and inset so the ritual stays visible around it */
export function photoRect(src: { w: number; h: number }, stage: { w: number; h: number }): Rect {
  const pad = Math.max(12, Math.min(stage.w, stage.h) * ((1 - PHOTO_FILL) / 2))
  const r = fit(src.w, src.h, stage.w - pad * 2, stage.h - pad * 2)
  return { x: (stage.w - r.w) / 2, y: (stage.h - r.h) / 2, ...r }
}

/** FLIP offsets for a bottom-centre transform origin, so the specimen's feet stay planted while it squashes. */
export function flipFrom(from: Rect, to: Rect): { x: number; y: number; s: number } {
  return { x: from.x + from.w / 2 - (to.x + to.w / 2), y: from.y + from.h - (to.y + to.h), s: to.w > 0 ? from.w / to.w : 1 }
}

/** the isolated specimen standing in the circle: feet at `floor` (fraction of stage height) */
export function specimenRect(cut: { w: number; h: number }, stage: { w: number; h: number }, floor: number): Rect {
  const r = fit(cut.w, cut.h, stage.w * 0.62, stage.h * floor * 0.86)
  return { x: (stage.w - r.w) / 2, y: stage.h * floor - r.h, ...r }
}

/** working-image crop box (pixels) -> stage pixels, given where the photo is drawn */
export function boxOnPhoto(box: Rect, img: { w: number; h: number }, photo: Rect): Rect {
  return {
    x: photo.x + (box.x / img.w) * photo.w,
    y: photo.y + (box.y / img.h) * photo.h,
    w: (box.w / img.w) * photo.w,
    h: (box.h / img.h) * photo.h,
  }
}

export function useBoxSize(ref: RefObject<HTMLElement | null>): { w: number; h: number } {
  const [size, setSize] = useState({ w: 0, h: 0 })
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const ro = new ResizeObserver(([entry]) => {
      const r = entry!.contentRect
      setSize((s) => (Math.abs(s.w - r.width) < 0.5 && Math.abs(s.h - r.height) < 0.5 ? s : { w: r.width, h: r.height }))
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [ref])
  return size
}
