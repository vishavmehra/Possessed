import { useEffect, useState } from 'react'
import { useLocation, useSearchParams } from 'react-router'
import { KeyRound, LogOut, RotateCw, UserRound, UserRoundX } from 'lucide-react'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { IconButton } from '@/components/ui/IconButton'
import { Panel } from '@/components/ui/Panel'
import { RitualSpinner } from '@/components/ui/RitualLoader'
import { Stamp } from '@/components/ui/Stamp'
import { StickerButton, StickerLink, type StickerSize } from '@/components/ui/StickerButton'
import { toast } from '@/components/ui/Toaster'
import { AUTH_ERROR_COPY, readAuthReturn } from '@/services/auth'
import type { AuthUser } from '@/services/auth'
import { selectIsJudge, useAuth } from '@/state/auth'
import { cn } from '@/lib/utils'
import { RemoveJudgeLab } from './RemoveJudgeLab'

/**
 * HUD account control for the optional Google sign-in. Never blocks anything: guests and the Demo Crypt work without it.
 * One square sticker in the utility cluster; the details (what sign-in is for, what is stored, Google button, sign out)
 * live in a dialog. Unavailable when the Worker has no Google client / D1, or does not answer.
 */
export function AccountButton({ size = 'md' }: { size?: StickerSize }) {
  const status = useAuth((s) => s.status)
  const user = useAuth((s) => s.user)
  const refresh = useAuth((s) => s.refresh)
  const isJudge = useAuth(selectIsJudge)
  const [open, setOpen] = useState(false)
  useAuthReturnNotice()

  useEffect(() => {
    if (useAuth.getState().status === 'idle') void refresh()
  }, [refresh])

  const label =
    status === 'signed-in' ? `Account: ${user?.name ?? user?.email ?? 'signed in'}${isJudge ? ' (judge)' : ''}` : status === 'unavailable' ? 'Sign in (unavailable)' : status === 'signed-out' ? 'Sign in' : 'Account (checking)'

  const button = (
    <IconButton
        size={size}
        label={label}
        aria-haspopup="dialog"
        onClick={() => {
          setOpen(true)
          if (status === 'unavailable') void refresh() // the Worker may have come up since the last check
        }}
        icon={status === 'signed-in' && user ? <Avatar user={user} className="size-[1.45em] text-[0.8em]" /> : status === 'unavailable' ? <UserRoundX strokeWidth={1.75} className="opacity-60" /> : <UserRound strokeWidth={1.75} className={cn(status !== 'signed-out' && 'opacity-60')} />}
      />
  )

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      {isJudge ? (
        // the "Judge" marker hangs off the sticker; the button's own label already says "(judge)"
        <span className="relative inline-flex">
          {button}
          <Stamp tone="ecto" rotate={-6} aria-hidden className="pointer-events-none absolute -bottom-2 left-1/2 -translate-x-1/2 bg-void px-1 text-[0.5625rem] leading-none">
            Judge
          </Stamp>
        </span>
      ) : (
        button
      )}
      <DialogContent className="max-w-md">
        {status === 'signed-in' && user ? isJudge ? <JudgeSignedIn user={user} onDone={() => setOpen(false)} /> : <SignedIn user={user} onDone={() => setOpen(false)} /> : <SignedOut onDone={() => setOpen(false)} />}
      </DialogContent>
    </Dialog>
  )
}

/* ───────────────────────── dialog bodies ───────────────────────── */

