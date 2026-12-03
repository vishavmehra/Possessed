import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router'
import { ArrowRight, KeyRound, LogIn, RotateCw, Ticket } from 'lucide-react'
import { RemoveJudgeLab } from '@/components/auth/RemoveJudgeLab'
import { Field } from '@/components/ui/Field'
import { Input } from '@/components/ui/input'
import { Panel } from '@/components/ui/Panel'
import { RitualSpinner } from '@/components/ui/RitualLoader'
import { Stamp } from '@/components/ui/Stamp'
import { StickerButton, StickerLink } from '@/components/ui/StickerButton'
import { AuthCallError } from '@/services/auth'
import { selectIsJudge, useAuth } from '@/state/auth'
import { useCrypt } from '@/state/crypt'
import { nextHref, useJourney } from '@/state/journey'
import type { JudgeLabHighlights, JudgeLabManifest } from '@/state/judgeLab'
import { cn } from '@/lib/utils'

/**
 * /judge: sign-in for the Kiroween judges (credentials printed in the README), then the welcome: what the Judge's Lab put
 * in the Crypt, and a short ordered tour where every line opens the real screen. The lab itself is imported by
 * src/state/judgeLab.ts; the guided five-rite run is the existing Judge's Path (src/state/journey.ts).
 */
export default function JudgePage() {
  const isJudge = useAuth(selectIsJudge)
  const status = useAuth((s) => s.status)
  const refresh = useAuth((s) => s.refresh)
  // set when the judge signs in on this page: the welcome then imports the lab at once
  const [justSignedIn, setJustSignedIn] = useState(false)

  useEffect(() => {
    if (useAuth.getState().status === 'idle') void refresh()
  }, [refresh])

  return (
    <div className="mx-auto w-full max-w-[68rem] px-(--gutter) pt-8 pb-16 md:pt-12">
      {isJudge ? (
        <Welcome autoLoad={justSignedIn} />
      ) : status === 'idle' || status === 'checking' ? (
        <p role="status" className="flex items-center gap-2 font-mono text-label uppercase tracking-label text-ash">
          <RitualSpinner /> Checking the visitor log…
        </p>
      ) : (
        <SignIn onSignedIn={() => setJustSignedIn(true)} />
      )}
    </div>
  )
}

/* ───────────────────────── sign-in ───────────────────────── */

type FormError = { field: 'username' | 'password' | null; text: string }

function errorFor(e: unknown): FormError {
  if (!(e instanceof AuthCallError)) return { field: null, text: 'Something went wrong in the lab. Try again.' }
  switch (e.kind) {
    case 'unauthenticated':
      return { field: 'password', text: 'That username and password do not match. Check the README and try again.' }
    case 'invalid':
      return { field: null, text: e.message }
    case 'rate-limited':
      return { field: null, text: `Too many tries from this address. Wait ${e.retryAfterSec ?? 15} seconds, then try again.` }
    case 'unconfigured':
      return { field: null, text: `Judge sign-in is not set up on this server yet. ${e.message} Every ritual still works as a guest.` }
    default:
      return { field: null, text: 'The lab did not answer. Check the connection and try again.' }
  }
}

