import { ImagePlus } from 'lucide-react'
import { Stamp } from '@/components/ui'
import { contrastRatio, palette } from '@/styles/tokens'
import { isHex, type BrandDraft } from '../brandDraft'
import { useLogoUrl } from '../fields/useLogoUrl'

/**
 * Layout preview of the reel end card. It mirrors ReelBrand (name, tagline, CTA, accent), the four things
 * drawEndCard actually paints. The exported reel draws this on canvas; this is not the exported pixels.
 * The logo and secondary colour are NOT drawn on reels yet, so they live on a separate "brand plate".
 */
export function EndCardPreview({ draft }: { draft: BrandDraft }) {
  const name = draft.name.trim() || 'Your brand'
  const tagline = draft.tagline.trim()
  const cta = draft.cta.trim() || 'Learn more'
  const accent = isHex(draft.primary) ? draft.primary.trim() : palette.ecto
  const ink = contrastRatio(accent, palette.void) >= contrastRatio(accent, palette.bone) ? palette.void : palette.bone
  const label = `End card preview: ${name}${tagline ? `, tagline ${tagline}` : ''}, button ${cta}${draft.requireHumanApproval ? ', marked as a draft awaiting approval' : ''}`

  return (
    <div role="img" aria-label={label} className="relative aspect-[9/16] w-40 shrink-0 -rotate-2 overflow-hidden rounded-card border-[3px] border-bone bg-void shadow-hard">
      <div aria-hidden className="flex h-full flex-col justify-between">
        <div className="h-1.5 w-full" style={{ background: accent }} />
        <div className="flex flex-1 flex-col gap-2 px-3.5 pt-5">
          <p className="font-display text-small leading-tight break-words text-bone">{name}</p>
          {tagline && <p className="text-micro leading-snug break-words text-ash">{tagline}</p>}
        </div>
        <div className="flex justify-center px-3 pb-3">
          <span className="max-w-full rounded-control px-3.5 py-1.5 text-center font-sans text-micro leading-tight font-bold break-words" style={{ background: accent, color: ink }}>
            {cta}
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

export function BrandPlate({ draft }: { draft: BrandDraft }) {
  const url = useLogoUrl(draft.logo)
  return (
    <div className="flex w-40 shrink-0 flex-col gap-1.5">
      <div className="flex items-center gap-2">
        <span className="grid size-9 shrink-0 place-items-center overflow-hidden rounded-sticker border-2 border-rune bg-tomb">{url ? <img src={url} alt={`${draft.name.trim() || 'Brand'} logo`} className="max-h-full max-w-full object-contain" draggable={false} /> : <ImagePlus aria-hidden className="size-4 text-dust" strokeWidth={1.75} />}</span>
        <span aria-hidden className="size-5 rounded-full border-2 border-bone" style={{ background: isHex(draft.primary) ? draft.primary : palette.ecto }} />
        <span aria-hidden className="size-5 rounded-full border-2 border-bone" style={{ background: isHex(draft.secondary) ? draft.secondary : palette.violet }} />
      </div>
      <p className="font-mono text-micro uppercase leading-snug tracking-label text-dust">Brand plate. Not drawn on exported reels yet.</p>
    </div>
  )
}
