/**
 * The right-hand column (stacked under the stage on phones): one block per phase, ONE primary action each.
 * The primary action sits in `.sh-primary`, which sticks above the mobile dock; the rest follow in `.sh-more`.
 */
import { forwardRef, type ReactNode } from 'react'
import { ImageUp, Search, X } from 'lucide-react'
import { getPersonality } from '@shared/personalities'
import { DemoTag, Stamp } from '@/components/ui/Stamp'
import { StickerButton, StickerLink } from '@/components/ui/StickerButton'
import { RitualLoader } from '@/components/ui/RitualLoader'
import { ErrorState } from '@/components/ui/ErrorState'
import { EmptyState } from '@/components/ui/EmptyState'
import { Sigil } from '@/components/ui/Sigil'
import { awakenable, type ShelfProduct } from '@/engine/shelf'
import type { WakeState } from './awaken'
import type { ShelfSeanceApi } from './useShelfSeance'
import { COPY } from './copy'

const Heading = forwardRef<HTMLHeadingElement, { children: ReactNode }>(function Heading({ children }, ref) {
  return (
    <h2 ref={ref} tabIndex={-1} className="font-sans text-heading text-bone outline-none">
      {children}
    </h2>
  )
})

function Actions({ primary, children }: { primary?: ReactNode; children?: ReactNode }) {
  return (
    <>
      {primary && <div className="sh-primary">{primary}</div>}
      {children && <div className="sh-more">{children}</div>}
    </>
  )
}

function Notice({ text }: { text: string | null }) {
  if (!text) return null
  return (
    <p role="status" className="rounded-control border border-candy/40 bg-candy/10 px-3 py-2 font-sans text-small text-candy">
      {text}
    </p>
  )
}

