import { useEffect } from 'react'
import { useLocation } from 'react-router'
import { ArrowLeft } from 'lucide-react'
import { KineticTitle } from '@/components/ui/KineticTitle'
import { Panel } from '@/components/ui/Panel'
import { Sigil } from '@/components/ui/Sigil'
import { Stamp } from '@/components/ui/Stamp'
import { StickerLink } from '@/components/ui/StickerButton'
import { COPY } from '@/rituals/entrance/copy'
import { demoCutout, LOST_SLUG } from '@/rituals/entrance/heroSpecimen'

const C = COPY.lost
const TITLE = 'Lost · Possessed'

/**
 * In-world 404 (`*`), inside the normal shell. Needs no store, no WebGL, no network: static text, one static image.
 * The requested path is echoed as text (React escapes it), never as markup.
 */
export default function LostPage() {
  const { pathname, search } = useLocation()
  const path = decodeSafe(pathname + search)

  // The shell sets document.title in its own effect, which runs after ours: write ours on the next frame.
  useEffect(() => {
    const id = requestAnimationFrame(() => {
      document.title = TITLE
    })
    return () => cancelAnimationFrame(id)
  }, [pathname])

  return (
    <div className="relative isolate grid min-h-[calc(100dvh-var(--shell-inset-top)-var(--shell-inset-bottom))] items-center overflow-hidden px-(--gutter) py-12">
      <meta name="robots" content="noindex" />
      {/* Wisp hides at the edge of the room, mostly in the dark */}
      <div aria-hidden className="pointer-events-none absolute -right-[18%] bottom-[4%] -z-1 h-[52%] w-[60%] md:right-[-4%] md:h-[60%] md:w-[34%]">
        <span className="absolute inset-0 bg-[radial-gradient(45%_40%_at_50%_55%,color-mix(in_oklab,var(--color-violet)_22%,transparent),transparent_70%)]" />
        <img
          src={demoCutout(LOST_SLUG)}
          alt=""
          className="absolute right-0 bottom-0 h-full w-auto max-w-none -rotate-12 object-contain opacity-[0.22] brightness-75 saturate-50"
        />
      </div>

      <div className="max-w-[40rem]">
        <div className="flex items-center gap-3 text-violet">
          <Sigil name="crypt" size={36} strokeWidth={1.5} />
          <Stamp tone="blood" size="md" rotate={-6} aria-hidden>
            {C.stamp}
          </Stamp>
        </div>
        <KineticTitle as="h1" size="display" text={C.title} className="mt-6 text-bone" />
        <p className="mt-4 max-w-[46ch] text-lead text-ash">{C.body}</p>

        <Panel variant="specimen" padding="sm" className="mt-6 inline-block max-w-full -rotate-1">
          <p className="font-mono text-micro font-bold text-void/60 uppercase tracking-label">{C.pathLabel}</p>
          <p className="mt-1 font-mono text-small break-all text-void">{path}</p>
        </Panel>

        <div className="mt-8 flex flex-col gap-3 sm:flex-row sm:flex-wrap">
          <StickerLink to="/" size="lg" icon={<ArrowLeft aria-hidden className="size-5" strokeWidth={1.75} />} className="w-full sm:w-auto">
            {C.back}
          </StickerLink>
          <StickerLink to="/crypt" variant="secondary" size="lg" icon={<Sigil name="crypt" size={20} />} className="w-full sm:w-auto">
            {C.crypt}
          </StickerLink>
        </div>
      </div>
    </div>
  )
}

function decodeSafe(s: string): string {
  try {
    return decodeURIComponent(s)
  } catch {
    return s
  }
}