function SignIn({ onSignedIn }: { onSignedIn: () => void }) {
  const signInJudge = useAuth((s) => s.signInJudge)
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<FormError | null>(null)
  const userRef = useRef<HTMLInputElement>(null)
  const passRef = useRef<HTMLInputElement>(null)

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (busy) return
    if (!username.trim()) return setError({ field: 'username', text: 'Enter the username from the README.' })
    if (!password.trim()) return setError({ field: 'password', text: 'Enter the password from the README.' })
    setBusy(true)
    setError(null)
    try {
      await signInJudge(username, password)
      onSignedIn()
    } catch (err) {
      setError(errorFor(err))
      setBusy(false)
    }
  }

  // after the inputs are enabled again: focus the field the error is about (a wrong password is selected for retyping)
  useEffect(() => {
    if (error?.field === 'username') userRef.current?.focus()
    if (error?.field === 'password') {
      passRef.current?.focus()
      passRef.current?.select()
    }
  }, [error])

  return (
    <div className="grid gap-10 md:grid-cols-[minmax(0,1fr)_minmax(0,26rem)] md:items-start md:gap-14">
      <header className="max-w-[34rem]">
        <p className="font-mono text-label uppercase tracking-label text-violet">Kiroween 2026 · For the judges</p>
        <h1 className="mt-3 font-display text-display text-bone">Judge sign-in</h1>
        <p className="mt-4 text-lead text-ash">
          Use the username and password printed in the README. The account has the same rights as any visitor, plus one thing: the{' '}
          <span className="text-bone">Judge&apos;s Lab</span>, a crypt already lived in by creatures made with the real pipeline.
        </p>
        <p className="mt-4 text-small text-dust">
          Not judging? Nothing here is needed.{' '}
          <Link to="/crypt" className="text-ash underline decoration-dust underline-offset-4 hover:text-bone">
            Every ritual works as a guest
          </Link>
          .
        </p>
      </header>

      <Panel as="section" padding="lg" aria-labelledby="judge-form-title">
        <h2 id="judge-form-title" className="flex items-center gap-2 font-sans text-heading font-semibold text-bone">
          <KeyRound aria-hidden className="size-5 text-ecto" strokeWidth={1.75} />
          The judges&apos; door
        </h2>
        <form className="mt-6 flex flex-col gap-5" onSubmit={(e) => void submit(e)} noValidate>
          <Field label="Username" error={error?.field === 'username' ? error.text : undefined}>
            <Input
              ref={userRef}
              name="username"
              autoComplete="username"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              value={username}
              disabled={busy}
              onChange={(e) => setUsername(e.target.value)}
            />
          </Field>
          <Field label="Password" error={error?.field === 'password' ? error.text : undefined}>
            <Input ref={passRef} name="password" type="password" autoComplete="current-password" value={password} disabled={busy} onChange={(e) => setPassword(e.target.value)} />
          </Field>
          {/* every error is announced here; a field's own error is shown under that field, so this copy stays visually hidden */}
          <p id="judge-form-error" role="alert" className={cn('text-small text-candy empty:hidden', error?.field && 'sr-only')}>
            {error?.text}
          </p>
          <StickerButton type="submit" size="lg" icon={<LogIn strokeWidth={1.75} />} loading={busy} loadingLabel="Opening the lab…" className="w-full">
            Sign in as judge
          </StickerButton>
        </form>
      </Panel>
    </div>
  )
}

/* ───────────────────────── welcome ───────────────────────── */

type Lab = { kind: 'checking' } | { kind: 'empty' } | { kind: 'loading' } | { kind: 'ready'; m: JudgeLabManifest } | { kind: 'error'; text: string }

function labError(e: unknown): string {
  if (e instanceof AuthCallError) {
    if (e.kind === 'missing') return 'The Judge’s Lab has not been uploaded to this server yet. The Demo Crypt and every ritual still work.'
    if (e.kind === 'unauthenticated') return 'The session ended. Sign in again to open the Judge’s Lab.'
    if (e.kind === 'unconfigured') return 'This server cannot serve the Judge’s Lab right now. The Demo Crypt and every ritual still work.'
    if (e.kind === 'rate-limited') return `Too many requests. Try again in ${e.retryAfterSec ?? 10} seconds.`
    return 'The lab did not answer. Check the connection and try again.'
  }
  return 'The Judge’s Lab pack could not be read. Try again; if it keeps failing, the Demo Crypt still works.'
}

function useJudgeLab(autoLoad: boolean) {
  const [lab, setLab] = useState<Lab>({ kind: 'checking' })
  const load = useCallback(async () => {
    setLab({ kind: 'loading' })
    try {
      const { loadJudgeLab } = await import('@/state/judgeLab')
      const m = await loadJudgeLab()
      // the existing Judge's Path ticket starts for the judge, carrying the lab's first creature (never resets a run)
      const j = useJourney.getState()
      if (j.status !== 'active') j.start(m.highlights.talk ?? null)
      setLab({ kind: 'ready', m })
    } catch (e) {
      setLab({ kind: 'error', text: labError(e) })
    }
  }, [])
  useEffect(() => {
    let live = true
    void (async () => {
      await useCrypt.getState().load()
      const m = await (await import('@/state/judgeLab')).readJudgeLab().catch(() => null)
      if (!live) return
      if (autoLoad) return void load() // fresh sign-in: (re)import, adding only what is missing
      setLab(m ? { kind: 'ready', m } : { kind: 'empty' })
    })()
    return () => {
      live = false
    }
  }, [autoLoad, load])
  return { lab, load, cleared: () => setLab({ kind: 'empty' }) }
}