export const ShelfPanel = forwardRef<HTMLHeadingElement, { api: ShelfSeanceApi; onPickFile: () => void }>(function ShelfPanel({ api, onPickFile }, headRef) {
  const { phase, shelf } = api
  const demo = shelf?.isDemo ? <DemoTag title="Demo shelf: Demo Crypt cut-outs arranged on a plain wall" /> : null

  if (phase.kind === 'empty' || phase.kind === 'loading') {
    return (
      <div className="flex flex-col gap-4">
        <Heading ref={headRef}>{COPY.empty.title}</Heading>
        <p className="max-w-[52ch] font-sans text-body text-ash">{COPY.empty.description}</p>
        {phase.kind === 'loading' && <RitualLoader label={COPY.loading[phase.source]} size="sm" layout="inline" />}
        <p className="font-sans text-small text-dust">{COPY.empty.privacy}</p>
        <Actions
          primary={
            <StickerButton variant="primary" size="lg" icon={<ImageUp strokeWidth={1.75} />} onClick={onPickFile} disabled={phase.kind === 'loading'} disabledReason={COPY.loading.upload}>
              {COPY.empty.upload}
            </StickerButton>
          }
        >
          <StickerButton variant="secondary" onClick={api.chooseDemo} disabled={phase.kind === 'loading'} disabledReason={COPY.loading.demo}>
            {COPY.empty.demo}
          </StickerButton>
        </Actions>
      </div>
    )
  }

  if (phase.kind === 'load-error') {
    return (
      <ErrorState
        title={COPY.loadFailed.title}
        whatFailed={phase.message}
        dataSafe
        suggestions={[...COPY.loadFailed.suggestions]}
        onRetry={onPickFile}
        retryLabel={COPY.empty.upload}
        secondaryAction={
          <StickerButton variant="ghost" onClick={api.chooseDemo}>
            {COPY.empty.demo}
          </StickerButton>
        }
      />
    )
  }

  if (phase.kind === 'marking') {
    const n = api.marks.length
    return (
      <div className="flex flex-col gap-4">
        <div className="flex items-start justify-between gap-3">
          <Heading ref={headRef}>{COPY.marking.title}</Heading>
          {demo}
        </div>
        <p className="max-w-[52ch] font-sans text-body text-ash">{COPY.marking.body}</p>
        {shelf?.isDemo && <p className="font-sans text-small text-dust">{COPY.demoNote}</p>}
        <ol className="flex flex-wrap gap-2" aria-label="Marks">
          {n === 0 && <li className="font-mono text-label tracking-label text-dust uppercase">{COPY.marking.noMarks}</li>}
          {api.marks.map((m, i) => (
            <li key={`${m.x}-${m.y}`}>
              <button type="button" className="sh-chip" onClick={() => api.removeMark(i)} aria-label={COPY.marking.removeMark(i + 1)}>
                <span className="sh-chip__num">{i + 1}</span>
                {COPY.marking.mark(i + 1)}
                <X aria-hidden strokeWidth={1.75} className="size-4" />
              </button>
            </li>
          ))}
        </ol>
        <Notice text={api.notice} />
        <p id="sh-keys" className="sh-keyhint font-sans text-small text-dust">
          {COPY.marking.keys}
        </p>
        {/* no marks yet: the search is the one obvious action; with marks, reading them is */}
        <Actions
          primary={
            n === 0 ? (
              <StickerButton variant="primary" size="lg" icon={<Search strokeWidth={1.75} />} onClick={() => void api.search(true)} sound={false}>
                {COPY.marking.search}
              </StickerButton>
            ) : (
              <StickerButton variant="primary" size="lg" onClick={() => void api.search(false)} sound={false}>
                {COPY.marking.read(n)}
              </StickerButton>
            )
          }
        >
          {n > 0 && (
            <StickerButton variant="special" icon={<Search strokeWidth={1.75} />} onClick={() => void api.search(true)}>
              {COPY.marking.search}
            </StickerButton>
          )}
          <StickerButton variant="ghost" onClick={onPickFile}>
            {COPY.marking.newPhoto}
          </StickerButton>
        </Actions>
      </div>
    )
  }

  if (phase.kind === 'scanning') {
    const p = phase.progress
    const step = p?.phase === 'prepare' ? 1 : 0
    const detail = !p ? COPY.scanning.model : p.phase === 'scan' ? COPY.scanning.scan(p.done, p.total) : COPY.scanning.prepare(p.done, p.total)
    return (
      <div className="flex flex-col gap-4">
        <Heading ref={headRef}>{COPY.scanning.title}</Heading>
        <RitualLoader label={detail} steps={[...COPY.scanning.steps]} activeStep={step} progress={p && p.total > 0 ? p.done / p.total : undefined} size="sm" />
        <Actions>
          <StickerButton variant="secondary" onClick={api.cancelSearch}>
            {COPY.scanning.cancel}
          </StickerButton>
        </Actions>
      </div>
    )
  }

  if (phase.kind === 'scan-error') {
    return (
      <ErrorState
        title={COPY.scanFailed.title}
        whatFailed={phase.message}
        dataSafe
        suggestions={[...COPY.scanFailed.suggestions]}
        onRetry={() => void api.search(phase.auto)}
        secondaryAction={
          <StickerButton variant="ghost" onClick={api.markAgain}>
            {COPY.review.again}
          </StickerButton>
        }
      />
    )
  }

  if (phase.kind === 'review') return <Review api={api} headRef={headRef} demo={demo} />
  return <Waking api={api} headRef={headRef} demo={demo} />
})

/* ───────────── review ───────────── */