function SignedOut({ onDone }: { onDone: () => void }) {
  const status = useAuth((s) => s.status)
  const unavailable = useAuth((s) => s.unavailable)
  const signIn = useAuth((s) => s.signIn)
  const refresh = useAuth((s) => s.refresh)
  const [leaving, setLeaving] = useState(false)
  const checking = status === 'checking' || status === 'idle'
  // back button from Google restores this page from bfcache: un-stick the "Opening Google…" state
  useEffect(() => {
    const onShow = (e: PageTransitionEvent) => e.persisted && setLeaving(false)
    window.addEventListener('pageshow', onShow)
    return () => window.removeEventListener('pageshow', onShow)
  }, [])

  return (
    <>
      <DialogHeader>
        <DialogTitle>{status === 'unavailable' ? 'The visitor log is closed' : 'Sign the visitor log'}</DialogTitle>
        <DialogDescription>
          {status === 'unavailable'
            ? unavailable === 'unconfigured'
              ? 'Google sign-in has not been set up on this server yet. Everything else works as a guest; your crypt stays in this browser.'
              : 'The Spirit Router is not answering, so sign-in is unavailable right now. Your crypt and the Demo Crypt still work in this browser.'
            : 'Optional. Guests keep every ritual; your crypt lives in this browser either way.'}
        </DialogDescription>
      </DialogHeader>

      <SpecimenNote />

      {checking ? (
        <p role="status" className="flex items-center gap-2 font-mono text-label uppercase tracking-label text-ash">
          <RitualSpinner /> Checking the visitor log…
        </p>
      ) : status === 'unavailable' ? (
        <DialogFooter>
          <StickerButton variant="secondary" icon={<RotateCw strokeWidth={1.75} />} onClick={() => void refresh()}>
            Check again
          </StickerButton>
        </DialogFooter>
      ) : (
        <GoogleButton
          busy={leaving}
          onClick={() => {
            setLeaving(true)
            signIn()
          }}
        />
      )}
      <JudgeEntry onDone={onDone} />
    </>
  )
}

/** the judges' way in: their own sign-in page (the README credentials), whatever the state of Google sign-in */
function JudgeEntry({ onDone }: { onDone: () => void }) {
  return (
    <p className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t border-slab pt-4 text-small text-ash">
      <span>Judging Kiroween?</span>
      <StickerLink to="/judge" variant="secondary" size="sm" icon={<KeyRound strokeWidth={1.75} />} onClick={onDone}>
        Judge sign-in
      </StickerLink>
    </p>
  )
}

function JudgeSignedIn({ user, onDone }: { user: AuthUser; onDone: () => void }) {
  const busy = useAuth((s) => s.busy)
  const signOut = useAuth((s) => s.signOut)
  return (
    <>
      <DialogHeader>
        <DialogTitle className="flex items-center gap-3">
          {user.name ?? 'Kiroween Judge'}
          <Stamp tone="ecto" rotate={-4}>
            Judge
          </Stamp>
        </DialogTitle>
        <DialogDescription>Signed in with the judges&apos; account: the same rights as any visitor, plus the Judge&apos;s Lab.</DialogDescription>
      </DialogHeader>
      <StickerLink to="/judge" size="md" icon={<KeyRound strokeWidth={1.75} />} onClick={onDone} className="self-start">
        Welcome and tour
      </StickerLink>
      <RemoveJudgeLab className="self-start" />
      <DialogFooter>
        <StickerButton
          variant="secondary"
          icon={<LogOut strokeWidth={1.75} />}
          loading={busy}
          loadingLabel="Signing out…"
          onClick={async () => {
            if (await signOut()) {
              onDone()
              toast('Signed out. Everything in the crypt stays in this browser.')
            } else toast.error('Sign-out failed. Try again in a moment.')
          }}
        >
          Sign out
        </StickerButton>
      </DialogFooter>
    </>
  )
}

function SignedIn({ user, onDone }: { user: AuthUser; onDone: () => void }) {
  const busy = useAuth((s) => s.busy)
  const signOut = useAuth((s) => s.signOut)
  return (
    <>
      <DialogHeader>
        <DialogTitle className="sr-only">Your account</DialogTitle>
        <div className="flex items-center gap-4">
          <Avatar user={user} className="size-14 shrink-0 rounded-sticker border-[3px] border-bone text-title shadow-hard-sm" />
          <div className="min-w-0">
            <p className="truncate font-display text-title text-bone">{user.name ?? 'Signed in'}</p>
            {user.email && <p className="truncate font-mono text-small text-ash">{user.email}</p>}
          </div>
        </div>
        <DialogDescription className="font-mono text-label uppercase tracking-label text-dust">Signed in with Google</DialogDescription>
      </DialogHeader>

      <Panel variant="specimen" padding="sm" className="text-small">
        Crypt sync and publishing arrive next. Until then your creatures still live in this browser, signed in or not.
      </Panel>

      <DialogFooter>
        <StickerButton
          variant="secondary"
          icon={<LogOut strokeWidth={1.75} />}
          loading={busy}
          loadingLabel="Signing out…"
          onClick={async () => {
            if (await signOut()) {
              onDone()
              toast('Signed out. The crypt stays in this browser.')
            } else toast.error('Sign-out failed. Try again in a moment.')
          }}
        >
          Sign out
        </StickerButton>
      </DialogFooter>
    </>
  )
}

