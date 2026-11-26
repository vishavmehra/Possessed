import { useMemo } from 'react'
import { buildRidge, buildStars, buildTree } from './sceneArt'

/**
 * The moonlit backdrop of the stage: sky, stars, moon, a bare tree, two ridges, an iron fence, fog and ground.
 * Pure decoration (aria-hidden); every layer is drawn from seeded procedural data, nothing is an image.
 * The moon is placed by the same container variables as the apparition, so a raised ghost always hangs in front of it.
 */
export function GraveyardScene() {
  const stars = useMemo(() => buildStars(), [])
  const tree = useMemo(() => buildTree(), [])
  const farRidge = useMemo(() => buildRidge('far', 58, 26), [])
  const nearRidge = useMemo(() => buildRidge('near', 62, 20, 7), [])
  return (
    <div className="gy-scene" aria-hidden>
      <div className="gy-sky" />
      {stars.map((s, i) => (
        <span
          key={i}
          className="gy-star"
          data-twinkle={s.twinkle ? '' : undefined}
          style={{ left: `${s.x}cqw`, top: `${s.y}cqh`, width: s.size, height: s.size, animationDelay: `${s.delay}s` }}
        />
      ))}
      <div className="gy-moon-halo" />
      <div className="gy-moon" />

      <svg className="gy-tree" viewBox="0 0 100 140" preserveAspectRatio="xMidYMax meet" focusable="false">
        <path d={tree.trunk} className="stroke-ink" strokeWidth={3.2} strokeLinecap="round" fill="none" />
        <path d={tree.twigs} className="stroke-ink" strokeWidth={1.4} strokeLinecap="round" fill="none" />
      </svg>

      <svg className="gy-ridge gy-ridge--far" viewBox="0 0 100 100" preserveAspectRatio="none" focusable="false">
        <path d={farRidge} className="fill-crypt" />
      </svg>
      <svg className="gy-fence" width="100%" height="100%" focusable="false">
        <defs>
          <pattern id="gy-fence-pat" width="13" height="64" patternUnits="userSpaceOnUse">
            <path d="M5.5 64V12L6.5 3L7.5 12V64M0 24H13M0 50H13" className="stroke-ink" strokeWidth={1.4} fill="none" />
          </pattern>
        </defs>
        <rect width="100%" height="100%" fill="url(#gy-fence-pat)" />
      </svg>
      <svg className="gy-ridge gy-ridge--near" viewBox="0 0 100 100" preserveAspectRatio="none" focusable="false">
        <path d={nearRidge} className="fill-tomb" />
      </svg>
      <div className="gy-fog gy-fog--back" />
      <div className="gy-ground" />
    </div>
  )
}

/** Fog and vignette that sit IN FRONT of the stones and the ghost. Never intercepts input. */
export function GraveyardAtmosphere() {
  return (
    <div className="gy-atmos" aria-hidden>
      <div className="gy-fog gy-fog--front" />
      <div className="gy-vignette" />
    </div>
  )
}