function Review({ api, headRef, demo }: { api: ShelfSeanceApi; headRef: React.Ref<HTMLHeadingElement>; demo: ReactNode }) {
  const { products, detection, cutouts } = api
  const keep = awakenable(products).length
  const undecided = products.filter((p) => p.status === 'ready' && p.review === 'pending').length
  const ready = products.filter((p) => p.status === 'ready' && p.review !== 'rejected').length

  if (products.length === 0) {
    return (
      <div className="flex flex-col gap-4">
        <EmptyState
          layout="row"
          sigil="seance"
          slotLabel={COPY.silent.slot}
          title={COPY.silent.title}
          description={COPY.silent.description}
        />
        <Misses api={api} />
        <Actions
          primary={
            <StickerButton variant="primary" size="lg" onClick={api.markAgain}>
              {COPY.silent.mark}
            </StickerButton>
          }
        >
          <StickerButton variant="ghost" onClick={api.reset}>
            {COPY.silent.photo}
          </StickerButton>
        </Actions>
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-start justify-between gap-3">
        <Heading ref={headRef}>{COPY.review.title}</Heading>
        {demo}
      </div>
      <p className="max-w-[52ch] font-sans text-body text-ash">{COPY.review.body}</p>
      <ul className="flex flex-col gap-3" aria-label="Products found">
        {products.map((p) => (
          <Candidate key={p.id} p={p} url={cutouts[p.id]} onReview={api.review} />
        ))}
      </ul>
      <Notice text={api.notice} />
      {keep > 0 && undecided > 0 && <p className="font-sans text-small text-ash">{COPY.review.undecided(undecided)}</p>}
      {/* step one: keep (one press keeps every ready product); step two: awaken the kept ones */}
      <Actions
        primary={
          keep > 0 ? (
            <StickerButton variant="primary" size="lg" onClick={() => void api.awaken()} sound={false} icon={<Sigil name="possess" />}>
              {COPY.review.awaken(keep)}
            </StickerButton>
          ) : ready > 0 ? (
            <StickerButton variant="primary" size="lg" onClick={api.keepAll}>
              {COPY.review.keepAll(ready)}
            </StickerButton>
          ) : (
            <StickerButton variant="primary" size="lg" onClick={api.markAgain}>
              {COPY.review.again}
            </StickerButton>
          )
        }
      >
        {keep > 0 && undecided > 0 && (
          <StickerButton variant="secondary" onClick={api.keepAll}>
            {COPY.review.keepAll(keep + undecided)}
          </StickerButton>
        )}
        <StickerButton variant="ghost" onClick={api.markAgain}>
          {COPY.review.again}
        </StickerButton>
      </Actions>
      <Misses api={api} />
      {detection && (
        <p className="font-mono text-micro tracking-label text-dust uppercase">{COPY.review.backend[detection.backend === 'floodfill' ? 'floodfill' : 'mediapipe']}</p>
      )}
    </div>
  )
}

function Misses({ api }: { api: ShelfSeanceApi }) {
  const d = api.detection
  if (!d) return null
  const tapMisses = d.rejected.filter((r) => r.seed.source === 'tap')
  const searched = d.seeds.some((s) => s.source === 'grid')
  const lines = [
    ...tapMisses.map((r) => COPY.review.markMissed(Number(r.seed.id.slice(1)) + 1, r.message)),
    ...(searched ? [COPY.review.searched(d.seeds.length, d.rejected.length, d.suppressed.length)] : d.suppressed.length > 0 ? [COPY.review.duplicates(d.suppressed.length)] : []),
    ...(d.overCap.length > 0 ? [COPY.review.overCap(d.overCap.length)] : []),
  ]
  if (lines.length === 0) return null
  return (
    <ul className="flex flex-col gap-1 border-l-2 border-rune pl-3">
      {lines.map((l) => (
        <li key={l} className="font-sans text-small text-ash">
          {l}
        </li>
      ))}
    </ul>
  )
}

function Candidate({ p, url, onReview }: { p: ShelfProduct; url?: string; onReview: ShelfSeanceApi['review'] }) {
  const n = p.slot + 1
  const found = p.seed.source === 'tap' ? COPY.review.foundByMark(Number(p.seed.id.slice(1)) + 1) : null
  const state = p.review === 'confirmed' ? COPY.review.kept : p.review === 'rejected' ? COPY.review.dismissed : 'undecided'
  return (
    <li className="sh-card" data-review={p.review} data-status={p.status}>
      <div className="sh-card__well" aria-hidden>
        {p.status === 'ready' && url ? <img src={url} alt="" draggable={false} /> : <Sigil name="exorcise" size={28} className="text-candy" />}
        <span className="sh-card__num">{n}</span>
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        <p className="font-mono text-label tracking-label text-bone uppercase">
          {COPY.review.product(n)}
          {found && <span className="text-dust"> · {found}</span>}
        </p>
        {p.status === 'ready' ? (
          <div className="flex items-center gap-2">
            <span className="flex gap-1" aria-label={`Colours ${p.colors.join(', ')}`} role="img">
              {p.colors.slice(0, 5).map((c) => (
                <span key={c} className="size-4 rounded-full border border-ink" style={{ background: c }} />
              ))}
            </span>
            <span className="font-sans text-small text-ash">{COPY.review.covers(p.areaFraction)}</span>
          </div>
        ) : (
          <p className="font-sans text-small text-candy">
            {COPY.review.failed}: {p.failure.message}
          </p>
        )}
        <div className="flex gap-2" role="group" aria-label={`${COPY.review.product(n)}, ${state}`}>
          {p.status === 'ready' && (
            <button type="button" className="sh-toggle" data-tone="keep" aria-pressed={p.review === 'confirmed'} onClick={() => onReview({ type: p.review === 'confirmed' ? 'reset' : 'confirm', id: p.id })}>
              {p.review === 'confirmed' ? COPY.review.kept : COPY.review.keep}
            </button>
          )}
          <button type="button" className="sh-toggle" data-tone="dismiss" aria-pressed={p.review === 'rejected'} onClick={() => onReview({ type: p.review === 'rejected' ? 'reset' : 'reject', id: p.id })}>
            {p.review === 'rejected' ? COPY.review.dismissed : COPY.review.dismiss}
          </button>
        </div>
      </div>
    </li>
  )
}

/* ───────────── waking ───────────── */

const statusText = (s: WakeState) =>
  s.status === 'waiting' ? COPY.wake.waiting : s.status === 'naming' ? COPY.wake.naming : s.status === 'binding' ? COPY.wake.binding : s.status === 'awake' ? COPY.wake.awake : COPY.wake.failed

function Waking({ api, headRef, demo }: { api: ShelfSeanceApi; headRef: React.Ref<HTMLHeadingElement>; demo: ReactNode }) {
  const { products, wake, awoken, waking, cutouts } = api
  const rows = products.filter((p) => wake[p.id])
  const offline = awoken.some((a) => a.mode === 'offline')
  const ids = awoken.map((a) => a.creature.id)
  const title = waking ? COPY.wake.title : awoken.length > 0 ? COPY.wake.titleDone(awoken.length) : COPY.wake.titleNone

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-start justify-between gap-3">
        <Heading ref={headRef}>{title}</Heading>
        <span className="flex items-center gap-2">
          {!waking && awoken.length > 0 && (
            <Stamp tone="ecto" animate>
              {COPY.wake.stamp}
            </Stamp>
          )}
          {demo}
        </span>
      </div>
      <p className="max-w-[52ch] font-sans text-body text-ash">{COPY.wake.body}</p>
      <ol className="flex flex-col gap-2" aria-label="Awakening order">
        {rows.map((p) => {
          const s = wake[p.id]!
          const busy = s.status === 'naming' || s.status === 'binding'
          const name = s.status === 'awake' ? s.value.creature.name : COPY.review.product(p.slot + 1)
          return (
            <li key={p.id} className="sh-wake" data-state={s.status}>
              <span className="sh-wake__well" aria-hidden>
                {cutouts[p.id] && <img src={cutouts[p.id]} alt="" draggable={false} />}
              </span>
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="truncate font-sans text-body font-medium text-bone">{name}</span>
                <span className="font-mono text-label tracking-label uppercase" data-tone={s.status}>
                  {s.status === 'awake' ? `${getPersonality(s.value.creature.personalityCardId).name}${s.value.mode === 'offline' ? ' · offline name' : ''}` : statusText(s)}
                  {busy && <span className="sh-dots" aria-hidden />}
                </span>
                {s.status === 'failed' && <span className="font-sans text-small text-candy">{s.message}</span>}
              </span>
              {s.status === 'failed' && !waking && (
                <StickerButton size="sm" variant="secondary" onClick={() => void api.awaken([p.id])}>
                  {COPY.wake.retry}
                </StickerButton>
              )}
              {s.status === 'awake' && !waking && (
                <StickerLink size="sm" variant="ghost" to={`/possess/${s.value.creature.id}`} aria-label={`Possess ${s.value.creature.name}`}>
                  {COPY.wake.possessOne}
                </StickerLink>
              )}
            </li>
          )
        })}
      </ol>
      {offline && !waking && <p className="font-sans text-small text-ash">{COPY.wake.offline}</p>}
      {!waking && (
        <Actions
          primary={
            ids.length >= 2 ? (
              <StickerLink variant="primary" size="lg" to={`/seance?with=${ids.map(encodeURIComponent).join(',')}`} icon={<Sigil name="seance" />}>
                {COPY.wake.seance}
              </StickerLink>
            ) : ids.length === 1 ? (
              <StickerLink variant="primary" size="lg" to={`/possess/${ids[0]}`} icon={<Sigil name="possess" />}>
                {COPY.wake.possess}
              </StickerLink>
            ) : (
              <StickerButton variant="primary" size="lg" onClick={api.reset}>
                {COPY.wake.newShelf}
              </StickerButton>
            )
          }
        >
          {ids.length > 0 && (
            <StickerLink variant="secondary" to="/crypt">
              {COPY.wake.crypt}
            </StickerLink>
          )}
          {ids.length > 0 && (
            <StickerButton variant="ghost" onClick={api.reset}>
              {COPY.wake.newShelf}
            </StickerButton>
          )}
        </Actions>
      )}
    </div>
  )
}
