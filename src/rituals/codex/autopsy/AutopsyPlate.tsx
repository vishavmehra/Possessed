import { useMemo, type ReactNode } from 'react'
import { motion } from 'motion/react'
import type { Product } from '@shared/schemas'
import type { AlphaMask } from '@/engine/rig/mesh'
import { useImageUrl } from '@/services/images'
import { useReducedMotion } from '@/state/session'
import { currentPalette } from '@/styles/tokens'
import { duration, ease } from '@/styles/motion'
import { anchorBox, edgesPath, LAYER_LABEL, layerStat, polygonPoints, sourceLine, type AvailableLayer } from './autopsyView'

/** Alpha mask -> PNG data URL (bone on transparent), drawn once per mask. */
function maskUrl(m: AlphaMask, colour: string): string | null {
  if (typeof document === 'undefined') return null
  const c = document.createElement('canvas')
  c.width = m.width
  c.height = m.height
  const ctx = c.getContext('2d')
  if (!ctx) return null
  const hex = colour.replace('#', '')
  const r = Number.parseInt(hex.slice(0, 2), 16)
  const g = Number.parseInt(hex.slice(2, 4), 16)
  const b = Number.parseInt(hex.slice(4, 6), 16)
  const img = ctx.createImageData(m.width, m.height)
  for (let i = 0; i < m.alpha.length; i++) {
    const o = i * 4
    img.data[o] = r
    img.data[o + 1] = g
    img.data[o + 2] = b
    img.data[o + 3] = m.alpha[i] as number
  }
  ctx.putImageData(img, 0, 0)
  return c.toDataURL('image/png')
}

/**
 * The 2D autopsy plate laid over the stage: the cutout (or photo, or mask) drawn in an SVG whose viewBox is the
 * cutout's own pixel size, so every normalised coordinate from the engine lands exactly where it belongs.
 * No second renderer; the live creature keeps running underneath.
 */
export function AutopsyPlate({ layer, product }: { layer: AvailableLayer; product: Product }) {
  const reduced = useReducedMotion()
  const W = product.cutoutSize.w
  const H = product.cutoutSize.h
  const cutout = useImageUrl(product.cutout)
  const photo = useImageUrl(layer.id === 'photo' ? layer.data.image : null)
  const storedMask = useImageUrl(layer.id === 'mask' && 'image' in layer.data ? layer.data.image : null)
  const alpha = layer.id === 'mask' && 'alpha' in layer.data ? layer.data.alpha : null
  const derivedMask = useMemo(() => (alpha ? maskUrl(alpha, currentPalette().bone) : null), [alpha])
  const wire = layer.id === 'wireframe' ? layer.data.outline : null
  const wirePaths = useMemo(() => (wire ? { inner: edgesPath(wire, wire.edges, W, H), rim: edgesPath(wire, wire.boundaryEdges, W, H) } : null), [wire, W, H])
  const stat = layerStat(layer)

  const under = (opacity: number) => (cutout ? <image href={cutout} width={W} height={H} opacity={opacity} preserveAspectRatio="none" /> : null)

  let art: ReactNode = null
  switch (layer.id) {
    case 'photo':
      // drawn outside the cutout-shaped viewBox (below): the photo has its own aspect and should fill the plate
      art = null
      break
    case 'mask': {
      const href = storedMask ?? derivedMask
      art = href ? <image href={href} width={W} height={H} preserveAspectRatio="none" /> : null
      break
    }
    case 'polygon': {
      const pts = polygonPoints(layer.data.points, W, H)
      art = (
        <>
          {under(0.22)}
          <polygon points={pts} fill="var(--color-violet)" fillOpacity={0.14} stroke="var(--color-bone)" strokeWidth={2} strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
          {layer.data.points.map((p, i) => (
            <circle key={i} cx={p.x * W} cy={p.y * H} r={Math.max(W, H) / 160} fill="var(--color-violet)" stroke="var(--color-ink)" strokeWidth={1} vectorEffect="non-scaling-stroke" />
          ))}
        </>
      )
      break
    }
    case 'wireframe':
      art = wirePaths && (
        <>
          {under(0.3)}
          <path d={wirePaths.inner} fill="none" stroke="var(--color-bone)" strokeOpacity={0.5} strokeWidth={1} vectorEffect="non-scaling-stroke" />
          <path d={wirePaths.rim} fill="none" stroke="var(--color-violet)" strokeWidth={2.5} strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
        </>
      )
      break
    case 'anchor': {
      const b = anchorBox(layer.data.anchor, W, H)
      const k = Math.min(b.w, b.h) * 0.22
      const corners = `M${-b.w / 2} ${-b.h / 2 + k}V${-b.h / 2}H${-b.w / 2 + k}M${b.w / 2 - k} ${-b.h / 2}H${b.w / 2}V${-b.h / 2 + k}M${b.w / 2} ${b.h / 2 - k}V${b.h / 2}H${b.w / 2 - k}M${-b.w / 2 + k} ${b.h / 2}H${-b.w / 2}V${b.h / 2 - k}`
      art = (
        <>
          {under(0.75)}
          <g transform={`translate(${b.cx} ${b.cy}) rotate(${b.deg})`}>
            <rect x={-b.w / 2} y={-b.h / 2} width={b.w} height={b.h} fill="var(--color-violet)" fillOpacity={0.12} stroke="var(--color-violet)" strokeDasharray="6 5" strokeWidth={1.5} vectorEffect="non-scaling-stroke" />
            <path d={corners} fill="none" stroke="var(--color-bone)" strokeWidth={3} vectorEffect="non-scaling-stroke" />
            <path d={`M${-k} 0H${k}M0 ${-k}V${k}`} stroke="var(--color-bone)" strokeWidth={1.5} vectorEffect="non-scaling-stroke" />
          </g>
        </>
      )
      break
    }
    case 'creature':
      art = null
  }

  return (
    <motion.div
      key={layer.id}
      initial={{ opacity: reduced ? 1 : 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: reduced ? 0 : duration.card, ease: ease.out }}
      className="absolute inset-0 rounded-panel bg-void"
      data-autopsy-layer={layer.id}
      aria-hidden
    >
      {layer.id === 'photo' ? (
        photo && <img src={photo} alt="" draggable={false} className="absolute inset-x-[8%] top-[8%] h-[64%] w-[84%] object-contain sm:h-[76%]" />
      ) : (
        <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMidYMid meet" className="absolute inset-x-[8%] top-[8%] h-[64%] w-[84%] overflow-visible sm:h-[76%]">
          {art}
        </svg>
      )}
      <div className="paper absolute top-4 left-4 max-w-[min(17rem,calc(100%-9rem))] rotate-[-1.2deg] rounded-stamp px-3 py-2 text-void shadow-hard-sm">
        <span className="tape" data-pos="tl" aria-hidden />
        <p className="font-mono text-label font-bold uppercase tracking-label">{LAYER_LABEL[layer.id]}</p>
        {stat && <p className="font-mono text-micro uppercase tabular-nums">{stat}</p>}
        <p className="mt-1 hidden border-t border-dashed border-ink/50 pt-1 text-micro leading-4 sm:block">{sourceLine(layer)}</p>
      </div>
      {/* small screens: the source line sits under the art (which gives up the bottom of the plate for it), clear of the
          specimen name that overlaps the stage's last 36 px, so the label never hides the top of the creature */}
      <p className="absolute inset-x-4 bottom-11 text-center text-micro leading-4 text-ash sm:hidden">{sourceLine(layer)}</p>
    </motion.div>
  )
}
