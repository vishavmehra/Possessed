import { useState } from 'react'
import { Link } from 'react-router'
import { Grip, Moon, Volume2, Waves } from 'lucide-react'
import { Sigil } from '@/components/ui/Sigil'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from '@/components/ui/sheet'
import { Switch } from '@/components/ui/switch'
import { cn } from '@/lib/utils'
import { ROOMS, RITUALS } from './nav'
import { useShellToggles, useVolumeControl, VolumeSlider } from './UtilityCluster'

/**
 * Mobile/tablet dock (< lg): the five rituals in the thumb zone + "More" (rooms and session settings in a
 * bottom sheet). Same sticker language as the rail: the current ritual is a slapped-on ecto sticker.
 */
export function RitualDock({ pathname, creatureId }: { pathname: string; creatureId: string | null }) {
  const [open, setOpen] = useState(false)
  const roomActive = ROOMS.some((r) => pathname.startsWith(r.to)) || pathname.startsWith('/lab')

  return (
    <nav
      aria-label="Rituals"
      className="fixed inset-x-0 bottom-0 z-(--z-shell) border-t-2 border-bone/85 bg-crypt pb-[env(safe-area-inset-bottom)] shadow-[0_-4px_0_0_var(--color-ink)] lg:hidden"
    >
      {/* the 2px top border is part of --dock-h, so the dock is exactly --shell-inset-bottom tall (sticky bars sit flush) */}
      <ul className="mx-auto grid h-[calc(var(--dock-h)-2px)] max-w-xl grid-cols-6">
        {RITUALS.map((r) => {
          const current = pathname.startsWith(r.match)
          return (
            <li key={r.id} className="flex">
              <Link
                to={r.to(creatureId)}
                aria-current={current ? 'page' : undefined}
                className={cn('flex flex-1 flex-col items-center justify-center gap-1 transition-colors', current ? 'text-bone' : 'text-ash active:text-bone')}
              >
                <DockGlyph current={current}>
                  <Sigil name={r.sigil} size={21} className={cn('relative', current && 'text-void')} />
                </DockGlyph>
                <span className="font-mono text-micro uppercase leading-none tracking-[0.04em]">{r.label}</span>
              </Link>
            </li>
          )
        })}
        <li className="flex">
          <Sheet open={open} onOpenChange={setOpen}>
            <SheetTrigger className={cn('flex flex-1 flex-col items-center justify-center gap-1', roomActive ? 'text-bone' : 'text-ash')}>
              <DockGlyph current={roomActive} tone="violet">
                <Grip className={cn('relative size-5', roomActive && 'text-void')} strokeWidth={1.75} />
              </DockGlyph>
              <span className="font-mono text-micro uppercase leading-none tracking-[0.04em]">More</span>
            </SheetTrigger>
            <SheetContent side="bottom" aria-describedby="more-sheet-desc">
              <SheetHeader>
                <SheetTitle>The rest of the lab</SheetTitle>
                <SheetDescription id="more-sheet-desc">Rooms and session settings.</SheetDescription>
              </SheetHeader>
              <MoreSheetBody pathname={pathname} onNavigate={() => setOpen(false)} />
            </SheetContent>
          </Sheet>
        </li>
      </ul>
    </nav>
  )
}

function DockGlyph({ current, tone = 'ecto', children }: { current: boolean; tone?: 'ecto' | 'violet'; children: React.ReactNode }) {
  return (
    <span className="relative grid h-8 w-11 place-items-center">
      {current && (
        <span
          aria-hidden
          className={cn(
            'station-sticker absolute inset-0 rounded-control border-2 border-ink shadow-[2px_2px_0_0_var(--color-bone)]',
            tone === 'ecto' ? 'bg-ecto' : 'bg-violet',
          )}
          style={{ ['--slap-rot' as string]: '-4deg' }}
        />
      )}
      {children}
    </span>
  )
}

function MoreSheetBody({ pathname, onNavigate }: { pathname: string; onNavigate: () => void }) {
  const t = useShellToggles()
  return (
    <div className="flex flex-col gap-6 overflow-y-auto px-5 pb-6">
      <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        {[...ROOMS, ...(import.meta.env.DEV ? [{ id: 'lab', label: 'The Lab', hint: 'Style guide and engine sandboxes', sigil: 'lab' as const, to: '/lab' }] : [])].map((room) => {
          const current = pathname.startsWith(room.to)
          return (
            <li key={room.id}>
              <Link
                to={room.to}
                onClick={onNavigate}
                aria-current={current ? 'page' : undefined}
                className={cn(
                  'flex min-h-14 items-center gap-3.5 rounded-panel border px-3.5 py-2.5 transition-colors',
                  current ? 'border-violet bg-violet/14' : 'border-slab bg-tomb/60 active:bg-tomb',
                )}
              >
                <Sigil name={room.sigil} size={22} className={current ? 'text-bone' : 'text-ash'} />
                <span className="flex min-w-0 flex-col">
                  <span className="text-body font-semibold text-bone">{room.label}</span>
                  <span className="truncate text-small text-ash">{room.hint}</span>
                </span>
              </Link>
            </li>
          )
        })}
      </ul>

      <fieldset className="flex flex-col gap-1 rounded-panel border border-slab p-1.5">
        <legend className="px-2 font-mono text-label uppercase text-dust">Session</legend>
        <ToggleRow icon={<Volume2 className="size-4.5" strokeWidth={1.75} />} label="Sound" hint={t.muted ? 'Muted' : 'On'} checked={!t.muted} onChange={t.toggleMuted} />
        <VolumeRow />
        <ToggleRow icon={<Moon className="size-4.5" strokeWidth={1.75} />} label="Midnight Mode" hint="Blood-red cursed theme" checked={t.midnight} onChange={t.toggleMidnight} />
        <ToggleRow icon={<Waves className="size-4.5" strokeWidth={1.75} />} label="Reduce motion" hint="Calmer transitions, no tilt or shake" checked={t.reduced} onChange={t.toggleReduced} />
      </fieldset>
    </div>
  )
}

/** Master volume in the More sheet: label + live percent above a full-width slider (44px touch height). Mute above still wins. */
function VolumeRow() {
  const v = useVolumeControl()
  return (
    <div className="flex flex-col gap-0.5 rounded-control px-2.5 pb-1.5">
      <div className="flex items-baseline justify-between gap-3 pt-2">
        <span id="more-volume-label" className="text-body text-bone">
          Volume
        </span>
        <span aria-hidden className="font-mono text-label tabular-nums text-dust">
          {v.muted ? 'MUTED' : `${v.percent}%`}
        </span>
      </div>
      <VolumeSlider labelledBy="more-volume-label" />
    </div>
  )
}

function ToggleRow({ icon, label, hint, checked, onChange }: { icon: React.ReactNode; label: string; hint: string; checked: boolean; onChange: () => void }) {
  const id = `toggle-${label.replace(/\W+/g, '-').toLowerCase()}`
  return (
    <div className="flex min-h-14 items-center gap-3 rounded-control px-2.5">
      <span className="text-ash" aria-hidden>
        {icon}
      </span>
      <label htmlFor={id} className="flex min-w-0 flex-1 flex-col">
        <span className="text-body text-bone">{label}</span>
        <span className="text-small text-dust">{hint}</span>
      </label>
      <Switch id={id} checked={checked} onCheckedChange={onChange} />
    </div>
  )
}
