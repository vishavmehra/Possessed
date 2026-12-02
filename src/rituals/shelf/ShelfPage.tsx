/**
 * /shelf: Shelf Séance (F50, docs/06 §12.2, .kiro/specs/shelf-seance). One shelf photo, up to four products found by
 * the Summon segmenter, confirmed by the user, then woken one by one into the Crypt and handed to the Séance Room.
 */
import { useEffect, useRef } from 'react'
import { SectionHeading } from '@/components/ui/SectionHeading'
import { useCrypt } from '@/state/crypt'
import { useReducedMotion } from '@/state/session'
import { ShelfStage } from './ShelfStage'
import { ShelfPanel } from './ShelfPanel'
import { useShelfSeance } from './useShelfSeance'
import { COPY } from './copy'
import './shelf.css'

export default function ShelfPage() {
  const api = useShelfSeance()
  const fileRef = useRef<HTMLInputElement>(null)
  const headRef = useRef<HTMLHeadingElement>(null)
  const stageRef = useRef<HTMLElement>(null)
  const reduced = useRef(false)
  reduced.current = useReducedMotion()
  const pickFile = () => fileRef.current?.click()

  useEffect(() => {
    void useCrypt.getState().load()
  }, [])

  // keyboard and screen-reader users land on the new step's heading (not on first paint)
  const first = useRef(true)
  useEffect(() => {
    if (first.current) {
      first.current = false
      return
    }
    if (api.phase.kind !== 'loading' && api.phase.kind !== 'scanning') headRef.current?.focus({ preventScroll: true })
    // the waking is the signature moment: bring the table back into view if the user scrolled down to the button
    if (api.phase.kind === 'waking') {
      const table = stageRef.current?.querySelector('.sh-table')
      if (table && table.getBoundingClientRect().top < 0) table.scrollIntoView({ block: 'start', behavior: reduced.current ? 'auto' : 'smooth' })
    }
  }, [api.phase.kind])

  return (
    <div className="px-(--gutter) pt-2 pb-8 lg:pt-4">
      <input
        ref={fileRef}
        type="file"
        accept="image/*"
        className="sr-only"
        tabIndex={-1}
        aria-hidden
        onChange={(e) => {
          const f = e.target.files?.[0]
          e.target.value = ''
          if (f) void api.chooseFile(f)
        }}
      />
      <div className="grid grid-cols-[minmax(0,1fr)] gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(340px,400px)] lg:items-start">
        <section ref={stageRef} aria-label={COPY.stageLabel} className="min-w-0">
          <header className="sh-title">
            <SectionHeading level={1} title={COPY.title} kinetic />
            <p className="mt-2 max-w-[62ch] font-sans text-body text-ash">{COPY.intro}</p>
          </header>
          <ShelfStage api={api} onPickFile={pickFile} onDropFile={(f) => void api.chooseFile(f)} />
        </section>
        <aside className="sh-panel" aria-label={COPY.title}>
          <ShelfPanel ref={headRef} api={api} onPickFile={pickFile} />
        </aside>
      </div>
      <p role="status" aria-live="polite" className="sr-only">
        {api.announcement}
      </p>
    </div>
  )
}
