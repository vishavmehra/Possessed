/**
 * Brand approval workflow (F55, docs/06 section 13.4). One review per exported reel file:
 *
 *   draft --submit--> pending_review --approve--------------------> approved
 *                                    --reject---------------------> rejected            (final: never shared)
 *                                    --request_revision(reason)---> revision_requested  (final for this file:
 *                                                                                        edit, export again, new draft)
 *
 * A file never changes after export, so a revision always means a new file. Pure and Zod-validated; persisted by
 * reelPost.ts in db.settings `unleash:review:<reelId>`.
 */
import { z } from 'zod'

export const REVIEW_STATUSES = ['draft', 'pending_review', 'approved', 'rejected', 'revision_requested'] as const
export const ReviewStatus = z.enum(REVIEW_STATUSES)
export type ReviewStatus = z.infer<typeof ReviewStatus>
export type ReviewAction = 'submit' | 'approve' | 'reject' | 'request_revision'

export const REASON_MIN = 3
export const REASON_MAX = 300

const ReviewEvent = z.object({
  status: ReviewStatus,
  at: z.string().min(1),
  /** the signed-in reviewer's name, when accounts are on */
  by: z.string().max(80).optional(),
  reason: z.string().max(REASON_MAX).optional(),
})
export type ReviewEvent = z.infer<typeof ReviewEvent>

const NEXT: Record<ReviewStatus, Partial<Record<ReviewAction, ReviewStatus>>> = {
  draft: { submit: 'pending_review' },
  pending_review: { approve: 'approved', reject: 'rejected', request_revision: 'revision_requested' },
  approved: {},
  rejected: {},
  revision_requested: {},
}

export const ReelReview = z
  .object({ v: z.literal(1), status: ReviewStatus, history: z.array(ReviewEvent).min(1).max(12) })
  .refine((r) => r.history[0]?.status === 'draft' && r.history.at(-1)?.status === r.status, { message: 'history must start at draft and end at status' })
  .refine((r) => r.history.every((e, i) => i === 0 || Object.values(NEXT[r.history[i - 1]!.status]).includes(e.status)), { message: 'illegal transition' })
  .refine((r) => r.history.every((e) => e.status !== 'revision_requested' || (e.reason?.trim().length ?? 0) >= REASON_MIN), { message: 'a revision needs a reason' })
export type ReelReview = z.infer<typeof ReelReview>

export const REVIEW_LABEL: Record<ReviewStatus, string> = {
  draft: 'Draft',
  pending_review: 'Pending review',
  approved: 'Approved',
  rejected: 'Rejected',
  revision_requested: 'Changes requested',
}

export const startReview = (at: string): ReelReview => ({ v: 1, status: 'draft', history: [{ status: 'draft', at }] })

export const actionsFor = (status: ReviewStatus): ReviewAction[] => Object.keys(NEXT[status]) as ReviewAction[]

export type ReviewResult = { ok: true; review: ReelReview } | { ok: false; error: string }

export function applyReview(r: ReelReview, action: ReviewAction, o: { at: string; by?: string; reason?: string }): ReviewResult {
  const to = NEXT[r.status][action]
  if (!to) return { ok: false, error: `A ${REVIEW_LABEL[r.status].toLowerCase()} reel cannot be changed that way.` }
  const reason = o.reason?.replace(/\s+/g, ' ').trim() || undefined
  if (action === 'request_revision' && (reason?.length ?? 0) < REASON_MIN) return { ok: false, error: 'Say what should change before you send it back.' }
  if (reason && reason.length > REASON_MAX) return { ok: false, error: `Keep the reason to ${REASON_MAX} characters.` }
  const by = o.by?.trim().slice(0, 80) || undefined
  const event: ReviewEvent = { status: to, at: o.at, ...(by ? { by } : {}), ...(reason ? { reason } : {}) }
  return { ok: true, review: { v: 1, status: to, history: [...r.history, event] } }
}

/** untrusted JSON from IndexedDB -> a valid review or null */
export function parseReview(raw: unknown): ReelReview | null {
  const p = ReelReview.safeParse(raw)
  return p.success ? p.data : null
}

/**
 * May this file leave the device (download or public link)? A review, once it exists, decides on its own: only
 * `approved` clears, so a rejected or sent-back file stays blocked even if the brand later turns approval off.
 */
export function cleared(review: ReelReview | null, required: boolean): boolean {
  return review ? review.status === 'approved' : !required
}

/** the last event that carries a reason (a revision request or a rejection note) */
export const lastReason = (r: ReelReview | null): string | null => r?.history.findLast((e) => e.reason)?.reason ?? null
