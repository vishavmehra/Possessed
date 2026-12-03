import { useEffect, useRef, useState } from 'react'
import { Trash2 } from 'lucide-react'
import { StickerButton } from '@/components/ui/StickerButton'
import { toast } from '@/components/ui/Toaster'
import { cn } from '@/lib/utils'

/**
 * "Remove the Judge's Lab": deletes only what the pack imported (src/state/judgeLab.ts), after a confirm step.
 * Renders nothing while this browser holds no Judge's Lab. The lab module is loaded on demand (it is not startup code).
 */
export function RemoveJudgeLab({ onRemoved, className }: { onRemoved?: (creatures: number) => void; className?: string }) {
  const [present, setPresent] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)
  const trigger = useRef<HTMLButtonElement>(null)
  const keep = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    let live = true
    void import('@/state/judgeLab')
      .then((m) => m.readJudgeLab())
      .then((m) => live && setPresent(m !== null))
      .catch(() => undefined)
    return () => {
      live = false
    }
  }, [])

  useEffect(() => {
    if (confirming) keep.current?.focus()
  }, [confirming])

  if (!present) return null
  if (!confirming) {
    return (
      <StickerButton ref={trigger} variant="ghost" size="sm" icon={<Trash2 strokeWidth={1.75} />} onClick={() => setConfirming(true)} className={className}>
        Remove the Judge&apos;s Lab
      </StickerButton>
    )
  }

  const cancel = () => {
    setConfirming(false)
    requestAnimationFrame(() => trigger.current?.focus())
  }
  const remove = async () => {
    setBusy(true)
    try {
      const n = await (await import('@/state/judgeLab')).removeJudgeLab()
      toast.success(`Removed the Judge's Lab (${n} ${n === 1 ? 'creature' : 'creatures'}). Creatures you made stay.`)
      setPresent(false)
      onRemoved?.(n)
    } catch {
      toast.error('The Judge’s Lab could not be removed. Nothing you made was touched. Try again.')
      setBusy(false)
    }
  }
  return (
    <div role="group" aria-label="Confirm: remove the Judge's Lab" className={cn('flex flex-col gap-3 rounded-control border border-blood/50 bg-blood/10 px-3 py-3', className)}>
      <p className="text-small text-bone">Deletes only the creatures, reel, brand and pictures the Judge&apos;s Lab added to this browser. Creatures you made stay. Signing in again brings the lab back.</p>
      <div className="flex flex-wrap gap-2">
        <StickerButton variant="danger" size="sm" icon={<Trash2 strokeWidth={1.75} />} loading={busy} loadingLabel="Removing…" onClick={() => void remove()}>
          Remove it
        </StickerButton>
        <StickerButton ref={keep} variant="ghost" size="sm" onClick={cancel} disabled={busy}>
          Keep it
        </StickerButton>
      </div>
    </div>
  )
}