interface TourStop {
  title: string
  body: string
  to: string
}

function tour(h: JudgeLabHighlights, name: (id?: string) => string | null): TourStop[] {
  const talk = name(h.talk)
  const shelf = name(h.published)
  const fused = name(h.fusion)
  return [
    { title: 'Wake the Crypt with the Ghost Light', body: 'Your lab sleeps beside the Demo Crypt. Sweep the light over the shelves (a finger on a phone) to wake them.', to: '/crypt' },
    { title: talk ? `Talk to ${talk}` : 'Possess a creature and talk', body: 'Swap its personality, tune drama and sass, then type or say a question and watch the mouth keep time with the voice.', to: h.talk ? `/possess/${encodeURIComponent(h.talk)}` : '/crypt' },
    { title: 'Summon your own product', body: 'Photograph anything on your desk, or upload a photo. The cut-out happens in your browser; only the crop is read by the spirit.', to: '/summon' },
    { title: 'Stitch two creatures', body: `Pull the lever on any pair.${fused ? ` ${fused} was stitched this way; its parents are listed in the Codex.` : ''}`, to: '/stitch' },
    { title: 'Unleash a reel and export the MP4', body: 'A Fusion Birth script is already written. Open Export and the video is encoded right in the browser.', to: h.reelCreature ? `/unleash?creature=${encodeURIComponent(h.reelCreature)}` : '/unleash' },
    { title: 'Haunt a phone through the QR seal', body: `${shelf ?? 'One creature'} is on the shelf. Scan the seal with a phone, or open the shopper page there, and ask it a question.`, to: h.published ? `/haunt/${encodeURIComponent(h.published)}` : '/crypt' },
    { title: 'Read the Whispers', body: 'What shoppers asked, grouped into the gaps on the label, with suggested fixes. Demo data is labelled as demo.', to: '/whispers' },
    { title: 'Open a Haunted Arena', body: 'Start a roast battle, scan the room code with two or more phones and vote live, one vote per phone per round.', to: '/arena' },
    { title: 'Hold a Séance', body: 'Seat up to four creatures at one table and let them argue in character.', to: '/seance' },
    { title: 'Midnight Mode, then Exorcise and undo', body: 'Flip the moon in the top bar for the cursed palette. In the Codex, exorcise a creature, then press Undo inside the five-second window.', to: '/codex' },
  ]
}

function loadedLine(m: JudgeLabManifest, name: (id?: string) => string | null): string {
  const c = m.counts
  const parts = [`${c.summoned} ${c.summoned === 1 ? 'creature' : 'creatures'} summoned from photos with live identify`]
  if (c.fused) parts.push(`${c.fused === 1 ? 'one' : c.fused} stitched from two of them`)
  if (c.reels) parts.push(`${c.reels === 1 ? 'a written reel' : `${c.reels} written reels`}`)
  if (c.brands) parts.push('a brand with its rules, banned words and verified facts')
  if (c.published) parts.push(`${name(m.highlights.published) ?? 'one creature'} on the shelf for any phone`)
  return `${parts.slice(0, -1).join(', ')}${parts.length > 1 ? ' and ' : ''}${parts.at(-1)}.`
}