/** Honest, specimen-label summary of purpose and storage (docs/16: say what is kept). */
function SpecimenNote() {
  return (
    <Panel variant="specimen" padding="sm" annotation="Specimen label" className="mt-2 pt-6">
      <dl className="grid gap-2.5 text-small">
        <div>
          <dt className="font-mono text-micro font-bold uppercase tracking-label">For</dt>
          <dd>Syncing your crypt across devices and publishing creatures. Both arrive next; today it only remembers who you are.</dd>
        </div>
        <div>
          <dt className="font-mono text-micro font-bold uppercase tracking-label">Kept</dt>
          <dd>Your Google account ID, name, email, avatar link and sign-in times. No password, no contacts, no creatures.</dd>
        </div>
      </dl>
    </Panel>
  )
}

/* ───────────────────────── Google button (brand rules) ───────────────────────── */

/**
 * Google's dark-theme button per its sign-in branding guidelines: fill #131314, 1px #8E918F stroke, #E3E3E3 text,
 * 14/20 medium, pill shape, the standard four-colour "G" on a white background, 12px / 10px / 12px padding.
 * These hex values are Google's brand requirements, deliberately outside the Possessed tokens (and Midnight Mode).
 */
function GoogleButton({ onClick, busy }: { onClick: () => void; busy: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={busy}
      aria-busy={busy || undefined}
      style={{ fontFamily: "Roboto, 'Google Sans', Arial, sans-serif" }}
      className="inline-flex min-h-11 w-full items-center justify-center gap-2.5 rounded-pill border border-[#8E918F] bg-[#131314] py-1.5 pr-3 pl-1.5 text-[14px] leading-5 font-medium text-[#E3E3E3] transition-colors duration-150 hover:bg-[#2A2A2C] disabled:cursor-progress disabled:opacity-70"
    >
      <span aria-hidden className="grid size-8 place-items-center rounded-full bg-white">
        {busy ? <RitualSpinner /> : <GoogleG className="size-[18px]" />}
      </span>
      {busy ? 'Opening Google…' : 'Continue with Google'}
    </button>
  )
}

/** Google's standard "G" mark (unaltered colours). */
function GoogleG({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 48 48" className={className} aria-hidden focusable="false">
      <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
      <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
      <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
      <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
    </svg>
  )
}

/* ───────────────────────── avatar + return notice ───────────────────────── */

function Avatar({ user, className }: { user: AuthUser; className?: string }) {
  const [broken, setBroken] = useState(false)
  const initial = (user.name ?? user.email ?? '?').trim().charAt(0).toUpperCase() || '?'
  if (user.avatarUrl && !broken) {
    // Google avatar hosts refuse some referrers; the name is shown next to it, so the image is decorative
    return <img src={user.avatarUrl} alt="" referrerPolicy="no-referrer" onError={() => setBroken(true)} className={cn('rounded-full object-cover', className)} />
  }
  return (
    <span aria-hidden className={cn('grid place-items-center rounded-full bg-violet font-display leading-none text-void', className)}>
      {initial}
    </span>
  )
}

/** toast once for the ?auth=… flag the Google round trip appends, then drop it from the URL */
let noticedKey: string | null = null
function useAuthReturnNotice() {
  const { key, search } = useLocation()
  const [, setParams] = useSearchParams()
  useEffect(() => {
    const flag = readAuthReturn(search)
    if (!flag || noticedKey === key) return // the cluster can be mounted twice (/lab): one toast
    noticedKey = key
    if (flag.kind === 'signed-in') toast.success('Signed in with Google.')
    else toast.error(AUTH_ERROR_COPY[flag.reason] ?? 'Sign-in did not finish. Try again.')
    setParams(
      (p) => {
        p.delete('auth')
        p.delete('reason')
        return p
      },
      { replace: true },
    )
  }, [key, search, setParams])
}
