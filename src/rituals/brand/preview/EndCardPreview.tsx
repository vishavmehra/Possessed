import { Stamp } from '@/components/ui'
import { endCardColours, inkOn } from '@/engine/reel/brandKit'
import { palette } from '@/styles/tokens'
import type { BrandDraft } from '../brandDraft'
import { useLogoUrl } from '../fields/useLogoUrl'

/**
 * Layout preview of the reel end card. It mirrors what drawEndCard paints from ReelBrand: logo plate, name, tagline,
 * a CTA pill in the primary colour with a hard shadow in the secondary, and the two-tone rule. The colours go through
 * the same guard as the renderer (endCardColours), so a too-dark pick shows as the reel will draw it. The exported
 * reel draws this on canvas; this is a layout preview, not the exported pixels (a light logo on transparency gets a
 * dark plate on the reel; here the plate is always bone).
 */
export function EndCardPreview({ draft }: { draft: BrandDraft }) {
  const name = draft.name.trim() || 'Your brand'
  const tagline = draft.tagline.trim()
  const cta = draft.cta.trim() || 'Learn more'
  const logoUrl = useLogoUrl(draft.logo)
  const { accent, secondary = accent } = endCardColours({ accent: draft.primary, secondary: draft.secondary }, palette.ecto)
  const ink = inkOn(accent)
  const label = `End card preview: ${logoUrl ? 'logo, ' : ''}${name}${tagline ? `, tagline ${tagline}` : ''}, button ${cta}${draft.requireHumanApproval ? ', marked as a draft awaiting approval' : ''}`

  return (
    <div role="img" aria-label={label} className="relative aspect-[9/16] w-40 shrink-0 -rotate-2 overflow-hidden rounded-card border-[3px] border-bone bg-void shadow-hard">
      <div aria-hidden className="flex h-full flex-col justify-between">
        <div className="h-1.5 w-full" style={{ background: accent }} />
        <div className="flex flex-1 flex-col gap-2 px-3.5 pt-4">
          {logoUrl && (
            <span className="mb-1 inline-grid max-w-full place-items-center self-center rounded-sticker border-2 border-bone bg-bone p-1.5" style={{ boxShadow: `3px 3px 0 ${secondary}` }}>
              <img src={logoUrl} alt="" className="max-h-7 max-w-24 object-contain" draggable={false} />
            </span>
          )}
          <p className="font-display text-small leading-tight break-words text-bone">{name}</p>
          {tagline && <p className="text-micro leading-snug break-words text-ash">{tagline}</p>}
        </div>
        <div className="flex flex-col items-center gap-2.5 px-3 pb-3">
          <span className="max-w-full rounded-control px-3.5 py-1.5 text-center font-sans text-micro leading-tight font-bold break-words" style={{ background: accent, color: ink, boxShadow: `3px 3px 0 ${secondary}` }}>
            {cta}
          </span>
          <span className="flex h-0.5 w-14">
            <span className="flex-1 rounded-l-full" style={{ background: accent }} />
            <span className="flex-1 rounded-r-full" style={{ background: secondary }} />
          </span>
        </div>
        <p className="border-t border-slab px-3 py-2 text-center font-mono text-micro uppercase leading-tight tracking-label text-dust">
          Possessed
          <br />
          Every product just got a soul
        </p>
      </div>
      {draft.requireHumanApproval && <Stamp tone="candy" size="sm" rotate={-12} animate className="pointer-events-none absolute top-[34%] left-1/2 -translate-x-1/2 whitespace-nowrap">Draft: awaiting approval</Stamp>}
    </div>
  )
}
