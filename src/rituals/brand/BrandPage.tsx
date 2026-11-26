import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useBlocker, useSearchParams } from 'react-router'
import { motion } from 'motion/react'
import { Eye, FilePlus2, Wand2 } from 'lucide-react'
import { CreatureThumb } from '@/components/creatures/CreatureThumb'
import {
  Accordion,
  Chip,
  DemoTag,
  EmptyState,
  ErrorState,
  RitualLoader,
  SectionHeading,
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  StickerButton,
  toast,
  toastUndo,
  useMediaQuery,
  VisuallyHidden,
} from '@/components/ui'
import { useAmbience, useSfx } from '@/engine/audio'
import { newId } from '@/services/db'
import { useReducedMotion } from '@/state/session'
import { duration, ease, stagger } from '@/styles/motion'
import { cn } from '@/lib/utils'
import { ActionBar, BrandSwitcher, DeleteBrandDialog, ErrorSummary, LeaveDialog } from './BrandChrome'
import { brandStore, useBrands } from './brandStore'
import {
  draftFromStored,
  emptyDraft,
  exampleDraft,
  isDirty,
  LIMITS,
  validateDraft,
  type BrandDraft,
  type Problem,
  type SectionId,
} from './brandDraft'
import { EmptyDemo } from './preview/EmptyDemo'
import { PreviewStage } from './preview/PreviewStage'
import { StageStrip } from './preview/StageStrip'
import { usePreview } from './preview/usePreview'
import { ApprovalSection, EndCardSection, FactsSection, GuardrailsSection, IdentitySection, Section, VoiceSection, sectionSummary } from './sections/BrandSections'

/** Open on arrival: the name and the contract. The rest is one tap away and its summary stays readable when closed. */
const DEFAULT_OPEN: SectionId[] = ['identity', 'guardrails']
const wide = () => typeof window !== 'undefined' && window.matchMedia('(min-width: 768px)').matches
/** a named brand opens on its contract; the name stays open while it is missing. Mobile opens Identity only. */
const openFor = (d: BrandDraft): string[] => (!wide() ? ['identity'] : d.name.trim() ? ['guardrails'] : DEFAULT_OPEN)

