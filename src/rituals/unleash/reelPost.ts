/**
 * What happens to one exported reel after the file exists: its brand review (F55) and its public link (F31).
 * db.ts is not owned here and ReelRecord has no fields for either, so both ride in db.settings:
 *   unleash:review:<reelId>  ReelReview        (review.ts)
 *   unleash:share:<reelId>   ReelShareResult   (holds the deleteToken, so Unshare survives a reload)
 * ponytail: settings rows, not ReelRecord fields; move them when the DB owner adds `review?` / `share?` to ReelRecord.
 */
import { useCallback, useEffect, useState } from 'react'
import { ReelShareInput, ReelShareResult, type Creature, type Product, type ReelScript } from '@shared/schemas'
import { db, nowIso } from '@/services/db'
import { useAuth } from '@/state/auth'
import { applyReview, parseReview, startReview, type ReelReview, type ReviewAction } from './review'

export const reviewKey = (id: string) => `unleash:review:${id}`
const shareKey = (id: string) => `unleash:share:${id}`

export async function saveReview(id: string, r: ReelReview): Promise<void> {
  await db.settings.put({ key: reviewKey(id), value: r })
}

/** the public-page details for a reel; null when they do not validate (the share button then says why) */
export function shareInputFor(o: { script: ReelScript; star: Creature; product?: Product | null; demo: boolean; brandName?: string }): ReelShareInput | null {
  const p = ReelShareInput.safeParse({
    creatureName: o.star.name.slice(0, 60),
    personality: o.star.personalityCardId,
    caption: o.script.caption.slice(0, 300),
    format: o.script.format,
    hookStyle: o.script.hookStyle,
    language: o.script.language,
    brandName: o.brandName?.trim().slice(0, 60) || undefined,
    isDemo: o.demo,
  })
  return p.success ? p.data : null
}

export interface ReelPost {
  loaded: boolean
  /** null = no review on record (approval was not required when it was exported) */
  review: ReelReview | null
  share: ReelShareResult | null
  /** runs one review step, persists it, returns an error message or null */
  act: (action: ReviewAction, reason?: string) => Promise<string | null>
  setShare: (s: ReelShareResult | null) => void
  /** false when the last write did not reach IndexedDB */
  saved: boolean
}

/** `required`: the brand asks for approval, so a reel with no review on record starts as a draft */
export function useReelPost(reelId: string | null, required: boolean): ReelPost {
  const [state, setState] = useState<{ id: string | null; review: ReelReview | null; share: ReelShareResult | null; loaded: boolean }>({ id: null, review: null, share: null, loaded: false })
  const [saved, setSaved] = useState(true)

  useEffect(() => {
    let alive = true
    setState({ id: reelId, review: null, share: null, loaded: !reelId })
    if (!reelId) return
    void Promise.all([db.settings.get(reviewKey(reelId)), db.settings.get(shareKey(reelId))])
      .then(([r, s]) => {
        if (!alive) return
        const share = ReelShareResult.safeParse(s?.value)
        setState({ id: reelId, review: parseReview(r?.value), share: share.success ? share.data : null, loaded: true })
      })
      .catch(() => alive && setState({ id: reelId, review: null, share: null, loaded: true }))
    return () => {
      alive = false
    }
  }, [reelId])

  const review = state.review ?? (required && reelId && state.loaded && state.id === reelId ? startReview(nowIso()) : null)

  const act = useCallback(
    async (action: ReviewAction, reason?: string) => {
      if (!reelId || !review) return 'There is no reel to review.'
      const user = useAuth.getState()
      const res = applyReview(review, action, { at: nowIso(), by: user.status === 'signed-in' ? (user.user?.name ?? undefined) : undefined, reason })
      if (!res.ok) return res.error
      setState((s) => (s.id === reelId ? { ...s, review: res.review } : s))
      try {
        await saveReview(reelId, res.review)
        setSaved(true)
      } catch {
        setSaved(false)
      }
      return null
    },
    [reelId, review],
  )

  const setShare = useCallback(
    (s: ReelShareResult | null) => {
      if (!reelId) return
      setState((x) => (x.id === reelId ? { ...x, share: s } : x))
      void (s ? db.settings.put({ key: shareKey(reelId), value: s }) : db.settings.delete(shareKey(reelId))).then(
        () => setSaved(true),
        () => setSaved(false),
      )
    },
    [reelId],
  )

  return { loaded: state.loaded && state.id === reelId, review, share: state.share, act, setShare, saved }
}
