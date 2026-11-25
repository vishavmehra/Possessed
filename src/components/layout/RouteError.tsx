import { isRouteErrorResponse, useRouteError, Link } from 'react-router'
import '@/styles/fonts'
import { Sigil } from '@/components/ui/Sigil'
import { Stamp } from '@/components/ui/Stamp'

/** Root error boundary (replaces the whole shell). Plain words, a way back, and the technical detail last. */
export function RouteError() {
  const err = useRouteError()
  const notFound = isRouteErrorResponse(err) && err.status === 404
  const detail = isRouteErrorResponse(err) ? `${err.status} ${err.statusText}` : err instanceof Error ? err.message : 'Unknown curse'

  return (
    <div role="alert" className="relative grid min-h-dvh place-items-center overflow-hidden bg-void p-6 text-bone">
      <div aria-hidden className="atmos" />
      <div className="relative flex w-full max-w-lg flex-col gap-6">
        <div className="flex items-center gap-4">
          <span className="grid size-16 rotate-[-6deg] place-items-center rounded-sticker border-2 border-ink bg-blood text-void shadow-[4px_4px_0_0_var(--color-bone)]">
            <Sigil name="exorcise" size={32} strokeWidth={1.75} />
          </span>
          <Stamp tone="blood" size="md">
            {notFound ? 'Lost specimen' : 'Ritual failed'}
          </Stamp>
        </div>
        <h1 className="font-display text-display text-bone">{notFound ? 'Nothing lives here.' : 'Something escaped.'}</h1>
        <p className="text-lead text-ash">
          {notFound
            ? 'This page does not exist. Your creatures are safe in the Crypt.'
            : 'This screen crashed. Your creatures are stored on this device and were not touched.'}
        </p>
        <div className="flex flex-wrap gap-3">
          <Link to="/crypt" className="sb" data-variant="primary">
            <span className="sb__slab" aria-hidden />
            <span className="sb__face">Return to the Crypt</span>
          </Link>
          <button type="button" onClick={() => window.location.reload()} className="sb" data-variant="ghost">
            <span className="sb__face">Reload</span>
          </button>
        </div>
        <p className="font-mono text-micro uppercase text-dust">Detail: {detail}</p>
      </div>
    </div>
  )
}