function Welcome({ autoLoad }: { autoLoad: boolean }) {
  const { lab, load, cleared } = useJudgeLab(autoLoad)
  const creatures = useCrypt((s) => s.creatures)
  const journey = useJourney((s) => s.status)
  const navigate = useNavigate()
  const heading = useRef<HTMLHeadingElement>(null)
  const name = (id?: string) => (id ? (creatures.find((c) => c.id === id)?.name ?? null) : null)
  const h = lab.kind === 'ready' ? lab.m.highlights : {}

  // focus lands on the welcome after signing in (the form it replaced is gone)
  useEffect(() => {
    if (autoLoad) heading.current?.focus()
  }, [autoLoad])

  const walk = () => {
    if (useJourney.getState().status !== 'active') useJourney.getState().start(h.talk ?? null)
    navigate(nextHref(useJourney.getState()) ?? '/summon')
  }

  return (
    <div className="flex flex-col gap-10">
      <header className="max-w-[44rem]">
        <Stamp tone="ecto" size="md" rotate={-5} aria-hidden>
          Judge
        </Stamp>
        <h1 ref={heading} tabIndex={-1} className="mt-4 font-display text-display text-bone outline-none">
          Welcome, judge
        </h1>
        <div className="mt-4 text-lead text-ash" aria-live="polite">
          {lab.kind === 'checking' || lab.kind === 'loading' ? (
            <p role="status" className="flex items-center gap-2 text-body">
              <RitualSpinner /> {lab.kind === 'loading' ? 'Unpacking the Judge’s Lab into your Crypt…' : 'Looking for the Judge’s Lab…'}
            </p>
          ) : lab.kind === 'ready' ? (
            <p>
              The Judge&apos;s Lab is in your Crypt: {loadedLine(lab.m, name)} All of it was made with the real pipeline on this site, and it lives only in this browser.
            </p>
          ) : lab.kind === 'empty' ? (
            <p>The Judge&apos;s Lab is not in this browser. Load it to find a crypt already lived in, or start from the Demo Crypt.</p>
          ) : (
            <p role="alert" className="text-candy">
              {lab.text}
            </p>
          )}
        </div>
        <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:flex-wrap">
          {lab.kind === 'empty' || lab.kind === 'error' ? (
            <StickerButton size="lg" icon={<RotateCw strokeWidth={1.75} />} onClick={() => void load()} className="w-full sm:w-auto">
              {lab.kind === 'error' ? 'Try again' : 'Load the Judge’s Lab'}
            </StickerButton>
          ) : (
            <StickerButton size="lg" icon={<Ticket strokeWidth={1.75} />} onClick={walk} disabled={lab.kind !== 'ready'} className="w-full sm:w-auto">
              {journey === 'active' ? 'Continue the Judge’s Path' : 'Walk the Judge’s Path'}
            </StickerButton>
          )}
          <StickerLink to="/crypt" variant="secondary" size="lg" className="w-full sm:w-auto">
            Open the Crypt
          </StickerLink>
        </div>
      </header>

      <section aria-labelledby="judge-tour-title" className="max-w-[52rem]">
        <h2 id="judge-tour-title" className="font-sans text-heading font-semibold text-bone">
          Ten things to try
        </h2>
        <p className="mt-1 text-small text-ash">In this order if you have twenty minutes. Each one opens the real screen.</p>
        <ol className="mt-5 flex list-none flex-col border-t border-slab">
          {tour(h, name).map((s, i) => (
            <li key={s.title} className="border-b border-slab">
              <Link to={s.to} className="group grid grid-cols-[2.25rem_minmax(0,1fr)_auto] items-start gap-3 py-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--color-focus) md:grid-cols-[3rem_minmax(0,1fr)_auto]">
                <span aria-hidden className="pt-0.5 font-mono text-label tabular-nums text-violet">
                  {String(i + 1).padStart(2, '0')}
                </span>
                <span className="min-w-0">
                  <span className="block font-sans text-body font-semibold text-bone group-hover:text-ecto">{s.title}</span>
                  <span className="mt-1 block text-small text-ash">{s.body}</span>
                </span>
                <ArrowRight aria-hidden className="mt-1 size-5 text-dust transition-transform group-hover:translate-x-0.5 group-hover:text-ecto motion-reduce:transition-none" strokeWidth={1.75} />
              </Link>
            </li>
          ))}
        </ol>
      </section>

      {lab.kind === 'ready' && (
        <section aria-labelledby="judge-lab-manage" className="max-w-[44rem]">
          <h2 id="judge-lab-manage" className="font-mono text-label uppercase tracking-label text-dust">
            Done looking?
          </h2>
          <p className="mt-2 text-small text-ash">The shelf copy is shared by every judge, so this browser can show it but not unpublish it.</p>
          <RemoveJudgeLab onRemoved={cleared} className="mt-3 self-start" />
        </section>
      )}
    </div>
  )
}