/** Keep a deep-link fact name to something the schema accepts and that cannot carry markup. */
const cleanFactKey = (raw: string) => raw.replace(/<[^>]*>/g, '').replace(/[<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, 80)

const EMPTY_TITLE = 'No brand has possessed your creatures yet.'
const EMPTY_BODY = 'A brand gives every creature a tone, banned words and facts it may state. Nothing leaves this device until you ask a creature something.'

export default function BrandPage() {
  const status = useBrands((s) => s.status)
  const brands = useBrands((s) => s.brands)
  const activeId = useBrands((s) => s.activeId)
  const invalidKits = useBrands((s) => s.invalidKits)
  const removeError = useBrands((s) => s.removeError)
  const reduced = useReducedMotion()
  const play = useSfx()
  useAmbience('lab')

  const isLg = useMediaQuery('(min-width: 1024px)')
  const isMd = useMediaQuery('(min-width: 768px)')
  const [searchParams] = useSearchParams()

  const [draft, setDraft] = useState<BrandDraft | null>(null)
  const [base, setBase] = useState<BrandDraft | null>(null)
  const [isNew, setIsNew] = useState(false)
  const [example, setExample] = useState(false)
  const [submitted, setSubmitted] = useState(false)
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)
  const [bound, setBound] = useState(false)
  const [open, setOpen] = useState<string[]>(() => (wide() ? DEFAULT_OPEN : ['identity']))
  const [sheetOpen, setSheetOpen] = useState(false)
  const [leaveTo, setLeaveTo] = useState<(() => void) | null>(null)
  const [deleteOpen, setDeleteOpen] = useState(false)
  const summaryRef = useRef<HTMLDivElement>(null)
  const [summaryKey, setSummaryKey] = useState(0)

  const preview = usePreview(draft)
  const dirty = draft && base ? isDirty(draft, base) : false

  /* ───────── draft lifecycle ───────── */

  const openProfile = useCallback((id: string) => {
    const s = brandStore.getState()
    const profile = s.brands.find((b) => b.id === id)
    if (!profile) return null
    const d = draftFromStored(profile, s.kits[id])
    setDraft(d)
    setBase(d)
    setOpen(openFor(d))
    setIsNew(false)
    setExample(false)
    setSubmitted(false)
    setSaveError(null)
    return d
  }, [])

  const startNew = useCallback((withExample = false) => {
    const id = newId('brand')
    const d = withExample ? exampleDraft(id) : emptyDraft(id)
    setDraft(d)
    setBase(emptyDraft(id))
    setOpen(openFor(d))
    setIsNew(true)
    setExample(withExample)
    setSubmitted(false)
    setSaveError(null)
    return d
  }, [])

  /** where focus goes back to when a dialog closes: whatever opened it, else the brand switcher */
  const lastFocus = useRef<HTMLElement | null>(null)
  const remember = useCallback(() => {
    const el = document.activeElement
    lastFocus.current = el instanceof HTMLElement && el !== document.body ? el : null
  }, [])
  const restoreFocus = (e: Event) => {
    e.preventDefault()
    const el = lastFocus.current
    ;(el && el.isConnected ? el : document.getElementById('brand-switcher'))?.focus()
  }
  const removedRef = useRef(false)

  const guarded = useCallback(
    (go: () => void) => {
      if (dirty) {
        remember()
        setLeaveTo(() => go)
      } else go()
    },
    [dirty, remember],
  )

  // the first real edit ends the example: from then on the values are the user's
  const update = useCallback((patch: Partial<BrandDraft>) => {
    setExample(false)
    setDraft((d) => (d ? { ...d, ...patch } : d))
  }, [])

  const revealField = useCallback((section: SectionId, fieldId: string) => {
    setOpen((o) => (o.includes(section) ? o : [...o, section]))
    // focus once the section exists, then scroll once its height has settled so the field lands mid-screen
    window.setTimeout(() => document.getElementById(fieldId)?.focus({ preventScroll: true }), 90)
    const settle = (again: boolean) => () => {
      const el = document.getElementById(fieldId)
      if (!el) return
      const r = el.getBoundingClientRect()
      if (again && r.top >= 0 && r.bottom <= window.innerHeight) return
      el.scrollIntoView({ block: 'center', behavior: reduced || again ? 'auto' : 'smooth' })
    }
    window.setTimeout(settle(false), 380)
    window.setTimeout(settle(true), 1100)
  }, [reduced])

  /** One-time setup once the vault answered: open the active brand (or the first), apply a ?fact= deep link. */
  const initialised = useRef(false)
  useEffect(() => {
    void brandStore.getState().load()
  }, [])
  useEffect(() => {
    if (initialised.current || (status !== 'ready' && status !== 'error')) return
    initialised.current = true
    const factParam = cleanFactKey(searchParams.get('fact') ?? '')
    const s = brandStore.getState()
    const target = s.brands.find((b) => b.id === s.activeId) ?? s.brands[0]
    const d = target ? openProfile(target.id) : factParam ? startNew() : null
    if (factParam && d) {
      const next = { ...d, facts: [...d.facts, { key: factParam, value: '', verified: true }] }
      setDraft(next)
      revealField('facts', `fact-value-${d.facts.length}`)
      // drop the param without a router navigation: a navigation resets the scroll position we are about to set
      window.history.replaceState(window.history.state, '', window.location.pathname)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status])

  useEffect(() => {
    if (removeError) toast.error('The brand could not be removed.', { description: `${removeError} It is back in your list.` })
  }, [removeError])

  /* ───────── leaving with unsaved edits ───────── */

  const blocker = useBlocker(({ currentLocation, nextLocation }) => dirty && currentLocation.pathname !== nextLocation.pathname)
  useEffect(() => {
    if (blocker.state === 'blocked') remember()
  }, [blocker.state, remember])
  useEffect(() => {
    if (!dirty) return
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault()
      e.returnValue = ''
    }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])

  /* ───────── validation ───────── */

  const problems: Problem[] = useMemo(() => (submitted && draft ? validateDraft(draft) : []), [submitted, draft])
  const errors = useMemo(() => problems.reduce<Record<string, string>>((acc, p) => ((acc[p.fieldId] = acc[p.fieldId] ? `${acc[p.fieldId]} ${p.message}` : p.message), acc), {}), [problems])
  const countFor = (s: SectionId) => problems.filter((p) => p.section === s).length

  useEffect(() => {
    if (summaryKey > 0) summaryRef.current?.focus()
  }, [summaryKey])

  const pickProblem = (p: Problem) => revealField(p.section, p.fieldId)

  /* ───────── actions ───────── */

  const save = async () => {
    if (!draft || saving) return
    setSaving(true)
    setSaveError(null)
    const wasActive = brandStore.getState().activeId
    const r = await brandStore.getState().save(draft)
    setSaving(false)
    if (!r.ok) {
      play('uiError')
      if (r.problems.length) {
        setSubmitted(true)
        setOpen((o) => [...new Set([...o, ...r.problems.map((p) => p.section)])])
        setSummaryKey((k) => k + 1)
      } else setSaveError(r.error ?? 'This browser refused the write.')
      return
    }
    const next = draftFromStored(r.profile, r.kit)
    setDraft(next)
    setBase(next)
    setIsNew(false)
    setExample(false)
    setSubmitted(false)
    play('successChime')
    // no toast: the stage stamps Bound, the bar says Saved (announced), and a toast would sit on top of both
    setBound(true)
    window.setTimeout(() => setBound(false), 3600)
    // the first brand in an empty vault becomes the active one on save: say so, as the switch itself does
    if (wasActive === null && brandStore.getState().activeId === r.profile.id) toast(`${r.profile.name} is now the active brand. Unleash reels and the Ask test follow it.`)
  }

  const revert = () => {
    if (!base) return
    setDraft(base)
    setExample(false)
    setSubmitted(false)
    setSaveError(null)
  }

  const toggleActive = async (on: boolean) => {
    if (!draft) return
    try {
      await brandStore.getState().setActive(on ? draft.id : null)
      toast(on ? `Unleash reels and the Ask test now follow ${draft.name.trim() || 'this brand'}.` : 'No brand is guiding reels now.')
    } catch {
      toast.error('That setting could not be saved.', { description: 'This browser refused the write. Nothing changed.' })
    }
  }

  const addFact = (key = '') => {
    if (!draft) return
    const index = draft.facts.length
    update({ facts: [...draft.facts, { key, value: '', verified: true }] })
    setSheetOpen(false)
    revealField('facts', `fact-${key ? 'value' : 'key'}-${index}`)
  }

  /** the temptation test's one-tap fix: the phrase joins the banned words like one typed by hand */
  const banPhrase = (phrase: string) => {
    if (!draft) return
    const p = phrase.trim().toLowerCase()
    if (!p || draft.bannedWords.some((w) => w.toLowerCase() === p) || draft.bannedWords.length >= LIMITS.bannedWords) return
    update({ bannedWords: [...draft.bannedWords, p] })
  }

  /** the sheet opens on its stage, not in the text box (which would raise the phone keyboard over the creature) */
  const calmSheetFocus = (e: Event) => {
    e.preventDefault()
    if (e.currentTarget instanceof HTMLElement) e.currentTarget.focus({ preventScroll: true })
  }

  const confirmDelete = () => {
    if (!draft) return
    removedRef.current = true
    const { id, name } = { id: draft.id, name: draft.name.trim() || 'Brand' }
    setDeleteOpen(false)
    if (!brandStore.getState().remove(id)) return
    const rest = brandStore.getState().brands
    if (rest.length) openProfile(rest[0].id)
    else {
      setDraft(null)
      setBase(null)
    }
    toastUndo(`${name} was removed.`, () => {
      brandStore.getState().undoRemove(id)
      openProfile(id)
    })
  }

  const handleSelect = (id: string) => {
    if (!draft || id === draft.id) return
    guarded(() => openProfile(id))
  }

  /* ───────── render ───────── */

  const loading = status === 'idle' || status === 'loading'
  const appear = (i: number) => ({
    initial: { opacity: 0, y: reduced ? 0 : 12 },
    animate: { opacity: 1, y: 0 },
    transition: { duration: duration.section, ease: ease.out, delay: reduced ? 0 : i * stagger.loose },
  })

  const options = draft ? [...brands.map((b) => ({ id: b.id, name: b.name })), ...(isNew && !brands.some((b) => b.id === draft.id) ? [{ id: draft.id, name: draft.name.trim() || 'New brand (unsaved)' }] : [])] : []

  const form = draft && (
    <Accordion type="multiple" value={open} onValueChange={setOpen} className="border-t border-slab">
      <Section id="identity" summary={sectionSummary.identity(draft)} problems={countFor('identity')}>
        <IdentitySection draft={draft} update={update} errors={errors} />
      </Section>
      <Section id="voice" summary={sectionSummary.voice(draft)} problems={countFor('voice')}>
        <VoiceSection draft={draft} update={update} errors={errors} />
      </Section>
      <Section id="guardrails" summary={sectionSummary.guardrails(draft)} problems={countFor('guardrails')}>
        <GuardrailsSection draft={draft} update={update} errors={errors} />
      </Section>
      <Section id="facts" summary={sectionSummary.facts(draft)} problems={countFor('facts')}>
        <FactsSection draft={draft} update={update} errors={errors} />
      </Section>
      <Section id="endcard" summary={sectionSummary.endcard(draft)} problems={countFor('endcard')}>
        <EndCardSection draft={draft} update={update} errors={errors} />
      </Section>
      <Section id="approval" summary={sectionSummary.approval(draft)} problems={countFor('approval')}>
        <ApprovalSection draft={draft} update={update} errors={errors} />
      </Section>
    </Accordion>
  )

  const bar = draft && (
    <ActionBar
      dirty={dirty}
      saving={saving}
      example={example}
      bound={bound && !isMd}
      saved={!isNew}
      onSave={() => void save()}
      onRevert={revert}
      compact={!isMd}
      extra={
        !isMd && (
          <StickerButton variant="secondary" icon={<Eye strokeWidth={2} />} onClick={() => setSheetOpen(true)} className="whitespace-nowrap coarse:min-h-11">
            <span className="inline-flex items-center whitespace-nowrap">
              Preview
              {preview.flagged && !preview.failed && (
                <>
                  <span aria-hidden className="ml-1.5 grid min-w-5 place-items-center rounded-pill bg-candy px-1.5 font-mono text-micro font-bold text-void">
                    {preview.flagCount}
                  </span>
                  <VisuallyHidden> ({preview.flagCount} {preview.flagCount === 1 ? 'flag' : 'flags'})</VisuallyHidden>
                </>
              )}
            </span>
          </StickerButton>
        )
      }
    />
  )

  const emptyActions = (
    <>
      <StickerButton id="brand-create" icon={<FilePlus2 strokeWidth={2} />} onClick={() => startNew()}>
        Create a brand
      </StickerButton>
      <StickerButton variant="secondary" icon={<Wand2 strokeWidth={2} />} onClick={() => startNew(true)}>
        Fill with example rules
      </StickerButton>
    </>
  )

  const saveFailed = saveError && (
    <ErrorState
      title="Brand not saved."
      whatFailed="This browser refused the write. Storage may be full or blocked."
      dataSafe="Your edits are still on this page."
      suggestions={['Free some browser storage, or leave a private window', 'Press Save again once it is fixed']}
      onRetry={() => void save()}
      retrying={saving}
    />
  )

  const heading = (
    <motion.div {...appear(0)} className="flex flex-col gap-6">
      <SectionHeading level={1} size="display" title="Brand Possession" description="A binding contract for your creatures. Write the rules once. Reels follow it today; conversations follow it once they read the active brand." className="max-w-160" />
      {draft && (
        <BrandSwitcher
          options={options}
          currentId={draft.id}
          isNew={isNew}
          active={activeId === draft.id}
          onSelect={handleSelect}
          onNew={() => guarded(() => startNew())}
          onToggleActive={(on) => void toggleActive(on)}
          onDelete={() => {
            remember()
            removedRef.current = false
            setDeleteOpen(true)
          }}
        />
      )}
    </motion.div>
  )

  return (
    <div className="px-(--gutter) pt-6 lg:pt-8">
      {!draft && heading}

      {status === 'error' && (
        <div className="mt-8 max-w-3xl">
          <ErrorState
            title="The brand vault would not open."
            whatFailed="IndexedDB is blocked or unavailable in this browser session."
            dataSafe="Nothing was lost. You can still edit and test, but saving will not work here."
            onRetry={() => void brandStore.getState().load()}
            announce={false}
          />
        </div>
      )}

      {loading ? (
        <div className="mt-16 mb-20">
          <RitualLoader layout="inline" label="Opening the brand vault…" />
        </div>
      ) : !draft ? (
        <motion.div {...appear(1)} className="mt-8 mb-12 grid max-w-5xl items-start gap-8 md:mt-14 md:gap-12 lg:grid-cols-[minmax(0,1fr)_minmax(320px,400px)]">
          {/* one h1 on the screen: this h2 keeps the outline in order, the empty state's own heading follows it */}
          <h2 className="sr-only">Start a brand</h2>
          {isMd ? (
            <div className="flex flex-col gap-6">
              <EmptyState sigil="brand" slotLabel="No brand" title={EMPTY_TITLE} description={EMPTY_BODY} actions={emptyActions} />
              {preview.subject && (
                <div className="-mt-14 flex items-end gap-4">
                  <div className="relative h-72 w-48 shrink-0" role="img" aria-label={`${preview.subject.creature.name}, asleep, waiting for terms`}>
                    <CreatureThumb creature={preview.subject.creature} product={preview.subject.product} sleeping gaze={false} />
                  </div>
                  <div className="flex flex-col items-start gap-2 pb-10">
                    <p className="font-mono text-label uppercase tracking-label text-dust">{preview.subject.creature.name} sleeps until it has terms.</p>
                    {preview.subject.creature.isDemo && <DemoTag label="Demo creature" title="Demo creature from the seeded Crypt" />}
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="flex flex-col gap-3">
              <p className="font-sans text-heading text-bone">{EMPTY_TITLE}</p>
              <p className="text-body text-ash">{EMPTY_BODY}</p>
              <div className="mt-2 flex flex-wrap gap-3">{emptyActions}</div>
            </div>
          )}
          <div className="flex flex-col gap-5">
            <EmptyDemo />
          </div>
        </motion.div>
      ) : (
        <div className={cn('grid gap-x-10 gap-y-8', isLg && 'grid-cols-[minmax(0,1fr)_minmax(400px,500px)] items-start')}>
          <div className="flex min-w-0 flex-col gap-8 pb-6 lg:pb-20">
            {heading}
            <motion.div {...appear(1)} className="flex min-w-0 flex-col gap-6">
              {!isMd && <StageStrip preview={preview} onOpen={() => setSheetOpen(true)} />}
              {invalidKits.includes(draft.id) && !isNew && (
                <Chip tone="candy" variant="outline" className="self-start">
                  This brand kit could not be read, so colours and logo are back to defaults.
                </Chip>
              )}
              {isMd && !isLg && <PreviewStage draft={draft} preview={preview} onAddFact={() => addFact()} onBan={banPhrase} layout="top" bound={bound} />}
              {problems.length > 0 && <ErrorSummary ref={summaryRef} problems={problems} onPick={pickProblem} />}
              {form}
              {!isLg && (
                <div className="sticky bottom-(--shell-inset-bottom) z-(--z-hud) -mx-(--gutter) flex min-w-0 flex-col gap-3 overflow-hidden border-t border-slab bg-crypt px-(--gutter) py-3">
                  {saveFailed}
                  {bar}
                </div>
              )}
            </motion.div>
          </div>

          {isLg && (
            <motion.aside {...appear(2)} aria-label="Live preview and actions" className="sticky top-[calc(var(--shell-inset-top)+16px)] flex max-h-[calc(100dvh-var(--shell-inset-top)-48px)] flex-col gap-4">
              <PreviewStage draft={draft} preview={preview} onAddFact={() => addFact()} onBan={banPhrase} layout="aside" bound={bound} />
              {saveFailed}
              <div className="shrink-0">{bar}</div>
            </motion.aside>
          )}
        </div>
      )}

      {!isMd && draft && (
        <Sheet open={sheetOpen} onOpenChange={setSheetOpen}>
          <SheetContent side="bottom" className="h-[88dvh]" onOpenAutoFocus={calmSheetFocus}>
            <SheetHeader>
              <SheetTitle>Preview</SheetTitle>
              <SheetDescription>Under your unsaved rules.</SheetDescription>
            </SheetHeader>
            <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-6">
              <PreviewStage draft={draft} preview={preview} onAddFact={() => addFact()} onBan={banPhrase} layout="sheet" />
            </div>
          </SheetContent>
        </Sheet>
      )}

      <LeaveDialog
        onCloseAutoFocus={restoreFocus}
        open={blocker.state === 'blocked' || leaveTo !== null}
        name={draft?.name.trim() ?? ''}
        onKeep={() => {
          if (blocker.state === 'blocked') blocker.reset()
          setLeaveTo(null)
        }}
        onLeave={() => {
          if (blocker.state === 'blocked') blocker.proceed()
          else leaveTo?.()
          setLeaveTo(null)
        }}
      />
      <DeleteBrandDialog
        onCloseAutoFocus={(e) => {
          if (!removedRef.current) return restoreFocus(e)
          // the brand is gone: focus the switcher, or the way to make a new one when the vault is empty
          e.preventDefault()
          window.requestAnimationFrame(() => (document.getElementById('brand-switcher') ?? document.getElementById('brand-create'))?.focus())
        }}
        open={deleteOpen} name={draft?.name.trim() || 'This brand'} onCancel={() => setDeleteOpen(false)} onConfirm={confirmDelete} />
    </div>
  )
}
